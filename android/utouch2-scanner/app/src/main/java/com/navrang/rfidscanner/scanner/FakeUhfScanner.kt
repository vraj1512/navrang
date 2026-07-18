package com.navrang.rfidscanner.scanner

import java.util.ArrayDeque

/** Deterministic read-only scanner for ViewModels and JVM tests. */
class FakeUhfScanner(reads: Iterable<RfidTagRead> = emptyList()) : UhfScanner {
    private val pendingReads = ArrayDeque<RfidTagRead>().apply { reads.forEach(::addLast) }
    private var ready = false

    fun enqueue(read: RfidTagRead) {
        pendingReads.addLast(read)
    }

    override suspend fun open(): ScannerStatus {
        ready = true
        return status()
    }

    override suspend fun stop() = Unit

    override suspend fun close() {
        ready = false
    }

    override suspend fun status(): ScannerStatus = ScannerStatus(
        ready = ready,
        region = if (ready) "FAKE" else null,
        power = if (ready) 0 else null,
        message = if (ready) "Fake scanner is ready" else "Fake scanner is closed",
    )

    override suspend fun scanSingle(timeoutMillis: Long): RfidTagRead {
        if (!ready) throw ScannerException.Unavailable("Fake scanner is not open")
        return pendingReads.pollFirst() ?: throw ScannerException.NoTag()
    }

    override suspend fun scanBatch(durationMillis: Long): List<RfidTagRead> {
        if (!ready) throw ScannerException.Unavailable("Fake scanner is not open")
        return buildList { while (pendingReads.isNotEmpty()) add(pendingReads.removeFirst()) }
    }
}
