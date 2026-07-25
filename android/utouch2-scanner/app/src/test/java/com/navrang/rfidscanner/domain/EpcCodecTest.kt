package com.navrang.rfidscanner.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class EpcCodecTest {
    @Test fun encodesNewStockTagWithNjPrefix() {
        assertEquals("4E4A00014000", EpcCodec.forTag(14000))
        assertEquals("4E4A00014001", EpcCodec.forTag(14001))
        assertEquals("4E4A00017000", EpcCodec.forTag(17000))
    }

    @Test fun encodesLegacyTagAsTwelveHex() {
        assertEquals("0000000036AF", EpcCodec.forTag(13999))
        assertEquals("0000000003E9", EpcCodec.forTag(1001))
    }

    @Test fun roundTripsNewAndLegacyTags() {
        listOf(1001L, 13999L, 14000L, 14001L, 17000L, 99_999_999L).forEach { tag ->
            assertEquals(tag, EpcCodec.tagForEpc(EpcCodec.forTag(tag)))
        }
    }

    @Test fun stripsReaderZeroPaddingOnNjEpc() {
        assertEquals("4E4A00014001", EpcCodec.normalize("4E4A00014001000000000000"))
        assertEquals("4E4A00014001", EpcCodec.normalize("0000000000004E4A00014001"))
        assertEquals(14001L, EpcCodec.tagForEpc("4E4A00014001000000000000"))
    }

    @Test fun normalizesWhitespaceAndCase() {
        assertEquals("4E4A00014001", EpcCodec.normalize(" 4e4a 0001 4001\n"))
    }

    @Test fun rejectsMalformedEpc() {
        assertThrows(IllegalArgumentException::class.java) { EpcCodec.normalize("36B1") }
        assertThrows(IllegalArgumentException::class.java) { EpcCodec.normalize("4E4AABCDEFGH") }
    }

    @Test fun rejectsTagOutsideRfidRange() {
        assertThrows(IllegalArgumentException::class.java) { EpcCodec.forTag(100_000_000) }
    }

    @Test fun detectsNavrangEpcPrefix() {
        assertEquals(true, EpcCodec.isNavrangEpc("4E4A00014001"))
        assertEquals(true, EpcCodec.isNavrangEpc("4e4a 0001 7000\n"))
        assertEquals(true, EpcCodec.isNavrangEpc("4E4A00014001000000000000"))
        assertEquals(false, EpcCodec.isNavrangEpc("0000000000000000000036B1"))
        assertEquals(false, EpcCodec.isNavrangEpc("E28069150000502A5858C110"))
    }
}
