package com.navrang.rfidscanner.scanner

interface UhfScanner {
    suspend fun open(): ScannerStatus
    suspend fun stop() = Unit
    suspend fun close()
    suspend fun status(): ScannerStatus
    suspend fun scanSingle(timeoutMillis: Long = 500): RfidTagRead
    suspend fun scanBatch(durationMillis: Long = 3_000): List<RfidTagRead>
}
