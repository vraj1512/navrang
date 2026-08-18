package com.navrang.rfidscanner.scanner

import com.navrang.rfidscanner.domain.EpcCodec
import java.util.Locale

/** Parsed SEUIC inventory identifier. The TID selector preserves the OEM's exact PC+EPC bytes. */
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

/** Separates the SEUIC SDK's PC+EPC selector without imposing the ERP's 96-bit EPC contract. */
object SeuicEpcParser {
    private const val PC_HEX_LENGTH = 4

    @Throws(IllegalArgumentException::class)
    fun parsePcEpc(rawPcEpc: String): SeuicParsedEpc {
        val normalized = normalizeHex(rawPcEpc)
        require(normalized.length >= PC_HEX_LENGTH && normalized.length % 2 == 0) {
            "SEUIC PC+EPC inventory ID must contain a two-byte PC word and complete bytes"
        }
        val pcHex = normalized.substring(0, PC_HEX_LENGTH)
        val pcWord = pcHex.toInt(16)
        val encodedEpcWords = (pcWord ushr 11) and 0x1F
        val expectedHexLength = PC_HEX_LENGTH + encodedEpcWords * 4
        require(normalized.length == expectedHexLength) {
            "SEUIC PC word declares $encodedEpcWords EPC words, but the inventory ID contains " +
                "${(normalized.length - PC_HEX_LENGTH) / 4} words"
        }
        val epcHex = normalized.substring(PC_HEX_LENGTH)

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
     * because the vendor's readTagData contract requires that full selector. The EPC length comes
     * from the PC word: printed Navrang labels use 96-bit EPCs, while Alien Higgs 10 factory EPC
     * length can vary with supplier programming. Raw EPC support is retained only for firmware
     * compatibility when the PC word is unexpectedly hidden.
     */
    @Throws(IllegalArgumentException::class)
    fun parseInventoryId(rawInventoryId: String): SeuicParsedEpc {
        val normalized = normalizeHex(rawInventoryId)
        val declaresItsOwnLength = normalized.length >= PC_HEX_LENGTH && run {
            val encodedEpcWords = (normalized.substring(0, PC_HEX_LENGTH).toInt(16) ushr 11) and 0x1F
            normalized.length == PC_HEX_LENGTH + encodedEpcWords * 4
        }
        if (declaresItsOwnLength) return parsePcEpc(normalized)

        require(normalized.length % 2 == 0) {
            "SEUIC raw EPC inventory ID must contain complete bytes"
        }
        return SeuicParsedEpc(
            pcEpcHex = "",
            epcHex = normalized,
            selectorBytes = hexToBytes(normalized),
        )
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

    /** Normalizes an ERP EPC to its canonical form, tolerant of reader zero-padding. */
    @Throws(IllegalArgumentException::class)
    fun normalizeEpc(rawEpc: String): String = EpcCodec.normalize(rawEpc)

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

/** Keeps callback observations usable for the UI without treating an old read as current forever. */
internal class FreshTagSignalTracker(
    targetEpc: String,
    private val freshnessMillis: Long,
) {
    private val normalizedTargetEpc = SeuicEpcParser.normalizeEpc(targetEpc)
    private var latestSignal: TagSignal? = null

    init {
        require(freshnessMillis >= 0) { "Signal freshness must not be negative" }
    }

    fun observe(epc: String, rssi: Int?, observedAtMillis: Long): TagSignal? {
        if (rssi == null) return null
        val normalized = runCatching { SeuicEpcParser.normalizeEpc(epc) }.getOrNull() ?: return null
        if (normalized != normalizedTargetEpc) return null

        val existing = latestSignal
        latestSignal = TagSignal(
            epc = normalizedTargetEpc,
            rssi = if (existing?.observedAtMillis == observedAtMillis) {
                maxOf(existing.rssi, rssi)
            } else {
                rssi
            },
            observedAtMillis = observedAtMillis,
        )
        return latestSignal
    }

    fun current(nowMillis: Long): TagSignal? = latestSignal?.takeIf { signal ->
        (nowMillis - signal.observedAtMillis).coerceAtLeast(0) <= freshnessMillis
    }

    fun latest(): TagSignal? = latestSignal
}
