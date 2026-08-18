package com.navrang.rfidscanner.scanner

import android.content.pm.PackageManager
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertNotNull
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
        val batchEnabled = metadata.getBoolean(SeuicUhfScanner.META_BATCH_TALLY_ENABLED, false)

        assertTrue("Approved SEUIC region must be configured", approvedRegion.isNotEmpty())
        assertFalse("FCC must never be configured for this deployment", approvedRegion.equals("FCC", true))
        assertTrue("Verification power must be 0..33 dBm", power in 0..33)
        assertTrue("TID byte length must be positive", tidLength > 0)
        assertTrue("inventoryOnce timeout must be 1..500 ms", timeout in 1..500)
        assertTrue("Bulk RFID inventory must be enabled for stock workflows", batchEnabled)
    }

    @Test
    fun triggerDiagnosticNeverConsumesOrAssignsAKeyCode() {
        val unknownHardwareEvent = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_UNKNOWN)

        assertFalse(SeuicTriggerDiagnostics.observe(unknownHardwareEvent))
    }

    @Test
    fun closedRadioDiagnosticReportsDocumentedSeuicConfiguration() = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val diagnostics = ScannerFactory.create(context).diagnostics(testTid = false)

        assertTrue("SEUIC runtime should be available on the target device", diagnostics.available)
        assertTrue("SEUIC shared library should be declared by the target device", diagnostics.sharedLibraryPresent)
        assertTrue(
            "Unexpected or missing SEUIC region: ${diagnostics.region}",
            diagnostics.region in setOf("FCC", "ETSI", "China1", "China2"),
        )
        assertTrue(
            "SEUIC power should be within the documented 0..33 dBm range",
            diagnostics.powerDbm?.let { it in 0..33 } == true,
        )
        assertNotNull("SEUIC firmware version should be exposed", diagnostics.firmwareVersion)
    }

    @Test
    fun isolatedPhysicalTagReturnsFactoryTid() = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val scanner = ScannerFactory.create(context)
        val ownerToken = scanner.arm()
        var lastResult: TidDiagnosticResult? = null

        try {
            scanner.open()
            for (attempt in 1..10) {
                lastResult = scanner.diagnostics(testTid = true).tidTest
                if (lastResult?.success == true) break
                delay(200)
            }
        } finally {
            scanner.disarm(ownerToken)
            runCatching { scanner.close(ownerToken) }
        }

        assertTrue(
            "Isolated physical tag TID read failed: ${lastResult?.message ?: "no diagnostic result"}",
            lastResult?.success == true,
        )
        assertTrue(
            "Physical tag TID must contain data",
            !lastResult?.tid.isNullOrBlank(),
        )
    }
}
