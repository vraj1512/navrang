package com.navrang.rfidscanner.network

import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Header
import retrofit2.http.Multipart
import retrofit2.http.Part
import retrofit2.http.Query
import okhttp3.MultipartBody

interface NavrangApi {
    @POST("auth/login") suspend fun login(@Body request: LoginRequest): LoginResponse
    @GET("auth/me") suspend fun me(): UserDto
    @POST("auth/logout") suspend fun logout(): MessageResponse
    @GET("stock/{tagNumber}") suspend fun stock(@Path("tagNumber") tagNumber: Long): StockItemDto
    @GET("suppliers") suspend fun suppliers(
        @Query("page") page: Int = 1,
        @Query("page_size") pageSize: Int = 100,
    ): SupplierListResponse
    @Multipart
    @POST("upload") suspend fun uploadImage(@Part file: MultipartBody.Part): ImageUploadResponse
    @GET("stock") suspend fun stockItems(
        @Query("page") page: Int = 1,
        @Query("page_size") pageSize: Int = 100,
        @Query("status") status: String? = "in_stock",
        @Query("category") category: String? = null,
        @Query("tag_workflow") tagWorkflow: String? = null,
        @Query("search") search: String? = null,
        @Query("batch_id") batchId: String? = null,
    ): StockListResponse
    @POST("stock") suspend fun createStock(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body request: StockCreateRequest,
    ): StockItemDto
    @GET("stock/idempotency/{key}") suspend fun stockByIdempotencyKey(@Path("key") key: String): StockItemDto
    @GET("stock/batches/recent") suspend fun recentBatches(
        @Query("limit") limit: Int = 20,
    ): List<RecentBatchDto>
    @POST("stock/print-queue") suspend fun queuePrint(@Body request: PrintQueueRequest): PrintQueueResponse
    @POST("stock/rfid/scan") suspend fun scanRfid(@Body request: RfidScanRequest): RfidScanResponse
    @PATCH("stock/{tagNumber}/rfid") suspend fun verifyRfid(@Path("tagNumber") tagNumber: Long, @Body request: RfidVerifyRequest): StockItemDto
    @PATCH("stock/rfid/bulk") suspend fun verifyRfidBulk(@Body request: BulkRfidVerifyRequest): BulkRfidVerifyResponse
    @PATCH("stock/location/bulk") suspend fun assignLocationBulk(@Body request: BulkLocationAssignRequest): BulkLocationAssignResponse
    @GET("stock-tallies") suspend fun tallies(): TallyListResponse
    @GET("stock-tallies/categories") suspend fun tallyCategories(): TallyCategoriesResponse
    @POST("stock-tallies") suspend fun createTally(@Body request: CreateTallyRequest): TallyMutationResponse
    @GET("stock-tallies/{id}") suspend fun tally(@Path("id") id: String): StockTallyDto
    @POST("stock-tallies/{id}/resume") suspend fun resumeTally(@Path("id") id: String): StockTallyDto
    @POST("stock-tallies/{id}/scans") suspend fun scanTally(@Path("id") id: String, @Body request: TallyScanRequest): TallyMutationResponse
    @POST("stock-tallies/{id}/complete") suspend fun completeTally(@Path("id") id: String): TallyMutationResponse
    @GET("stock-tallies/{id}/report") suspend fun tallyReport(@Path("id") id: String): StockTallyDto
}
