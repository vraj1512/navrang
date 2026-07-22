package com.navrang.rfidscanner.ui.stock

import com.navrang.rfidscanner.network.SupplierDto
import com.navrang.rfidscanner.network.UserDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StockEntryPolicyTest {
    private val vrja = UserDto("admin-1", "VRJA", "VRJA", "admin")
    private val vivek = UserDto(
        "staff-1",
        "VIVEK",
        "VIVEK",
        "staff",
        listOf("inventory_read", "inventory_write"),
    )

    @Test fun authorizedVrjaAndVivekCanReachAddStock() {
        assertTrue(StockEntryPolicy.canAddStock(vrja))
        assertTrue(StockEntryPolicy.canAddStock(vivek))
        assertFalse(StockEntryPolicy.canAddStock(null))
        assertFalse(StockEntryPolicy.canAddStock(vivek.copy(allowedModules = listOf("inventory_read"))))
        assertFalse(StockEntryPolicy.photosRequired(vrja))
        assertTrue(StockEntryPolicy.photosRequired(vivek))
    }

    @Test fun vivekMustProvideSupplierTermsAndBothPhotos() {
        assertEquals(
            "Choose a supplier.",
            StockEntryPolicy.validateEvidence(vivek, null, null, "", null, null),
        )
        assertEquals(
            "Choose supplier purity.",
            StockEntryPolicy.validateEvidence(vivek, "supplier-1", null, "", null, null),
        )
        assertEquals(
            "Enter supplier wastage.",
            StockEntryPolicy.validateEvidence(vivek, "supplier-1", 92.0, "", null, null),
        )
        assertEquals(
            "Add a jewellery photo.",
            StockEntryPolicy.validateEvidence(vivek, "supplier-1", 92.0, "4.5", null, null),
        )
        assertEquals(
            "Add the supplier tag photo.",
            StockEntryPolicy.validateEvidence(vivek, "supplier-1", 92.0, "4.5", "/api/images/ring.jpg", null),
        )
        assertNull(
            StockEntryPolicy.validateEvidence(
                vivek,
                "supplier-1",
                92.0,
                "4.5",
                "/api/images/ring.jpg",
                "/api/images/tag.jpg",
            ),
        )
    }

    @Test fun adminMayLeaveSupplierEvidenceAndPhotosEmpty() {
        assertNull(StockEntryPolicy.validateEvidence(vrja, null, null, "", null, null))
    }

    @Test fun supplierPurityPresetMatchesBackendAndLoadsSavedWastage() {
        val preset = StockEntryPolicy.purityPresets.single { it.supplierPurity == 84.0 }
        val supplier = SupplierDto(
            id = "supplier-1",
            name = "Rajkot Gold Works",
            defaultWastage = mapOf("84" to 4.5),
        )

        assertEquals("20K", preset.purity)
        assertEquals("833", preset.touch)
        assertEquals(
            4.5,
            StockEntryPolicy.supplierWastageFor(supplier, preset.supplierPurity) ?: 0.0,
            0.0,
        )
    }

    @Test fun missingSupplierPresetClearsPreviouslySelectedWastage() {
        val supplier = SupplierDto(
            id = "supplier-1",
            name = "Rajkot Gold Works",
            defaultWastage = mapOf("92" to 4.5),
        )

        assertEquals("4.5", StockEntryPolicy.supplierWastageTextFor(supplier, 92.0))
        assertEquals("", StockEntryPolicy.supplierWastageTextFor(supplier, 84.0))
        assertEquals("", StockEntryPolicy.supplierWastageTextFor(supplier, null))
        assertEquals("", StockEntryPolicy.supplierWastageTextFor(null, 92.0))
    }
}
