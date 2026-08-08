package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.CreateTallyRequest
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.TallyScanRequest
import com.navrang.rfidscanner.scanner.RfidTagRead

class TallyRepository(private val api: NavrangApi) {
    suspend fun list(): List<StockTallyDto> = api.tallies().items
    suspend fun create(
        name: String,
        idempotencyKey: String,
    ): StockTallyDto = api.createTally(
        CreateTallyRequest(name, "all", idempotencyKey, notes = "Daily whole-shop RFID count"),
    ).session
    suspend fun detail(id: String): StockTallyDto = api.tally(id)
    suspend fun resume(id: String): StockTallyDto = api.resumeTally(id)
    suspend fun saveBatch(
        id: String,
        reads: List<RfidTagRead>,
        batchId: String,
    ): StockTallyDto {
        require(reads.isNotEmpty()) { "No RFID tags were read." }
        val missingTidCount = reads.count { it.tid.isBlank() }
        require(missingTidCount == 0) {
            "$missingTidCount of ${reads.size} RFID tags did not return a readable TID. Scan a smaller area closer to the items."
        }
        val tidsByEpc = reads.groupBy { it.epc }.mapValues { (_, epcReads) ->
            epcReads.map { it.tid }.distinct()
        }
        val request = TallyScanRequest(
            batchId = batchId,
            epcs = reads.map { it.epc },
            tidByEpc = tidsByEpc.mapValues { (_, tids) -> tids.first() },
            tidsByEpc = tidsByEpc,
        )
        return api.scanTally(id, request).session
    }
    suspend fun complete(id: String): StockTallyDto = api.completeTally(id).session
    suspend fun report(id: String): StockTallyDto = api.tallyReport(id)
}
