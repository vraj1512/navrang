package com.navrang.rfidscanner.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class EpcCodecTest {
    @Test fun encodesTagAs96BitUppercaseHex() {
        assertEquals("0000000000000000000036B1", EpcCodec.forTag(14001))
    }

    @Test fun normalizesWhitespaceAndCase() {
        assertEquals("0000000000000000000036B1", EpcCodec.normalize(" 000000000000 0000000036b1\n"))
    }

    @Test fun rejectsMalformedEpc() {
        assertThrows(IllegalArgumentException::class.java) { EpcCodec.normalize("36B1") }
    }
}
