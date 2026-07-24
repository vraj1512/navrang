package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.BulkLocationAssignRequest
import com.navrang.rfidscanner.network.BulkLocationAssignResponse
import com.navrang.rfidscanner.network.BulkRfidVerifyItem
import com.navrang.rfidscanner.network.BulkRfidVerifyRequest
import com.navrang.rfidscanner.domain.EpcCodec
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.scanner.RfidTagRead

data class BatchVerificationResult(
    val verified: List<StockItemDto>,
    val remainingTagNumbers: List<Long>,
    val wrongDetails: List<String>,
)

data class LocationPreviewResult(
    val locationName: String,
    val items: List<StockItemDto>,
    val reads: List<RfidTagRead>,
    val rejectedDetails: List<String>,
)

class StockOperationsRepository(private val api: NavrangApi) {
    suspend fun recentBatches(limit: Int = 20): List<com.navrang.rfidscanner.network.RecentBatchDto> =
        api.recentBatches(limit)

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
        val normalizedReads = normalizeReads(rawReads, distinctByEpc = false)
        require(normalizedReads.isNotEmpty()) { "No RFID tags were read." }

        val duplicateEpcs = normalizedReads.groupingBy { it.epc }.eachCount()
            .filterValues { it > 1 }
            .keys
        val uniqueReads = normalizedReads
            .filterNot { it.epc in duplicateEpcs }
            .distinctBy { it.epc }
        val completeReads = uniqueReads.filter { isValidTid(it.tid) }
        val localWrongDetails = buildList {
            duplicateEpcs.forEach { add("Duplicate EPC on more than one chip: $it") }
            uniqueReads.filterNot { isValidTid(it.tid) }
                .forEach { add("TID was not read: ${it.epc}") }
        }
        if (completeReads.isEmpty()) {
            return BatchVerificationResult(emptyList(), expected, localWrongDetails)
        }
        val tidByEpc = completeReads.associate { it.epc to it.tid }
        val scan = api.scanRfid(
            com.navrang.rfidscanner.network.RfidScanRequest(
                epcs = completeReads.map { it.epc },
                expectedTagNumbers = expected,
                tidByEpc = tidByEpc,
            ),
        )

        // Reader firmware may return an NJ EPC either as 12 hex or zero-padded to 24. Match
        // proof reads by canonical EPC so a padded read still finds its TID for bulk verify.
        val tidByCanonicalEpc = completeReads.mapNotNull { read ->
            canonicalEpcOrNull(read.epc)?.let { it to read.tid }
        }.toMap()

