package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.CreateTallyRequest
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.TallyCategoriesResponse
import com.navrang.rfidscanner.network.TallyScanRequest
import com.navrang.rfidscanner.scanner.RfidTagRead

class TallyRepository(private val api: NavrangApi) {
    suspend fun list(): List<StockTallyDto> = api.tallies().items
    suspend fun create(
        name: String,
        idempotencyKey: String,
        categories: List<String>? = null,
    ): StockTallyDto = api.createTally(
        CreateTallyRequest(
            name, "all", idempotencyKey,
            notes = categories?.takeIf { it.isNotEmpty() }
                ?.let { "Daily RFID count · ${it.joinToString(", ")}" }
                ?: "Daily whole-shop RFID count",
            categories = categories?.takeIf { it.isNotEmpty() },
        ),
    ).session
    suspend fun categories(): TallyCategoriesResponse = api.tallyCategories()
    suspend fun detail(id: String): StockTallyDto = api.tally(id)
    suspend fun resume(id: String): StockTallyDto = api.resumeTally(id)
    suspend fun saveBatch(
        id: String,
        reads: List<RfidTagRead>,
        batchId: String,
        onProgress: ((sent: Int, total: Int) -> Unit)? = null,
    ): StockTallyDto {
        require(reads.isNotEmpty()) { "No RFID tags were read." }
        // ERP accepts at most 500 EPCs per batch. A continuous shop sweep easily
        // reads more, so split into deterministic sub-batches of the same batch id.
        // Each chunk replays idempotently on retry, so a failed upload never loses reads.
        val chunks = reads.chunked(MAX_EPCS_PER_BATCH)
        var last: StockTallyDto? = null
        chunks.forEachIndexed { index, chunk ->
            onProgress?.invoke(index * MAX_EPCS_PER_BATCH, reads.size)
            val tidsByEpc = chunk.groupBy { it.epc }.mapValues { (_, epcReads) ->
                epcReads.map { it.tid }.distinct()
            }
            val request = TallyScanRequest(
                batchId = if (chunks.size == 1) batchId else "$batchId-${index + 1}",
                epcs = chunk.map { it.epc },
                tidByEpc = tidsByEpc.mapValues { (_, tids) -> tids.first() },
                tidsByEpc = tidsByEpc,
            )
            last = api.scanTally(id, request).session
        }
        return requireNotNull(last)
    }
    suspend fun complete(id: String): StockTallyDto = api.completeTally(id).session
    suspend fun report(id: String): StockTallyDto = api.tallyReport(id)

    companion object {
        const val MAX_EPCS_PER_BATCH = 500
    }
}
