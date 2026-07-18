package com.navrang.rfidscanner.scanner

import java.util.Locale

data class RegionCheck(
    val isAllowed: Boolean,
    val reason: String,
)

/**
 * Fail-closed policy for the UHF regulatory region.
 *
 * This class deliberately never calls UHFService.setRegion(). The approved value must be supplied
 * from deployment configuration after confirmation from SEUIC/SRK, and the device must already
 * report that exact value before inventory is permitted.
 */
class RegionPolicy(approvedRegion: String?) {
    private val configuredRegion = approvedRegion?.trim()?.takeIf(String::isNotEmpty)

    fun check(deviceRegion: String?): RegionCheck {
        val approved = configuredRegion
            ?: return RegionCheck(false, "Approved UHF region is not configured")

        if (approved.equals(FORBIDDEN_FCC_REGION, ignoreCase = true)) {
            return RegionCheck(false, "FCC is not an approved UHF region for this deployment")
        }

        val current = deviceRegion?.trim()?.takeIf(String::isNotEmpty)
            ?: return RegionCheck(false, "UTouch did not report its current UHF region")

        if (current.equals(FORBIDDEN_FCC_REGION, ignoreCase = true)) {
            return RegionCheck(false, "UTouch is configured for FCC; RFID inventory is blocked")
        }

        if (!current.uppercase(Locale.US).equals(approved.uppercase(Locale.US))) {
            return RegionCheck(
                false,
                "UTouch region '$current' does not match approved region '$approved'",
            )
        }

        return RegionCheck(true, "UTouch region matches the approved deployment region")
    }

    companion object {
        private const val FORBIDDEN_FCC_REGION = "FCC"
    }
}
