package com.navrang.rfidscanner.domain

import java.util.Locale

object EpcCodec {
    private const val NJ_PREFIX = "4E4A"
    private const val NEW_STOCK_TAG_START = 14_000L
    private const val MAX_RFID_TAG_NUMBER = 99_999_999L
    private val hexPattern = Regex("^[0-9A-F]+$")

    /** Returns true if the normalized EPC starts with the NJ prefix (4E4A = "NJ"). */
    fun isNavrangEpc(epc: String): Boolean {
        val normalized = epc.filterNot(Char::isWhitespace).uppercase()
        return normalized.startsWith(NJ_PREFIX)
    }

    fun forTag(tagNumber: Long): String {
        require(tagNumber >= 0) { "Tag number cannot be negative." }
        require(tagNumber <= MAX_RFID_TAG_NUMBER) { "Tag number is outside the RFID range." }
        return if (tagNumber >= NEW_STOCK_TAG_START) {
            NJ_PREFIX + "%08d".format(Locale.US, tagNumber)
        } else {
            "%012X".format(Locale.US, tagNumber)
        }
    }

    fun tagForEpc(value: String): Long {
        val normalized = normalize(value)
        return if (normalized.startsWith(NJ_PREFIX)) {
            normalized.substring(4).toLong()
        } else {
            normalized.toLong(16)
        }
    }

    fun normalize(value: String): String {
        var normalized = value.filterNot(Char::isWhitespace).uppercase(Locale.US)
        require((normalized.length == 12 || normalized.length == 24) && hexPattern.matches(normalized)) {
            "EPC must contain 12 or 24 hexadecimal characters."
        }
        if (normalized.length == 24) {
            val head = normalized.take(12)
            val tail = normalized.substring(12)
            if (tail == ZERO_WORD && normalized.take(4) == NJ_PREFIX) {
                normalized = head
            } else if (head == ZERO_WORD && normalized.substring(12, 16) == NJ_PREFIX) {
                normalized = tail
            }
        }
        if (normalized.startsWith(NJ_PREFIX)) {
            require(normalized.length == 12 && normalized.substring(4).all { it in '0'..'9' }) {
                "NJ EPC must contain an eight-digit decimal tag number."
            }
        }
        return normalized
    }

    private const val ZERO_WORD = "000000000000"
}
