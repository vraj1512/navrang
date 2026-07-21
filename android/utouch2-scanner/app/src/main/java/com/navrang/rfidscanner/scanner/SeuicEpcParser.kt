package com.navrang.rfidscanner.scanner

import java.util.Locale

/** Parsed SEUIC inventory identifier. The TID selector contains EPC bytes without the PC word. */
data class SeuicParsedEpc(
    /** Empty when the OEM reports a raw EPC ID without its PC word. */
    val pcEpcHex: String,
    val epcHex: String,
    val selectorBytes: ByteArray,
) {
    override fun equals(other: Any?): Boolean =
        other is SeuicParsedEpc &&
            pcEpcHex == other.pcEpcHex &&
            epcHex == other.epcHex &&
            selectorBytes.contentEquals(other.selectorBytes)

    override fun hashCode(): Int {
        var result = pcEpcHex.hashCode()
        result = 31 * result + epcHex.hashCode()
        result = 31 * result + selectorBytes.contentHashCode()
        return result
    }
}

/** Converts the SEUIC SDK's PC+EPC value into Navrang's exact 96-bit EPC representation. */
object SeuicEpcParser {
    private const val PC_HEX_LENGTH = 4
    private const val NAVRANG_EPC_HEX_LENGTH = 24
    private const val NAVRANG_EPC_WORDS = 6

    @Throws(IllegalArgumentException::class)
    fun parsePcEpc(rawPcEpc: String): SeuicParsedEpc {
        val normalized = normalizeHex(rawPcEpc)
        require(normalized.length == PC_HEX_LENGTH + NAVRANG_EPC_HEX_LENGTH) {
            "SEUIC inventory ID must contain 4 PC hex characters followed by 24 EPC hex characters"
        }

        val pcHex = normalized.substring(0, PC_HEX_LENGTH)
        val epcHex = normalized.substring(PC_HEX_LENGTH)
        val pcWord = pcHex.toInt(16)
        val encodedEpcWords = (pcWord ushr 11) and 0x1F
        require(encodedEpcWords == NAVRANG_EPC_WORDS) {
            "SEUIC PC word declares $encodedEpcWords EPC words; Navrang requires 6 (96-bit EPC)"
        }

        return SeuicParsedEpc(
            pcEpcHex = normalized,
            epcHex = epcHex,
            // Full PC+EPC bytes are used as the readTagData selector. The R106G module reads
            // the first 2 bytes as the PC word to determine EPC bit-length when building the
            // RF SELECT command. Passing EPC-only causes the first 2 EPC bytes to be
            // misread as PC, producing a wrong epclen and a TID READ that gets no response.
            selectorBytes = hexToBytes(normalized),
        )
    }

    /**
     * Parses an ID returned by a SEUIC inventory API. The reader is configured to expose PC+EPC
     * because the vendor's readTagData contract requires that full selector. Raw EPC support is
     * retained only for inventory and target matching compatibility.
     */
    @Throws(IllegalArgumentException::class)
    fun parseInventoryId(rawInventoryId: String): SeuicParsedEpc {
        val normalized = normalizeHex(rawInventoryId)
        return when (normalized.length) {
            NAVRANG_EPC_HEX_LENGTH -> SeuicParsedEpc(
                pcEpcHex = "",
                epcHex = normalized,
                selectorBytes = hexToBytes(normalized),
            )
            PC_HEX_LENGTH + NAVRANG_EPC_HEX_LENGTH -> parsePcEpc(normalized)
            else -> throw IllegalArgumentException(
                "SEUIC inventory ID must contain either 24 raw EPC or 4 PC + 24 EPC hex characters",
            )
        }
    }

    @Throws(IllegalArgumentException::class)
    fun normalizeTid(rawTid: String, expectedByteLength: Int): String {
        require(expectedByteLength > 0) { "TID byte length must be greater than zero" }
        val normalized = normalizeHex(rawTid)
        require(normalized.length == expectedByteLength * 2) {
            "TID must contain exactly $expectedByteLength bytes"
        }
        return normalized
    }

    /** Normalizes an ERP EPC and enforces Navrang's exact 96-bit EPC contract. */
    @Throws(IllegalArgumentException::class)
    fun normalizeEpc(rawEpc: String): String {
        val normalized = normalizeHex(rawEpc)
        require(normalized.length == NAVRANG_EPC_HEX_LENGTH) {
            "EPC must contain exactly 12 bytes (24 hexadecimal characters)"
        }
        return normalized
    }

    private fun normalizeHex(raw: String): String {
        val normalized = raw.filterNot(Char::isWhitespace).uppercase(Locale.US)
        require(normalized.isNotEmpty() && normalized.all { it in '0'..'9' || it in 'A'..'F' }) {
            "RFID value must contain hexadecimal characters only"
        }
        return normalized
    }

    private fun hexToBytes(hex: String): ByteArray =
        ByteArray(hex.length / 2) { index ->
            hex.substring(index * 2, index * 2 + 2).toInt(16).toByte()
        }
}

/** Pure target matcher shared by the OEM adapter and deterministic JVM fake. */
internal class TagSignalAccumulator(targetEpc: String) {
    val normalizedTargetEpc = SeuicEpcParser.normalizeEpc(targetEpc)
    private var strongestRssi: Int? = null

    fun observe(epc: String, rssi: Int?) {
        if (rssi == null) return
        val normalized = runCatching { SeuicEpcParser.normalizeEpc(epc) }.getOrNull() ?: return
        if (normalized != normalizedTargetEpc) return
        strongestRssi = strongestRssi?.let { maxOf(it, rssi) } ?: rssi
    }

    fun result(observedAtMillis: Long): TagSignal? = strongestRssi?.let { rssi ->
        TagSignal(
            epc = normalizedTargetEpc,
            rssi = rssi,
            observedAtMillis = observedAtMillis,
        )
    }
}
