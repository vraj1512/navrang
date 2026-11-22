package com.navrang.rfidscanner.scanner

data class RfidTagRead(
    val epc: String,
    val tid: String,
    val rssi: Int? = null,
)

data class ScannerStatus(
    val ready: Boolean,
    val region: String? = null,
    val power: Int? = null,
    val message: String,
)

/** One short, EPC-targeted inventory observation used by the Find My Tag UI. */
data class TagSignal(
    val epc: String,
    val rssi: Int,
    val observedAtMillis: Long,
)

/** Result of an explicit isolated-tag TID diagnostic. Null [ScannerDiagnostics.tidTest] means untested. */
data class TidDiagnosticResult(
    val success: Boolean,
    val epc: String? = null,
    val tid: String? = null,
    val byteLength: Int? = null,
    val message: String,
)

/** Read-only hardware snapshot. Diagnostics never change region or RF power. */
data class ScannerDiagnostics(
    val available: Boolean,
    val ready: Boolean,
    val sharedLibraryPresent: Boolean,
    val firmwareVersion: String? = null,
    val region: String? = null,
    val powerDbm: Int? = null,
    val temperatureC: Double? = null,
    val tidReadSupported: Boolean,
    val tidTest: TidDiagnosticResult? = null,
    val message: String,
)

sealed class ScannerException(message: String, cause: Throwable? = null) : Exception(message, cause) {
    class Unavailable(message: String) : ScannerException(message)
    class RegionNotConfirmed(message: String) : ScannerException(message)
    class NoTag(message: String = "No RFID tag was detected") : ScannerException(message)
    class MultipleTags(message: String = "More than one RFID tag was detected") : ScannerException(message)
    class InvalidTag(message: String) : ScannerException(message)
    class TidReadFailed(message: String = "The RFID TID could not be read") : ScannerException(message)
}

internal fun <T> requireSingleInventoryResult(tags: List<T>): T = when (tags.size) {
    0 -> throw ScannerException.NoTag()
    1 -> tags.single()
    else -> throw ScannerException.MultipleTags()
}
