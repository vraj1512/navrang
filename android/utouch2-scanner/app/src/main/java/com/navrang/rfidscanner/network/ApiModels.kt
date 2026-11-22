package com.navrang.rfidscanner.network

import com.squareup.moshi.Json

data class LoginRequest(val username: String, val password: String, @Json(name = "remember_me") val rememberMe: Boolean = false)
data class LoginResponse(val message: String, val user: UserDto)
data class UserDto(val id: String, val username: String, @Json(name = "full_name") val fullName: String, val role: String, @Json(name = "allowed_modules") val allowedModules: List<String> = emptyList())
data class MessageResponse(val message: String? = null)
data class SupplierDto(
    val id: String,
    val name: String,
    @Json(name = "default_wastage") val defaultWastage: Map<String, Double>? = emptyMap(),
)
data class SupplierListResponse(
    val items: List<SupplierDto> = emptyList(),
    val total: Int = items.size,
    val page: Int = 1,
    @Json(name = "page_size") val pageSize: Int = items.size,
    @Json(name = "total_pages") val totalPages: Int = 1,
)
data class ImageUploadResponse(val filename: String, val url: String)

data class StockItemDto(
    val id: String, @Json(name = "tag_number") val tagNumber: Long, @Json(name = "item_name") val itemName: String,
    val category: String, val subcategory: String? = null, val purity: String, val touch: String,
    @Json(name = "gross_weight_grams") val grossWeightGrams: Double,
    @Json(name = "less_weight_grams") val lessWeightGrams: Double = 0.0,
    @Json(name = "packaging_weight_grams") val packagingWeightGrams: Double = 0.0,
    @Json(name = "melting_ghat_grams") val meltingGhatGrams: Double = 0.0,
    @Json(name = "net_weight_grams") val netWeightGrams: Double,
    @Json(name = "making_code") val makingCode: String,
    @Json(name = "making_charges") val makingCharges: Double = 0.0,
    @Json(name = "diamond_charges") val diamondCharges: Double = 0.0,
    @Json(name = "rhodium_charges") val rhodiumCharges: Double = 0.0,
    @Json(name = "hallmark_charges") val hallmarkCharges: Double = 0.0,
    @Json(name = "other_charges") val otherCharges: Double = 0.0,
    @Json(name = "other_charges_desc") val otherChargesDesc: String? = null,
    val huid: String? = null, @Json(name = "has_bis_hallmark") val hasBisHallmark: Boolean = false,
    val size: String? = null, val status: String, val location: String, val shelf: String? = null,
    @Json(name = "supplier_id") val supplierId: String? = null,
    @Json(name = "supplier_name") val supplierName: String? = null,
    @Json(name = "supplier_purity") val supplierPurity: Double? = null,
    @Json(name = "supplier_batch") val supplierBatch: String? = null,
    @Json(name = "supplier_tag_image_url") val supplierTagImageUrl: String? = null,
    @Json(name = "batch_id") val batchId: String? = null,
    @Json(name = "storage_location_name") val storageLocationName: String? = null,
    @Json(name = "po_number") val poNumber: String? = null, val notes: String? = null,
    @Json(name = "invoice_id") val invoiceId: String? = null,
    @Json(name = "rfid_epc") val rfidEpc: String? = null,
    @Json(name = "rfid_tid") val rfidTid: String? = null,
    @Json(name = "rfid_encoded_at") val rfidEncodedAt: String? = null,
    @Json(name = "tag_workflow_required") val tagWorkflowRequired: Boolean = false,
    @Json(name = "tag_workflow_state") val tagWorkflowState: String? = null,
    @Json(name = "tag_print_job_id") val tagPrintJobId: String? = null,
    @Json(name = "tag_printed_at") val tagPrintedAt: String? = null,
    @Json(name = "tag_verified_at") val tagVerifiedAt: String? = null,
    @Json(name = "image_urls") val imageUrls: List<String> = emptyList(),
    @Json(name = "thumbnail_url") val thumbnailUrl: String? = null,
    val metal: String = "Gold",
    @Json(name = "piece_count") val pieceCount: Int = 1,
    @Json(name = "making_charge_type") val makingChargeType: String = "Fixed",
    @Json(name = "making_charge_rate") val makingChargeRate: Double = 0.0,
    @Json(name = "wastage_percent") val wastagePercent: Double = 0.0,
    val addons: List<StockAddonRequest> = emptyList(),
)

data class StockAddonRequest(
    @Json(name = "addon_type") val addonType: String,
    val label: String = "",
    val quantity: Int = 1,
    val weight: Double = 0.0,
    val rate: Double = 0.0,
    val amount: Double = 0.0,
)

