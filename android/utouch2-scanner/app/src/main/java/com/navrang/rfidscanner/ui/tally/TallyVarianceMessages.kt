package com.navrang.rfidscanner.ui.tally

private val blockingCompletionReasons = setOf(
    "rfid_changed_after_snapshot",
    "rfid_not_attached",
    "rfid_not_bound",
    "tid_mismatch",
    "tid_missing",
)

internal fun tallyReasonBlocksCompletion(reason: String): Boolean =
    reason in blockingCompletionReasons

/** Reasons that are informational, not stock problems: never render them as red errors. */
internal fun tallyReasonIsInformational(reason: String): Boolean =
    reason in setOf("wrong_category", "stock_item_invoiced")

internal fun tallyUnexpectedReasonMessage(reason: String, status: String? = null): String = when (reason) {
    "rfid_not_attached" -> "Printed tag not attached. Use Attach & Verify."
    "rfid_changed_after_snapshot" -> "RFID changed after tally started. Start a fresh tally."
    "rfid_not_bound" -> "ERP has no verified RFID binding. Use Attach & Verify."
    "tid_missing" -> "Chip TID was not read. Scan this item again closer."
    "tid_mismatch" -> "RFID chip does not match ERP. Use Attach & Verify."
    "wrong_category" -> "Different category (outside this tally). Not an error - count it in its own tally."
    "stock_item_invoiced" -> "Sold item - already invoiced in ERP. Its tag is still nearby. Not an error; remove the tag when the piece leaves the shop."
    "stock_item_not_found" -> "Tag is in the NJ range but ERP has no item for it. Check ERP stock."
    "stock_item_deleted" -> "Item was deleted in ERP but its tag is still in range."
    "outside_erp_tag_range" -> "Not a Navrang tag (foreign RFID in range). Ignored."
    "not_in_frozen_snapshot" -> "Tag was not in this tally's snapshot. It became eligible after the tally started - count it in a fresh tally."
    "wrong_location" -> "Item belongs to another location in ERP. Update its location or count it there."
    "wrong_status" -> status
        ?.takeIf(String::isNotBlank)
        ?.let { "ERP status is ${it.replace('_', ' ')}. Verify the item or update ERP." }
        ?: "ERP status is not eligible for this physical tally."
    else -> reason.replace('_', ' ')
}
