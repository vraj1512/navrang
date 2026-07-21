package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.BulkLocationAssignRequest
import com.navrang.rfidscanner.network.BulkLocationAssignResponse
import com.navrang.rfidscanner.network.BulkRfidVerifyItem
import com.navrang.rfidscanner.network.BulkRfidVerifyRequest
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.scanner.RfidTagRead

data class BatchVerificationResult(
    val verified: List<StockItemDto>,
    val remainingTagNumbers: List<Long>,
    val wrongDetails: List<String>,
)

class StockOperationsRepository(private val api: NavrangApi) {
    suspend fun loadBatch(rawBatchId: String): List<StockItemDto> {
        val batchId = rawBatchId.trim()
        require(batchId.isNotBlank()) { "Enter the ERP batch ID." }
        val first = api.stockItems(page = 1, pageSize = 100, status = null, batchId = batchId)
        if (first.totalPages <= 1) return first.items
        return buildList {
            addAll(first.items)
            for (page in 2..first.totalPages) {
                addAll(api.stockItems(page = page, pageSize = 100, status = null, batchId = batchId).items)
            }
        }.distinctBy { it.tagNumber }
    }

    suspend fun verifyPrintedBatch(
        expectedTagNumbers: List<Long>,
        rawReads: List<RfidTagRead>,
    ): BatchVerificationResult {
        val expected = expectedTagNumbers.distinct()
        require(expected.isNotEmpty()) { "This batch has no printed tags waiting for verification." }
        val normalizedReads = normalizeReads(rawReads)
        require(normalizedReads.isNotEmpty()) { "No RFID tags were read." }

        val completeReads = normalizedReads.filter { it.tid.isNotBlank() }
        require(completeReads.isNotEmpty()) { "The scanner did not read any chip TIDs. Nothing was saved." }
        val tidByEpc = completeReads.associate { it.epc to it.tid }
        val scan = api.scanRfid(
            com.navrang.rfidscanner.network.RfidScanRequest(
                epcs = normalizedReads.map { it.epc },
                expectedTagNumbers = expected,
                tidByEpc = tidByEpc,
            ),
        )

        val proofItems = scan.present.mapNotNull { item ->
            val token = scan.verificationTokens[item.tagNumber.toString()] ?: return@mapNotNull null
            val epc = item.rfidEpc?.let(::normalizeHex)
                ?: normalizedReads.firstOrNull { read ->
                    runCatching { com.navrang.rfidscanner.domain.EpcCodec.forTag(item.tagNumber) == read.epc }.getOrDefault(false)
                }?.epc
                ?: return@mapNotNull null
            val tid = tidByEpc[epc] ?: return@mapNotNull null
            BulkRfidVerifyItem(item.tagNumber, epc, token, tid)
        }
        val bulk = if (proofItems.isEmpty()) null else api.verifyRfidBulk(BulkRfidVerifyRequest(proofItems))
        val verified = bulk?.verified.orEmpty()
        val verifiedTags = verified.mapTo(mutableSetOf()) { it.tagNumber }
        val remaining = expected.filterNot(verifiedTags::contains)
        val duplicateDetails = scan.duplicateEpcs.map { "Duplicate read: $it" }
        val noTidDetails = normalizedReads.filter { it.tid.isBlank() }.map { "TID was not read: ${it.epc}" }
        val wrongDetails = buildList {
            addAll(scan.unexpected.map { "${it.epc}: ${it.reason}" })
            addAll(scan.invalid.map { "${it.epc}: ${it.reason}" })
            addAll(duplicateDetails)
            addAll(noTidDetails)
            addAll(bulk?.failed.orEmpty().map { "#${it.tagNumber}: ${it.detail}" })
        }
        return BatchVerificationResult(verified, remaining, wrongDetails)
    }

    suspend fun assignLocation(
        rawLocationName: String,
        rawReads: List<RfidTagRead>,
    ): BulkLocationAssignResponse {
        val locationName = rawLocationName.trim().replace(Regex("\\s+"), " ")
        require(locationName.isNotBlank()) { "Enter a tray or box name." }
        require(locationName.length <= 80) { "Tray or box name must be 80 characters or less." }
        val reads = normalizeReads(rawReads)
        require(reads.isNotEmpty()) { "No RFID tags were read." }
        require(reads.all { it.tid.isNotBlank() }) {
            "Every tag must include its chip TID. Scan the tray or box again."
        }
        return api.assignLocationBulk(
            BulkLocationAssignRequest(
                locationName = locationName,
                epcs = reads.map { it.epc },
                tidByEpc = reads.associate { it.epc to it.tid },
            ),
        )
    }

    private fun normalizeReads(reads: List<RfidTagRead>): List<RfidTagRead> = reads
        .map { RfidTagRead(normalizeHex(it.epc), normalizeHex(it.tid), it.rssi) }
        .filter { it.epc.isNotBlank() }
        .distinctBy { it.epc }

    private fun normalizeHex(value: String): String = value.filterNot(Char::isWhitespace).uppercase()
}
