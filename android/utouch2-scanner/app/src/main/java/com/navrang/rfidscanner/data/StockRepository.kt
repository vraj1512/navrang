package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.PrintQueueRequest
import com.navrang.rfidscanner.network.StockCreateRequest
import com.navrang.rfidscanner.network.StockItemDto
import retrofit2.HttpException

data class CreatedStockResult(val item: StockItemDto, val printQueued: Boolean, val printError: Throwable? = null)

class StockRepository(private val api: NavrangApi) {
    suspend fun findTagged(
        search: String? = null,
        category: String? = null,
        page: Int = 1,
    ) = api.stockItems(
        page = page,
        pageSize = 100,
        status = "in_stock",
        category = category,
        tagWorkflow = "complete",
        search = search?.trim()?.takeIf(String::isNotBlank),
    )

    suspend fun createAndQueue(
        request: StockCreateRequest,
        idempotencyKey: String,
    ): CreatedStockResult {
        val item = api.createStock(idempotencyKey, request)
        return queue(item)
    }

    suspend fun recover(idempotencyKey: String): StockItemDto =
        api.stockByIdempotencyKey(idempotencyKey)

    suspend fun queue(
        item: StockItemDto,
        forceReprint: Boolean = false,
        reason: String? = null,
    ): CreatedStockResult {
        return try {
            api.queuePrint(PrintQueueRequest(item.tagNumber, forceReprint = forceReprint, reason = reason))
            CreatedStockResult(item, printQueued = true)
        } catch (error: Throwable) {
            if (error is HttpException && error.code() in setOf(401, 403)) throw error
            val refreshed = runCatching { api.stock(item.tagNumber) }.getOrElse { refreshError ->
                if (refreshError is HttpException && refreshError.code() in setOf(401, 403)) {
                    throw refreshError
                }
                item
            }
            if (refreshed.tagWorkflowState in setOf("print_queued", "printing", "tag_printed")) {
                CreatedStockResult(refreshed, printQueued = true)
            } else {
                CreatedStockResult(refreshed, printQueued = false, printError = error)
            }
        }
    }
}
