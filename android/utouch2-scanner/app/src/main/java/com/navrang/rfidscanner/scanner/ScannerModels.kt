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

sealed class ScannerException(message: String, cause: Throwable? = null) : Exception(message, cause) {
    class Unavailable(message: String) : ScannerException(message)
    class RegionNotConfirmed(message: String) : ScannerException(message)
    class NoTag(message: String = "No RFID tag was detected") : ScannerException(message)
    class MultipleTags(message: String = "More than one RFID tag was detected") : ScannerException(message)
    class InvalidTag(message: String) : ScannerException(message)
    class TidReadFailed(message: String = "The RFID TID could not be read") : ScannerException(message)
}
