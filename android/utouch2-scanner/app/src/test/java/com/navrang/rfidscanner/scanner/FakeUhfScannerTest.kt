package com.navrang.rfidscanner.scanner

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FakeUhfScannerTest {
    private val read = RfidTagRead(
        epc = "0000000000000000000036B1",
        tid = "E28068940000502D3A9C1234",
        rssi = -42,
    )

    @Test
    fun lifecycleAndSingleReadStayDeterministic() = runTest {
        val scanner = FakeUhfScanner(listOf(read))
        assertFalse(scanner.status().ready)

        assertTrue(scanner.open().ready)
        assertEquals(read, scanner.scanSingle())
        assertTrue(scanner.status().ready)

        scanner.stop()
        assertTrue(scanner.status().ready)
        scanner.close()
        assertFalse(scanner.status().ready)
    }

    @Test
    fun scanRequiresOpenScanner() = runTest {
        val scanner = FakeUhfScanner(listOf(read))

        expectFailure<ScannerException.Unavailable> { scanner.scanSingle() }
    }

    @Test
    fun oneScanConsumesExactlyOneQueuedTag() = runTest {
        val second = read.copy(epc = "0000000000000000000036B2")
        val scanner = FakeUhfScanner(listOf(read, second))
        scanner.open()

        assertEquals(read, scanner.scanSingle())
        assertEquals(second, scanner.scanSingle())
        expectFailure<ScannerException.NoTag> { scanner.scanSingle() }
    }

    @Test
    fun physicalSingleInventoryGuardRejectsZeroAndMultipleTags() {
        val second = read.copy(epc = "0000000000000000000036B2")

        assertEquals(read, requireSingleInventoryResult(listOf(read)))
        org.junit.Assert.assertThrows(ScannerException.NoTag::class.java) {
            requireSingleInventoryResult<RfidTagRead>(emptyList())
        }
        org.junit.Assert.assertThrows(ScannerException.MultipleTags::class.java) {
            requireSingleInventoryResult(listOf(read, second))
        }
    }

    @Test
    fun unavailableScannerKeepsNormalPhonePreviewFailClosed() = runTest {
        val scanner = UnavailableUhfScanner("SEUIC UTouch2 required")

        assertFalse(scanner.status().ready)
        assertEquals("SEUIC UTouch2 required", scanner.status().message)
        assertFalse(scanner.diagnostics().available)
        assertFalse(scanner.diagnostics().tidReadSupported)
        expectFailure<ScannerException.Unavailable> { scanner.open() }
        expectFailure<ScannerException.Unavailable> { scanner.scanSingle() }
        expectFailure<ScannerException.Unavailable> { scanner.scanBatch() }
        expectFailure<ScannerException.Unavailable> { scanner.scanContinuous() }
        expectFailure<ScannerException.Unavailable> { scanner.locate(read.epc) }
    }

    @Test
    fun scanContinuousReturnsAllQueuedTagsAndFiresProgress() = runTest {
        val second = read.copy(epc = "4E4A00014002", tid = "E28068940000502D3A9C4321")
        val scanner = FakeUhfScanner(listOf(read, second))
        val progressEvents = mutableListOf<Int>()
        scanner.open()

        val reads = scanner.scanContinuous(onProgress = { progressEvents += it })

        assertEquals(2, reads.size)
        assertEquals(listOf(2), progressEvents)
    }

    @Test
    fun scanContinuousThrowsNoTagOnEmptyQueue() = runTest {
        val scanner = FakeUhfScanner()
        scanner.open()

        expectFailure<ScannerException.NoTag> { scanner.scanContinuous() }
    }

    @Test
    fun scanContinuousRequiresOpenScanner() = runTest {
        val scanner = FakeUhfScanner(listOf(read))

        expectFailure<ScannerException.Unavailable> { scanner.scanContinuous() }
    }

    @Test
    fun locateUsesOneDeterministicWindowAndReturnsOnlyStrongestTargetSignal() = runTest {
        val scanner = FakeUhfScanner(nowMillis = { 9876L })
        scanner.enqueueLocationWindow(
            listOf(
                read.copy(epc = "0000000000000000000036B2", rssi = -20),
                read.copy(rssi = -64),
                read.copy(rssi = -38),
            ),
        )
        scanner.enqueueLocationWindow(listOf(read.copy(epc = "0000000000000000000036B2")))
        scanner.open()

        assertEquals(
            TagSignal(read.epc, rssi = -38, observedAtMillis = 9876L),
            scanner.locate("0000 0000 0000 0000 0000 36b1"),
        )
        assertEquals(null, scanner.locate(read.epc))
    }

    @Test
    fun locateRejectsInvalidTargetAndDisarmedSessions() = runTest {
        val scanner = FakeUhfScanner(listOf(read))
        scanner.open()

        expectFailure<ScannerException.InvalidTag> { scanner.locate("36B1") }
        val owner = scanner.arm()
        scanner.disarm(owner)
        expectFailure<ScannerException.Unavailable> { scanner.locate(read.epc) }
    }

    @Test
    fun fakeDiagnosticsReportsExplicitTidProbeWithoutConsumingRead() = runTest {
        val scanner = FakeUhfScanner(listOf(read))
        scanner.open()

        val diagnostics = scanner.diagnostics(testTid = true)

        assertTrue(diagnostics.available)
        assertTrue(diagnostics.ready)
        assertTrue(diagnostics.tidReadSupported)
        assertEquals("FAKE", diagnostics.firmwareVersion)
        assertEquals(read.epc, diagnostics.tidTest?.epc)
        assertEquals(read.tid, diagnostics.tidTest?.tid)
        assertEquals(12, diagnostics.tidTest?.byteLength)
        assertEquals(read, scanner.scanSingle())
    }

    private suspend inline fun <reified T : Throwable> expectFailure(crossinline block: suspend () -> Unit) {
        try {
            block()
            throw AssertionError("Expected ${T::class.java.simpleName}")
        } catch (error: Throwable) {
            if (error !is T) throw error
        }
    }
}
