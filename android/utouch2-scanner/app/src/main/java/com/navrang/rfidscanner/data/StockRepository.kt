package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.PrintQueueRequest
import com.navrang.rfidscanner.network.StockCreateRequest
import com.navrang.rfidscanner.network.StockItemDto

data class CreatedStockResult(val item: StockItemDto, val printQueued: Boolean, val printError: Throwable? = null)

class StockRepository(private val api: NavrangApi) {
    suspend fun createAndQueue(
        request: StockCreateRequest,
        idempotencyKey: String,
    ): CreatedStockResult {
        val item = api.createStock(idempotencyKey, request)
        return queue(item)
    }

    suspend fun recover(idempotencyKey: String): StockItemDto =
        api.stockByIdempotencyKey(idempotencyKey)

    suspend fun queue(item: StockItemDto): CreatedStockResult {
        return runCatching { api.queuePrint(PrintQueueRequest(item.tagNumber)) }
            .fold(
                onSuccess = { CreatedStockResult(item, printQueued = true) },
                onFailure = { CreatedStockResult(item, printQueued = false, printError = it) },
            )
    }
}