data class StockCreateRequest(
    @Json(name = "item_name") val itemName: String, val category: String, val subcategory: String?, val purity: String, val touch: String,
    @Json(name = "gross_weight_grams") val grossWeightGrams: Double,
    @Json(name = "less_weight_grams") val lessWeightGrams: Double,
    @Json(name = "packaging_weight_grams") val packagingWeightGrams: Double,
    @Json(name = "melting_ghat_grams") val meltingGhatGrams: Double,
    @Json(name = "net_weight_grams") val netWeightGrams: Double,
    @Json(name = "making_code") val makingCode: String,
    @Json(name = "making_charges") val makingCharges: Double,
    @Json(name = "diamond_charges") val diamondCharges: Double,
    @Json(name = "rhodium_charges") val rhodiumCharges: Double,
    @Json(name = "hallmark_charges") val hallmarkCharges: Double,
    @Json(name = "other_charges") val otherCharges: Double,
    @Json(name = "other_charges_desc") val otherChargesDesc: String?, val huid: String?,
    @Json(name = "has_bis_hallmark") val hasBisHallmark: Boolean, val size: String?, val status: String, val location: String,
    val shelf: String?, @Json(name = "supplier_id") val supplierId: String?,
    @Json(name = "supplier_purity") val supplierPurity: Double? = null,
    @Json(name = "supplier_batch") val supplierBatch: String?, @Json(name = "po_number") val poNumber: String?, val notes: String?,
    @Json(name = "image_urls") val imageUrls: List<String> = emptyList(), @Json(name = "thumbnail_url") val thumbnailUrl: String? = null,
    @Json(name = "supplier_tag_image_url") val supplierTagImageUrl: String? = null,
    val metal: String = "Gold",
    @Json(name = "piece_count") val pieceCount: Int = 1,
    @Json(name = "making_charge_type") val makingChargeType: String = "Fixed",
    @Json(name = "making_charge_rate") val makingChargeRate: Double = 0.0,
    @Json(name = "wastage_percent") val wastagePercent: Double = 0.0,
    val addons: List<StockAddonRequest> = emptyList(),
)
data class PrintQueueRequest(
    @Json(name = "tag_number") val tagNumber: Long,
    val copies: Int = 1,
    @Json(name = "force_reprint") val forceReprint: Boolean = false,
    val reason: String? = null,
)
data class PrintJobDto(val id: String, val status: String, @Json(name = "tag_number") val tagNumber: Long)
data class PrintQueueResponse(val job: PrintJobDto, @Json(name = "already_queued") val alreadyQueued: Boolean = false)

data class RfidScanRequest(val epcs: List<String>, @Json(name = "expected_tag_numbers") val expectedTagNumbers: List<Long>, @Json(name = "tid_by_epc") val tidByEpc: Map<String, String>)
data class RfidMissingDto(@Json(name = "tag_number") val tagNumber: Long, @Json(name = "expected_epc") val expectedEpc: String)
data class RfidUnexpectedDto(val epc: String, @Json(name = "decoded_tag_number") val decodedTagNumber: Long? = null, val reason: String)
data class RfidInvalidDto(val epc: String, val reason: String)
data class RfidScanResponse(
    val present: List<StockItemDto> = emptyList(), val missing: List<RfidMissingDto> = emptyList(),
    val unexpected: List<RfidUnexpectedDto> = emptyList(), val invalid: List<RfidInvalidDto> = emptyList(),
    @Json(name = "duplicate_epcs") val duplicateEpcs: List<String> = emptyList(),
    @Json(name = "verification_tokens") val verificationTokens: Map<String, String> = emptyMap(),
)
data class RfidVerifyRequest(@Json(name = "rfid_epc") val rfidEpc: String, @Json(name = "rfid_tid") val rfidTid: String, @Json(name = "verification_token") val verificationToken: String, val source: String = "utouch2")
data class BulkRfidVerifyItem(
    @Json(name = "tag_number") val tagNumber: Long,
    @Json(name = "rfid_epc") val rfidEpc: String,
    @Json(name = "verification_token") val verificationToken: String,
    @Json(name = "rfid_tid") val rfidTid: String,
)
data class BulkRfidVerifyRequest(val items: List<BulkRfidVerifyItem>, val source: String = "utouch2")
data class BulkRfidFailureDto(@Json(name = "tag_number") val tagNumber: Long, val detail: String)
data class BulkRfidVerifyResponse(
    val verified: List<StockItemDto> = emptyList(),
    val failed: List<BulkRfidFailureDto> = emptyList(),
)

data class BulkLocationAssignRequest(
    @Json(name = "location_name") val locationName: String,
    val epcs: List<String>,
    @Json(name = "tid_by_epc") val tidByEpc: Map<String, String>,
)
data class BulkLocationRejectedDto(
    val epc: String,
    @Json(name = "tag_number") val tagNumber: Long? = null,
    val detail: String,
)
data class BulkLocationAssignResponse(
    @Json(name = "location_name") val locationName: String,
    val assigned: List<StockItemDto> = emptyList(),
    val rejected: List<BulkLocationRejectedDto> = emptyList(),
)

