package com.navrang.rfidscanner.scanner

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class SeuicEpcParserTest {
    @Test
    fun extractsExact96BitEpcAndPreservesPcEpcSelector() {
        val parsed = SeuicEpcParser.parsePcEpc("3000 0000000000000000000036b1")

        assertEquals("30000000000000000000000036B1", parsed.pcEpcHex)
        assertEquals("0000000000000000000036B1", parsed.epcHex)
        assertArrayEquals(
            byteArrayOf(
                0x30,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x00,
                0x36,
                0xB1.toByte(),
            ),
            parsed.selectorBytes,
        )
    }

    @Test
    fun rejectsBareEpcBecauseTidReadsRequirePcEpcSelector() {
        assertThrows(IllegalArgumentException::class.java) {
            SeuicEpcParser.parsePcEpc("0000000000000000000036B1")
        }
    }

    @Test
    fun rejectsPcWordThatDoesNotDeclareSixEpcWords() {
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
}
