package com.navrang.rfidscanner.scanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class SeuicTidReaderTest {
    @Test
    fun acceptsExactNonZeroEmbeddedTid() {
        assertEquals(
            "E28069150000502A5858C110",
            SeuicTidReader.parseEmbedded("e280 69150000502a5858c110", 12),
        )
        assertEquals(null, SeuicTidReader.parseEmbedded("", 12))
        assertEquals(null, SeuicTidReader.parseEmbedded("000000000000000000000000", 12))
        assertEquals(null, SeuicTidReader.parseEmbedded("E280", 12))
    }

    @Test
    fun triesDocumentedFourBytePasswordBeforeVendorDemoBuffer() {
        val attemptedSizes = mutableListOf<Int>()

        val result = SeuicTidReader.read(expectedByteLength = 12) { password, output ->
            attemptedSizes += password.size
            if (password.size == SeuicTidReader.VENDOR_DEMO_PASSWORD_BUFFER_BYTES) {
                output[0] = 0xE2.toByte()
                true
            } else {
                false
            }
        }

        assertEquals(listOf(4, 16), attemptedSizes)
        assertEquals(16, result.passwordBufferBytes)
        assertEquals(12, result.tidBytes.size)
        assertEquals(0xE2.toByte(), result.tidBytes.first())
    }

    @Test
    fun stopsAfterDocumentedPasswordSucceeds() {
        var attempts = 0

        val result = SeuicTidReader.read(expectedByteLength = 12) { password, output ->
            attempts += 1
            output[0] = 1
            assertEquals(4, password.size)
            true
        }

        assertEquals(1, attempts)
        assertEquals(4, result.passwordBufferBytes)
    }

    @Test
    fun failureIdentifiesBothPasswordAttemptsPrecisely() {
        val failure = assertThrows(ScannerException.TidReadFailed::class.java) {
            SeuicTidReader.read(expectedByteLength = 12) { password, output ->
                if (password.size == 4) false else true.also { output.fill(0) }
            }
        }

        assertTrue(failure.message.orEmpty().contains("4-byte zero password returned false"))
        assertTrue(failure.message.orEmpty().contains("16-byte zero password returned all-zero TID data"))
    }

    @Test
    fun inventoryAccumulatorUpgradesBlankObservationToEmbeddedTid() {
        val accumulator = SeuicInventoryAccumulator<String>()

        accumulator.add("EPC-A", null, "A without TID")
        accumulator.add("EPC-B", "TID-B", "B with TID")
        accumulator.add("EPC-A", "TID-A", "A with TID")
        accumulator.add("EPC-A", null, "A blank again")

        assertEquals(listOf("A with TID", "B with TID"), accumulator.values())
    }

    @Test
    fun inventoryAccumulatorPreservesTwoTidsSharingOneEpc() {
        val accumulator = SeuicInventoryAccumulator<String>()

        accumulator.add("EPC-A", "TID-1", "first chip")
        accumulator.add("EPC-A", "TID-2", "second chip")
        accumulator.add("EPC-A", "TID-1", "repeat of first chip")

        assertEquals(listOf("first chip", "second chip"), accumulator.values())
    }
}
