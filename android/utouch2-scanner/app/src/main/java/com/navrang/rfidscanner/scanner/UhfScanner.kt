package com.navrang.rfidscanner.scanner

interface UhfScanner {
    fun arm(): Long = 0L
    fun disarm(ownerToken: Long) = Unit
    suspend fun open(): ScannerStatus
    suspend fun stop(ownerToken: Long? = null) = Unit
    suspend fun close(ownerToken: Long? = null)
    suspend fun status(): ScannerStatus
    suspend fun diagnostics(testTid: Boolean = false): ScannerDiagnostics
    suspend fun scanSingle(timeoutMillis: Long = 500): RfidTagRead
    suspend fun scanBatch(durationMillis: Long = 3_000): List<RfidTagRead>
    suspend fun locate(targetEpc: String, durationMillis: Long = 350): TagSignal?
}
