package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.PrintQueueRequest
import com.navrang.rfidscanner.network.StockCreateRequest
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.network.SupplierDto
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.HttpException

data class CreatedStockResult(val item: StockItemDto, val printQueued: Boolean, val printError: Throwable? = null)

class StockRepository(private val api: NavrangApi) {
    suspend fun loadSuppliers(): List<SupplierDto> {
        val firstPage = api.suppliers(page = 1, pageSize = SUPPLIER_PAGE_SIZE)
        val totalPages = firstPage.totalPages.coerceAtLeast(1)
        require(totalPages <= MAX_SUPPLIER_PAGES) { "Supplier list is too large to load safely." }
        val suppliers = firstPage.items.toMutableList()
        for (page in 2..totalPages) {
            suppliers += api.suppliers(page = page, pageSize = SUPPLIER_PAGE_SIZE).items
        }
        return suppliers.distinctBy { it.id }
            .map { it.copy(defaultWastage = it.defaultWastage.orEmpty()) }
    }

    suspend fun uploadPhoto(jpeg: ByteArray, filename: String): String {
        require(jpeg.isNotEmpty()) { "Photo is empty." }
        require(jpeg.size <= MAX_UPLOAD_BYTES) { "Photo is too large after compression." }
        val body = jpeg.toRequestBody("image/jpeg".toMediaType())
        val part = MultipartBody.Part.createFormData("file", filename, body)
        return api.uploadImage(part).url
    }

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

    suspend fun loadAllTagged(
        search: String? = null,
        category: String? = null,
    ): List<StockItemDto> {
        val firstPage = findTagged(search = search, category = category, page = 1)
        val totalPages = firstPage.totalPages.coerceAtLeast(1)
        require(totalPages <= MAX_STOCK_PAGES) { "Tagged stock list is too large to load safely." }
        val items = firstPage.items.toMutableList()
        for (page in 2..totalPages) {
            items += findTagged(search = search, category = category, page = page).items
        }
        return items.distinctBy { it.tagNumber }
    }

    suspend fun createAndQueue(
        request: StockCreateRequest,
        idempotencyKey: String,
    ): CreatedStockResult {
        val item = api.createStock(idempotencyKey, request)
        return queue(item)
    }

    suspend fun recover(idempotencyKey: String): StockItemDto =
        api.stockByIdempotencyKey(idempotencyKey)

    suspend fun getByTagNumber(tagNumber: Long): StockItemDto =
        api.stock(tagNumber)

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

    private companion object {
        const val MAX_UPLOAD_BYTES = 10 * 1024 * 1024
        const val SUPPLIER_PAGE_SIZE = 100
        const val MAX_SUPPLIER_PAGES = 1000
        const val MAX_STOCK_PAGES = 100
    }
}
