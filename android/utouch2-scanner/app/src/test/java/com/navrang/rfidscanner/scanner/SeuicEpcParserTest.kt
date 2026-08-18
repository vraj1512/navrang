package com.navrang.rfidscanner.scanner

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class SeuicEpcParserTest {
    @Test
    fun includesFullPcEpcBytesInTidSelector() {
        val parsed = SeuicEpcParser.parsePcEpc("3000 0000000000000000000036b1")

        assertEquals("30000000000000000000000036B1", parsed.pcEpcHex)
        assertEquals("0000000000000000000036B1", parsed.epcHex)
        assertArrayEquals(
            byteArrayOf(
                0x30, 0x00,
                0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
                0x36, 0xB1.toByte(),
            ),
            parsed.selectorBytes,
        )
    }

    @Test
    fun parsePcEpcRejectsInventoryIdThatHasNoPcWord() {
        assertThrows(IllegalArgumentException::class.java) {
            SeuicEpcParser.parsePcEpc("0000000000000000000036B1")
        }
    }

    @Test
    fun parsesRawInventoryEpcAndUsesRawBytesAsTidSelector() {
        val parsed = SeuicEpcParser.parseInventoryId("E28069150000502A5858C110")

        assertEquals("", parsed.pcEpcHex)
        assertEquals("E28069150000502A5858C110", parsed.epcHex)
        assertArrayEquals(
            byteArrayOf(
                0xE2.toByte(), 0x80.toByte(), 0x69, 0x15, 0x00, 0x00,
                0x50, 0x2A, 0x58, 0x58, 0xC1.toByte(), 0x10,
            ),
            parsed.selectorBytes,
        )
    }

    @Test
    fun parsesPcEpcInventoryIdThroughTheSameSelectorContract() {
        val parsed = SeuicEpcParser.parseInventoryId("30000000000000000000000036B1")

        assertEquals("30000000000000000000000036B1", parsed.pcEpcHex)
        assertEquals("0000000000000000000036B1", parsed.epcHex)
        // Full PC+EPC bytes so R106G reads the PC word for correct epclen in SELECT
        assertEquals(14, parsed.selectorBytes.size)
    }

    @Test
    fun parsesFreshHiggs10Factory128BitEpcForTidSelection() {
        val parsed = SeuicEpcParser.parseInventoryId(
            "4000 00000000000000000000000000000000",
        )

        assertEquals("400000000000000000000000000000000000", parsed.pcEpcHex)
        assertEquals("00000000000000000000000000000000", parsed.epcHex)
        assertEquals(18, parsed.selectorBytes.size)
    }

    @Test
    fun rejectsPcWordWhoseDeclaredLengthDoesNotMatchTheInventoryId() {
        assertThrows(IllegalArgumentException::class.java) {
            SeuicEpcParser.parsePcEpc("28000000000000000000000036B1")
        }
    }

    @Test
    fun validatesConfiguredTidByteLength() {
        assertEquals("E20034120123456789ABCDEF", SeuicEpcParser.normalizeTid("e200 34120123456789abcdef", 12))
        assertThrows(IllegalArgumentException::class.java) {
            SeuicEpcParser.normalizeTid("E200", 12)
        }
    }

    @Test
    fun normalizesOnlyExact96BitErpEpcValues() {
        assertEquals(
            "0000000000000000000036B1",
            SeuicEpcParser.normalizeEpc("0000 0000 0000 0000 0000 36b1"),
        )
        assertThrows(IllegalArgumentException::class.java) {
            SeuicEpcParser.normalizeEpc("30000000000000000000000036B1")
        }
        assertThrows(IllegalArgumentException::class.java) {
            SeuicEpcParser.normalizeEpc("not-an-epc")
        }
    }

    @Test
    fun targetSignalSelectsStrongestMatchingRssiAndIgnoresOtherTags() {
        val accumulator = TagSignalAccumulator("0000000000000000000036b1")

        accumulator.observe("0000000000000000000036B2", -20)
        accumulator.observe("invalid", -10)
        accumulator.observe("0000000000000000000036B1", null)
        accumulator.observe("0000000000000000000036B1", -67)
        accumulator.observe("0000 0000 0000 0000 0000 36b1", -41)
        accumulator.observe("0000000000000000000036B1", -52)

        assertEquals(
            TagSignal(
                epc = "0000000000000000000036B1",
                rssi = -41,
                observedAtMillis = 1234L,
            ),
            accumulator.result(observedAtMillis = 1234L),
        )
    }

    @Test
    fun targetAccumulatorIsEmptyUntilTheCurrentCycleObservesTheTag() {
        val accumulator = TagSignalAccumulator("0000000000000000000036B1")

        assertEquals(null, accumulator.result(observedAtMillis = 1000L))

        accumulator.observe("0000000000000000000036B1", -58)

        assertEquals(-58, accumulator.result(2000L)?.rssi)
    }

    @Test
    fun freshSignalTrackerExpiresOldCallbacksWithoutForgettingTheLatestRead() {
        val tracker = FreshTagSignalTracker(
            targetEpc = "0000000000000000000036B1",
            freshnessMillis = 750L,
        )

        assertEquals(null, tracker.observe("0000000000000000000036B2", -20, 1000L))
        assertEquals(-61, tracker.observe("0000000000000000000036B1", -61, 1000L)?.rssi)
        assertEquals(-48, tracker.observe("0000000000000000000036B1", -48, 1000L)?.rssi)
        assertEquals(-48, tracker.current(1750L)?.rssi)
        assertEquals(null, tracker.current(1751L))
        assertEquals(-48, tracker.latest()?.rssi)
    }

    @Test
    fun freshSignalTrackerUsesAWeakerNewReadInsteadOfKeepingAnOldPeak() {
        val tracker = FreshTagSignalTracker(
            targetEpc = "0000000000000000000036B1",
            freshnessMillis = 750L,
        )

        tracker.observe("0000000000000000000036B1", -35, 1000L)
        tracker.observe("0000000000000000000036B1", -72, 1100L)

        assertEquals(-72, tracker.current(1100L)?.rssi)
    }
}