        val proofItems = scan.present.mapNotNull { item ->
            val token = scan.verificationTokens[item.tagNumber.toString()] ?: return@mapNotNull null
            val canonicalEpc = item.rfidEpc?.let(::canonicalEpcOrNull)
                ?: runCatching { EpcCodec.forTag(item.tagNumber) }.getOrNull()
                ?: return@mapNotNull null
            val tid = tidByCanonicalEpc[canonicalEpc] ?: return@mapNotNull null
            BulkRfidVerifyItem(item.tagNumber, canonicalEpc, token, tid)
        }
        val bulk = if (proofItems.isEmpty()) null else api.verifyRfidBulk(BulkRfidVerifyRequest(proofItems))
        val verified = bulk?.verified.orEmpty()
        val verifiedTags = verified.mapTo(mutableSetOf()) { it.tagNumber }
        val remaining = expected.filterNot(verifiedTags::contains)
        val wrongDetails = buildList {
            addAll(localWrongDetails)
            addAll(scan.unexpected.map { "${it.epc}: ${it.reason}" })
            addAll(scan.invalid.map { "${it.epc}: ${it.reason}" })
            addAll(scan.duplicateEpcs.map { "Duplicate read: $it" })
            addAll(bulk?.failed.orEmpty().map { "#${it.tagNumber}: ${it.detail}" })
        }
        return BatchVerificationResult(verified, remaining, wrongDetails)
    }

    suspend fun previewLocation(
        rawLocationName: String,
        rawReads: List<RfidTagRead>,
    ): LocationPreviewResult {
        val locationName = normalizeLocationName(rawLocationName)
        val normalizedReads = normalizeReads(rawReads, distinctByEpc = false)
        require(normalizedReads.isNotEmpty()) { "No RFID tags were read." }

        val duplicateEpcs = normalizedReads.groupingBy { it.epc }.eachCount()
            .filterValues { it > 1 }
            .keys
        val rejected = mutableListOf<String>()
        duplicateEpcs.forEach { rejected += "$it - duplicate EPC was detected on more than one chip" }
        val completeReads = normalizedReads
            .filterNot { it.epc in duplicateEpcs }
            .distinctBy { it.epc }
            .filter { read ->
                if (isValidTid(read.tid)) {
                    true
                } else {
                    rejected += "${read.epc} - TID was not read; scan this product again"
                    false
                }
            }

        if (completeReads.isEmpty()) {
            return LocationPreviewResult(locationName, emptyList(), emptyList(), rejected)
        }

        val readsByCanonicalEpc = completeReads.mapNotNull { read ->
            canonicalEpcOrNull(read.epc)?.let { it to read }
        }.toMap()
        val scan = api.scanRfid(
            com.navrang.rfidscanner.network.RfidScanRequest(
                epcs = completeReads.map { it.epc },
                expectedTagNumbers = emptyList(),
                tidByEpc = completeReads.associate { it.epc to it.tid },
            ),
        )
        val items = mutableListOf<StockItemDto>()
        val assignableReads = mutableListOf<RfidTagRead>()
        scan.present.forEach { item ->
            val epc = item.rfidEpc?.let(::canonicalEpcOrNull)
            val read = epc?.let(readsByCanonicalEpc::get)
            val storedTid = item.rfidTid?.let(::normalizeHex).orEmpty()
            val businessEligible = item.status !in setOf("sold", "melted") && item.invoiceId == null
            if (read != null && storedTid.isNotBlank() && storedTid == read.tid && businessEligible) {
                items += item
                assignableReads += read
            } else {
                rejected += if (!businessEligible) {
                    "#${item.tagNumber} - sold, melted, or invoiced products cannot be assigned"
                } else {
                    "#${item.tagNumber} - RFID identity is not verified for location naming"
                }
            }
        }
        rejected += scan.unexpected.map { "${it.epc} - ${it.reason}" }
        rejected += scan.invalid.map { "${it.epc} - ${it.reason}" }
        rejected += scan.duplicateEpcs.map { "$it - ERP received this EPC more than once" }

        return LocationPreviewResult(locationName, items, assignableReads, rejected.distinct())
    }

    suspend fun assignLocation(
        rawLocationName: String,
        rawReads: List<RfidTagRead>,
    ): BulkLocationAssignResponse {
        val locationName = normalizeLocationName(rawLocationName)
        val reads = normalizeReads(rawReads)
        require(reads.isNotEmpty()) { "No RFID tags were read." }
        require(reads.all { isValidTid(it.tid) }) { "Only reads with a valid chip TID can be saved." }
        return api.assignLocationBulk(
            BulkLocationAssignRequest(
                locationName = locationName,
                epcs = reads.map { it.epc },
                tidByEpc = reads.associate { it.epc to it.tid },
            ),
        )
    }

    private fun normalizeReads(
        reads: List<RfidTagRead>,
        distinctByEpc: Boolean = true,
    ): List<RfidTagRead> {
        val normalized = reads
            .map { RfidTagRead(normalizeHex(it.epc), normalizeHex(it.tid), it.rssi) }
            .filter { it.epc.isNotBlank() }
        return if (distinctByEpc) normalized.distinctBy { it.epc } else normalized
    }

    private fun normalizeLocationName(rawLocationName: String): String =
        rawLocationName.trim().replace(Regex("\\s+"), " ").also {
            require(it.isNotBlank()) { "Enter a tray or box name." }
            require(it.length <= 80) { "Tray or box name must be 80 characters or less." }
        }

    private fun isValidTid(value: String): Boolean =
        value.isNotBlank() && value.length % 2 == 0 &&
            value.all { it in '0'..'9' || it in 'A'..'F' } &&
            value.any { it != '0' }

    private fun normalizeHex(value: String): String = value.filterNot(Char::isWhitespace).uppercase()

    private fun canonicalEpcOrNull(value: String): String? =
        runCatching { EpcCodec.normalize(value) }.getOrNull()
}
