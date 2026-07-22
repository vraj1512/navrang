package com.navrang.rfidscanner.ui.stock

import com.navrang.rfidscanner.network.SupplierDto
import com.navrang.rfidscanner.network.UserDto

data class SupplierPurityPreset(
    val supplierPurity: Double,
    val purity: String,
    val touch: String,
    val label: String,
)

object StockEntryPolicy {
    val purityPresets = listOf(
        SupplierPurityPreset(92.0, "22K", "916", "92 -> 916 (22K)"),
        SupplierPurityPreset(84.0, "20K", "833", "84 -> 833 (20K)"),
        SupplierPurityPreset(75.0, "18K", "750", "75 -> 750 (18K)"),
        SupplierPurityPreset(58.5, "14K", "585", "58.5 -> 585 (14K)"),
    )

    fun canAddStock(user: UserDto?): Boolean = user != null && (
        user.role == "admin" || "inventory_write" in user.allowedModules
    )

    fun photosRequired(user: UserDto?): Boolean = user?.role != "admin"

    fun validateEvidence(
        user: UserDto?,
        supplierId: String?,
        supplierPurity: Double?,
        wastageText: String,
        jewelleryPhotoUrl: String?,
        supplierTagPhotoUrl: String?,
    ): String? {
        if (!photosRequired(user)) return null
        if (supplierId.isNullOrBlank()) return "Choose a supplier."
        if (supplierPurity == null) return "Choose supplier purity."
        val wastage = wastageText.trim().toDoubleOrNull()
        if (wastage == null || wastage < 0) return "Enter supplier wastage."
        if (jewelleryPhotoUrl.isNullOrBlank()) return "Add a jewellery photo."
        if (supplierTagPhotoUrl.isNullOrBlank()) return "Add the supplier tag photo."
        return null
    }

    fun supplierWastageFor(supplier: SupplierDto?, supplierPurity: Double): Double? {
        val whole = supplierPurity.toInt().takeIf { it.toDouble() == supplierPurity }?.toString()
        val keys = listOfNotNull(
            whole,
            supplierPurity.toString(),
            String.format(java.util.Locale.US, "%.1f", supplierPurity),
        ).distinct()
        return keys.firstNotNullOfOrNull { supplier?.defaultWastage.orEmpty()[it] }
    }

    fun supplierWastageTextFor(supplier: SupplierDto?, supplierPurity: Double?): String {
        val wastage = supplierPurity?.let { supplierWastageFor(supplier, it) } ?: return ""
        return if (wastage % 1.0 == 0.0) wastage.toInt().toString() else wastage.toString()
    }
}
