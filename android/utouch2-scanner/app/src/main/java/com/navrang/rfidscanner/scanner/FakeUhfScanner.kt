package com.navrang.rfidscanner.scanner

import java.util.ArrayDeque

/** Deterministic read-only scanner for ViewModels and JVM tests. */
class FakeUhfScanner(reads: Iterable<RfidTagRead> = emptyList()) : UhfScanner {
    private val pendingReads = ArrayDeque<RfidTagRead>().apply { reads.forEach(::addLast) }
    private var ready = false
    private var armed = true
    private var ownerToken = 0L

    fun enqueue(read: RfidTagRead) {
        pendingReads.addLast(read)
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

    override suspend fun scanSingle(timeoutMillis: Long): RfidTagRead {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        return pendingReads.pollFirst() ?: throw ScannerException.NoTag()
    }

    override suspend fun scanBatch(durationMillis: Long): List<RfidTagRead> {
        if (!ready || !armed) throw ScannerException.Unavailable("Fake scanner is not open")
        return buildList { while (pendingReads.isNotEmpty()) add(pendingReads.removeFirst()) }
    }
}
