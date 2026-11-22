package com.navrang.rfidscanner.scanner

import java.util.ArrayDeque

/** Deterministic read-only scanner for ViewModels and JVM tests. */
class FakeUhfScanner(
    reads: Iterable<RfidTagRead> = emptyList(),
    private val nowMillis: () -> Long = System::currentTimeMillis,
) : UhfScanner {
    private val pendingReads = ArrayDeque<RfidTagRead>().apply { reads.forEach(::addLast) }
    private val pendingLocationWindows = ArrayDeque<List<RfidTagRead>>()
    private var ready = false
    private var armed = true
    private var ownerToken = 0L

    fun enqueue(read: RfidTagRead) {
        pendingReads.addLast(read)
    }

    /** Enqueues one complete simulated location pulse. */
    fun enqueueLocationWindow(reads: Iterable<RfidTagRead>) {
        pendingLocationWindows.addLast(reads.toList())
    }

    override suspend fun open(): ScannerStatus {
        if (!armed) throw ScannerException.Unavailable("Fake scanner session is not active")
        ready = true
        return status()
    }

    override fun arm(): Long {
        ownerToken += 1
        armed = true
        return ownerToken
    }

    override fun disarm(ownerToken: Long) {
        if (ownerToken == this.ownerToken) armed = false
    }

    override fun requestStop() {
        armed = false
    }

    override suspend fun stop(ownerToken: Long?) {
        if (ownerToken == null || ownerToken == this.ownerToken) armed = false
    }

    override suspend fun close(ownerToken: Long?) {
        if (ownerToken != null && ownerToken != this.ownerToken) return
        armed = false
        ready = false
    }

    override suspend fun status(): ScannerStatus = ScannerStatus(
        ready = ready,
        region = if (ready) "FAKE" else null,
        power = if (ready) 0 else null,
        message = if (ready) "Fake scanner is ready" else "Fake scanner is closed",
    )

    override suspend fun diagnostics(testTid: Boolean): ScannerDiagnostics {
        val reads = pendingReads.toList()
        val tidTest = if (!testTid) {
            null
        } else if (!ready || !armed) {
            TidDiagnosticResult(success = false, message = "Fake scanner is not open")
        } else if (reads.size != 1) {
            TidDiagnosticResult(
                success = false,
                message = if (reads.isEmpty()) "No RFID tag was detected" else "More than one RFID tag was detected",
            )
        } else {
            val read = reads.single()
            TidDiagnosticResult(
                success = read.tid.isNotBlank(),
                epc = read.epc,
                tid = read.tid.takeIf(String::isNotBlank),
                byteLength = read.tid.length.takeIf { read.tid.isNotBlank() }?.div(2),
                message = if (read.tid.isNotBlank()) "Fake TID read succeeded" else "The RFID TID could not be read",
            )
        }
        return ScannerDiagnostics(
            available = true,
            ready = ready,
            sharedLibraryPresent = false,
            firmwareVersion = "FAKE",
            region = if (ready) "FAKE" else null,
            powerDbm = if (ready) 0 else null,
            tidReadSupported = true,
            tidTest = tidTest,
            message = if (ready) "Fake scanner is ready" else "Fake scanner is closed",
        )
    }

    override suspend fun scanSingle(timeoutMillis: Long): RfidTagRead {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        return pendingReads.pollFirst() ?: throw ScannerException.NoTag()
    }

    override suspend fun scanBatch(durationMillis: Long): List<RfidTagRead> {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        return buildList { while (pendingReads.isNotEmpty()) add(pendingReads.removeFirst()) }
    }

    override suspend fun scanContinuous(
        idleTimeoutMs: Long,
        onProgress: (tagCount: Int) -> Unit,
        onTag: (epc: String) -> Unit,
        onTidProgress: (done: Int, total: Int) -> Unit,
    ): List<RfidTagRead> {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        val reads = buildList { while (pendingReads.isNotEmpty()) add(pendingReads.removeFirst()) }
        if (reads.isEmpty()) throw ScannerException.NoTag()
        reads.map { it.epc }.distinct().forEach(onTag)
        onProgress(reads.size)
        onTidProgress(reads.size, reads.size)
        return reads
    }

    override suspend fun locate(targetEpc: String, durationMillis: Long): TagSignal? {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        val accumulator = try {
            TagSignalAccumulator(targetEpc)
        } catch (error: IllegalArgumentException) {
            throw ScannerException.InvalidTag(error.message ?: "Invalid target EPC")
        }
        val window = pendingLocationWindows.pollFirst() ?: pendingReads.toList()
        window.forEach { accumulator.observe(it.epc, it.rssi) }
        return accumulator.result(nowMillis())
    }

    override suspend fun locateContinuous(
        targetEpc: String,
        onSignal: (TagSignal?) -> Unit,
    ): TagSignal? {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        val accumulator = try {
            TagSignalAccumulator(targetEpc)
        } catch (error: IllegalArgumentException) {
            throw ScannerException.InvalidTag(error.message ?: "Invalid target EPC")
        }
        val window = pendingLocationWindows.pollFirst() ?: pendingReads.toList()
        window.forEach { accumulator.observe(it.epc, it.rssi) }
        val result = accumulator.result(nowMillis())
        onSignal(result)
        return result
    }
}
