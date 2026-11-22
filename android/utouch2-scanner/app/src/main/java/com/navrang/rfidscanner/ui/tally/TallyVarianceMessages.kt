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

internal fun tallyUnexpectedReasonMessage(reason: String, status: String? = null): String = when (reason) {
    "rfid_not_attached" -> "Printed tag not attached. Use Attach & Verify."
    "rfid_changed_after_snapshot" -> "RFID changed after tally started. Start a fresh tally."
    "rfid_not_bound" -> "ERP has no verified RFID binding. Use Attach & Verify."
    "tid_missing" -> "Chip TID was not read. Scan this item again closer."
    "tid_mismatch" -> "RFID chip does not match ERP. Use Attach & Verify."
    "wrong_category" -> "Different category (outside this tally). Not an error - count it in its own tally."
    "wrong_status" -> status
        ?.takeIf(String::isNotBlank)
        ?.let { "ERP status is ${it.replace('_', ' ')}. Verify the item or update ERP." }
        ?: "ERP status is not eligible for this physical tally."
    else -> reason.replace('_', ' ')
}
