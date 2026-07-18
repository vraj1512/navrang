package com.navrang.rfidscanner.scanner

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RegionPolicyTest {
    @Test
    fun blocksWhenApprovedRegionIsUnconfigured() {
        assertFalse(RegionPolicy(null).check("ETSI").isAllowed)
        assertFalse(RegionPolicy("  ").check("ETSI").isAllowed)
    }

    @Test
    fun blocksFccAsApprovedOrDeviceRegion() {
        assertFalse(RegionPolicy("FCC").check("FCC").isAllowed)
        assertFalse(RegionPolicy("ETSI").check("FCC").isAllowed)
    }

    @Test
    fun blocksMismatchAndMissingDeviceRegion() {
        assertFalse(RegionPolicy("ETSI").check("India").isAllowed)
        assertFalse(RegionPolicy("ETSI").check(null).isAllowed)
    }

    @Test
    fun permitsOnlyExactConfiguredRegionIgnoringCase() {
        assertTrue(RegionPolicy("ETSI").check("etsi").isAllowed)
    }
}