data class CreateTallyRequest(
    val name: String,
    @Json(name = "location_scope") val locationScope: String,
    @Json(name = "idempotency_key") val idempotencyKey: String,
    val notes: String? = null,
    val categories: List<String>? = null,
)
data class TallyCategoryDto(val category: String, val expected: Int = 0)
data class TallyCategoriesResponse(val items: List<TallyCategoryDto> = emptyList())
data class TallyScanRequest(
    @Json(name = "batch_id") val batchId: String,
    val epcs: List<String>,
    @Json(name = "tid_by_epc") val tidByEpc: Map<String, String>,
    @Json(name = "tids_by_epc") val tidsByEpc: Map<String, List<String>> = emptyMap(),
)
data class TallyCounts(
    val expected: Int = 0, val scanned: Int = 0, val missing: Int = 0,
    val unexpected: Int = 0, val duplicate: Int = 0, val invalid: Int = 0,
)
data class TallyBreakdownRow(val value: String, val expected: Int = 0, val scanned: Int = 0, val missing: Int = 0)
data class TallyBreakdown(
    val purity: List<TallyBreakdownRow> = emptyList(),
    val location: List<TallyBreakdownRow> = emptyList(),
    val metal: List<TallyBreakdownRow> = emptyList(),
    val category: List<TallyBreakdownRow> = emptyList(),
)
data class TallyItemDto(
    @Json(name = "tag_number") val tagNumber: Long,
    @Json(name = "expected_epc") val expectedEpc: String,
    @Json(name = "item_name") val itemName: String,
    val category: String,
    val purity: String,
    val location: String,
    val status: String,
    val shelf: String? = null,
    val huid: String? = null,
    val metal: String = "Unknown",
    @Json(name = "image_urls") val imageUrls: List<String> = emptyList(),
    @Json(name = "thumbnail_url") val thumbnailUrl: String? = null,
    @Json(name = "rfid_encoded") val rfidEncoded: Boolean = false,
)
data class TallyUnexpectedDto(
    val epc: String,
    @Json(name = "decoded_tag_number") val decodedTagNumber: Long? = null,
    val reason: String,
    val status: String? = null,
)
data class TallyInvalidReadDto(val epc: String, val reason: String)
data class StockTallyDto(
    val id: String, val name: String = "Stock tally", val status: String,
    @Json(name = "location_scope") val locationScope: String = "all",
    val categories: List<String>? = null,
    @Json(name = "eligibility_rule") val eligibilityRule: String? = null, val notes: String? = null,
    @Json(name = "expected_snapshot") val expectedSnapshot: List<TallyItemDto> = emptyList(),
    @Json(name = "scanned_items") val scannedItems: List<TallyItemDto> = emptyList(),
    @Json(name = "missing_items") val missingItems: List<TallyItemDto> = emptyList(),
    @Json(name = "unexpected_reads") val unexpectedReads: List<TallyUnexpectedDto> = emptyList(),
    @Json(name = "invalid_reads") val invalidReads: List<TallyInvalidReadDto> = emptyList(),
    @Json(name = "duplicate_epcs") val duplicateEpcs: List<String> = emptyList(),
    val counts: TallyCounts = TallyCounts(), val breakdown: TallyBreakdown = TallyBreakdown(),
    @Json(name = "scan_batch_count") val scanBatchCount: Int = 0,
) {
    val expectedCount get() = counts.expected
    val scannedCount get() = counts.scanned
    val missingCount get() = counts.missing
    val unexpectedCount get() = counts.unexpected
}
data class TallyListResponse(val items: List<StockTallyDto> = emptyList(), val total: Int = items.size)
data class TallyMutationResponse(val session: StockTallyDto, @Json(name = "idempotent_replay") val idempotentReplay: Boolean = false)

data class StockListResponse(
    val items: List<StockItemDto> = emptyList(),
    val total: Int = items.size,
    val page: Int = 1,
    @Json(name = "page_size") val pageSize: Int = items.size,
    @Json(name = "total_pages") val totalPages: Int = 1,
)

data class RecentBatchDto(
    @Json(name = "batch_id") val batchId: String,
    @Json(name = "item_count") val itemCount: Int = 0,
    @Json(name = "gross_weight_grams") val grossWeightGrams: Double = 0.0,
    @Json(name = "net_weight_grams") val netWeightGrams: Double = 0.0,
    @Json(name = "supplier_names") val supplierNames: List<String> = emptyList(),
    @Json(name = "tag_ready_count") val tagReadyCount: Int = 0,
    @Json(name = "print_pending_count") val printPendingCount: Int = 0,
    @Json(name = "last_entry_at") val lastEntryAt: String? = null,
)
