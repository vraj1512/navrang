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
    /**
     * Scans continuously, accumulating unique NJ-prefixed (4E4A) tags until [requestStop] is called.
     * [idleTimeoutMs] is a no-new-tags safety timeout, not a scan window: the inventory keeps running
     * at full power while new tags keep arriving. [onProgress] fires whenever the unique count grows;
     * [onTag] fires once per new unique tag DURING the sweep so callers can match it live;
     * [onTidProgress] reports the post-stop tag-ID read phase as (done, total).
     */
    suspend fun scanContinuous(
        idleTimeoutMs: Long = 300_000L,
        onProgress: (tagCount: Int) -> Unit = {},
        onTag: (epc: String) -> Unit = {},
        onTidProgress: (done: Int, total: Int) -> Unit = { _, _ -> },
    ): List<RfidTagRead> = throw ScannerException.Unavailable("Continuous scan is not supported on this scanner")

    suspend fun locate(targetEpc: String, durationMillis: Long = 350): TagSignal?

    /** Continuous target search, like the SEUIC UHF app's Inventory loop, until [requestStop]. */
    suspend fun locateContinuous(
        targetEpc: String,
        onSignal: (TagSignal?) -> Unit,
    ): TagSignal? = throw ScannerException.Unavailable("Continuous locate is not supported on this scanner")

    /**
     * Request the scanner to stop any ongoing operation. Sets a volatile flag that the scan loop
     * checks every poll cycle (~25ms). Non-blocking, safe to call from any thread including UI.
     * Does NOT enter the scanner's serialized executor queue; returns immediately.
     */
    fun requestStop() = Unit
}
