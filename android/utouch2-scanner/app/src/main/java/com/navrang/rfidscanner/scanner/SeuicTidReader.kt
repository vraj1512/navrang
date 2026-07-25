package com.navrang.rfidscanner.scanner

internal data class SeuicTidReadOutcome(
    val tidBytes: ByteArray,
    val passwordBufferBytes: Int,
)

/** Read-only compatibility for the documented password and the vendor demo's buffer shape. */
internal object SeuicTidReader {
    const val DOCUMENTED_PASSWORD_BYTES = 4
    const val VENDOR_DEMO_PASSWORD_BUFFER_BYTES = 16

    fun parseEmbedded(rawTid: String?, expectedByteLength: Int): String? {
        if (rawTid.isNullOrBlank() || expectedByteLength <= 0) return null
        val normalized = rawTid.filterNot(Char::isWhitespace).uppercase()
        if (normalized.length != expectedByteLength * 2) return null
        if (!normalized.all { it in '0'..'9' || it in 'A'..'F' }) return null
        if (normalized.all { it == '0' }) return null
        return normalized
    }

    fun read(
        expectedByteLength: Int,
        attempt: (zeroPassword: ByteArray, output: ByteArray) -> Boolean,
    ): SeuicTidReadOutcome {
        require(expectedByteLength > 0) { "TID byte length must be positive" }
        val failures = mutableListOf<String>()
        for (passwordBytes in listOf(DOCUMENTED_PASSWORD_BYTES, VENDOR_DEMO_PASSWORD_BUFFER_BYTES)) {
            val output = ByteArray(expectedByteLength)
            val succeeded = try {
                attempt(ByteArray(passwordBytes), output)
            } catch (error: Throwable) {
                failures += "$passwordBytes-byte zero password threw ${safeMessage(error)}"
                false
            }
            if (!succeeded) {
                if (failures.none { it.startsWith("$passwordBytes-byte") }) {
                    failures += "$passwordBytes-byte zero password returned false"
                }
                continue
            }
            if (output.all { it == 0.toByte() }) {
                failures += "$passwordBytes-byte zero password returned all-zero TID data"
                continue
            }
            return SeuicTidReadOutcome(output.copyOf(), passwordBytes)
        }
        throw ScannerException.TidReadFailed(
            "TID read failed: ${failures.joinToString(separator = "; ")}",
        )
    }

    private fun safeMessage(error: Throwable): String {
        val detail = error.message?.replace(Regex("[\\r\\n]"), " ")?.takeIf(String::isNotBlank)
        return if (detail == null) error.javaClass.simpleName else "${error.javaClass.simpleName}: $detail"
    }
}

/** Merges repeated inventory snapshots without hiding two chips that share one EPC. */
internal class SeuicInventoryAccumulator<T> {
    private val observations = linkedMapOf<String, LinkedHashMap<String, T>>()

    fun add(epc: String, embeddedTid: String?, value: T) {
        if (epc.isBlank()) return
        val tid = embeddedTid.orEmpty()
        val byTid = observations.getOrPut(epc) { linkedMapOf() }
        if (tid.isBlank()) {
            if (byTid.isEmpty()) byTid[""] = value
            return
        }
        byTid.remove("")
        byTid.putIfAbsent(tid, value)
    }

    fun count(): Int = observations.values.sumOf { it.size }

    fun values(): List<T> = observations.values.flatMap { it.values }
}
