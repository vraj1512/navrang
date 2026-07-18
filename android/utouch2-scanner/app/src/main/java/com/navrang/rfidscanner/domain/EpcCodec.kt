package com.navrang.rfidscanner.domain

object EpcCodec {
    private val pattern = Regex("^[0-9A-F]{24}$")

    fun normalize(value: String): String = value.filterNot(Char::isWhitespace).uppercase().also {
        require(pattern.matches(it)) { "EPC must be exactly 24 hexadecimal characters." }
    }

    fun forTag(tagNumber: Long): String {
        require(tagNumber >= 0) { "Tag number cannot be negative." }
        return tagNumber.toString(16).uppercase().padStart(24, '0')
    }
}
