package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.domain.EpcCodec
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.RfidScanRequest
import com.navrang.rfidscanner.network.RfidVerifyRequest
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.network.isAmbiguousNetworkFailure
import retrofit2.HttpException

sealed interface VerifyOutcome {
    data class Verified(val item: StockItemDto, val reconciled: Boolean = false) : VerifyOutcome
    data class Rejected(val reason: String) : VerifyOutcome
}

class RfidRepository(private val api: NavrangApi) {
    suspend fun load(tagNumber: Long): StockItemDto = api.stock(tagNumber)

    suspend fun search(query: String): List<StockItemDto> {
        val clean = query.trim()
        require(clean.isNotBlank()) { "Enter a tag number or HUID." }
        clean.toLongOrNull()?.let { tagNumber ->
            return try {
                listOf(api.stock(tagNumber))
            } catch (error: HttpException) {
                if (error.code() != 404) throw error
                api.stockItems(pageSize = 20, status = null, search = clean).items
            }
        }
        return api.stockItems(pageSize = 20, status = null, search = clean).items
    }

    suspend fun verify(tagNumber: Long, rawEpc: String, rawTid: String): VerifyOutcome {
        val observedEpc = rawEpc.filterNot(Char::isWhitespace).uppercase()
        if (observedEpc.length == 32 && observedEpc.all { it in '0'..'9' || it in 'A'..'F' }) {
            return VerifyOutcome.Rejected(
                "This label still has its 128-bit factory EPC. Print and encode it first, then scan it again.",
            )
        }
        val epc = runCatching { EpcCodec.normalize(observedEpc) }.getOrElse {
            return VerifyOutcome.Rejected(
                "The scanned label does not contain a valid 96-bit Navrang EPC. Print and encode it, then retry.",
            )
        }
        val tid = rawTid.filterNot(Char::isWhitespace).uppercase()
        if (tid.isBlank()) return VerifyOutcome.Rejected("The scanner did not read a TID. RFID was not saved.")
        if (epc != EpcCodec.forTag(tagNumber)) {
            return VerifyOutcome.Rejected(
                "Scanned EPC does not match tag $tagNumber. It may still contain factory data; print and encode it first.",
            )
        }

        val scan = api.scanRfid(RfidScanRequest(listOf(epc), listOf(tagNumber), mapOf(epc to tid)))
        val exact = scan.present.singleOrNull()?.tagNumber == tagNumber
        val clean = scan.missing.isEmpty() && scan.unexpected.isEmpty() && scan.invalid.isEmpty() && scan.duplicateEpcs.isEmpty()
        val proof = scan.verificationTokens[tagNumber.toString()]
        if (!exact || !clean || proof.isNullOrBlank()) return VerifyOutcome.Rejected("Server could not certify this exact tag scan.")

        return try {
            VerifyOutcome.Verified(api.verifyRfid(tagNumber, RfidVerifyRequest(epc, tid, proof)))
        } catch (failure: Throwable) {
            val isConflict = failure is HttpException && failure.code() == 409
            if (!failure.isAmbiguousNetworkFailure() && !isConflict) throw failure
            val item = runCatching { api.stock(tagNumber) }.getOrElse {
                if (isConflict) throw failure
                throw it
            }
            if (item.rfidEpc == epc && item.rfidTid == tid) VerifyOutcome.Verified(item, reconciled = true)
            else if (isConflict) throw failure
            else VerifyOutcome.Rejected("Save result is uncertain. Scan the physical tag again before retrying.")
        }
    }
}
