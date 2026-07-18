package com.navrang.rfidscanner.scanner

import android.content.pm.PackageManager
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SeuicDeviceDiagnosticsTest {
    @Test
    fun targetDeviceExposesSeuicSystemSharedLibrary() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val sharedLibraries = context.packageManager.systemSharedLibraryNames?.toSet().orEmpty()

        assertTrue(
            "Target device does not expose the required com.seuic.uhf shared library",
            "com.seuic.uhf" in sharedLibraries,
        )
    }

    @Test
    fun deploymentMetadataIsExplicitAndWithinVendorLimits() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val applicationInfo = context.packageManager.getApplicationInfo(
            context.packageName,
            PackageManager.GET_META_DATA,
        )
        val metadata = applicationInfo.metaData
        val approvedRegion = metadata.getString(SeuicUhfScanner.META_APPROVED_REGION)?.trim().orEmpty()
        val power = metadata.getInt(SeuicUhfScanner.META_VERIFY_POWER_DBM, -1)
        val tidLength = metadata.getInt(SeuicUhfScanner.META_TID_LENGTH_BYTES, -1)
        val timeout = metadata.getInt(SeuicUhfScanner.META_INVENTORY_TIMEOUT_MS, -1)

        assertTrue("Approved SEUIC region must be configured", approvedRegion.isNotEmpty())
        assertFalse("FCC must never be configured for this deployment", approvedRegion.equals("FCC", true))
        assertTrue("Verification power must be 1..30 dBm", power in 1..30)
        assertTrue("TID byte length must be positive", tidLength > 0)
        assertTrue("inventoryOnce timeout must be 1..500 ms", timeout in 1..500)
    }

    @Test
    fun triggerDiagnosticNeverConsumesOrAssignsAKeyCode() {
        val unknownHardwareEvent = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_UNKNOWN)

        assertFalse(SeuicTriggerDiagnostics.observe(unknownHardwareEvent))
    }
}
