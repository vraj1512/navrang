package com.navrang.rfidscanner.scanner

import android.content.Context
import java.lang.reflect.InvocationTargetException
import java.util.concurrent.atomic.AtomicLong

/** Keeps the OEM-only scanner classes out of the normal-phone startup path. */
object ScannerFactory {
    private const val SEUIC_SCANNER_CLASS =
        "com.navrang.rfidscanner.scanner.SeuicUhfScanner"
    private const val UNAVAILABLE_MESSAGE =
        "RFID scanning requires a SEUIC UTouch2 device"

    fun create(context: Context): UhfScanner = try {
        val scannerClass = Class.forName(SEUIC_SCANNER_CLASS)
        scannerClass.getConstructor(Context::class.java)
            .newInstance(context.applicationContext) as UhfScanner
    } catch (error: Throwable) {
        if (!isMissingOemRuntime(error)) throw error
        UnavailableUhfScanner(UNAVAILABLE_MESSAGE)
    }

    private fun isMissingOemRuntime(error: Throwable): Boolean {
        val cause = if (error is InvocationTargetException) error.cause else error
        return cause is LinkageError || cause is ClassNotFoundException
    }
}

class UnavailableUhfScanner(
    private val message: String,
) : UhfScanner {
    private val generation = AtomicLong(0)

    override fun arm(): Long = generation.incrementAndGet()

    override suspend fun open(): ScannerStatus = throwUnavailable()

    override suspend fun close(ownerToken: Long?) = Unit

    override suspend fun status(): ScannerStatus = ScannerStatus(
        ready = false,
        message = message,
    )

    override suspend fun diagnostics(testTid: Boolean): ScannerDiagnostics = ScannerDiagnostics(
        available = false,
        ready = false,
        sharedLibraryPresent = false,
        tidReadSupported = false,
        tidTest = if (testTid) TidDiagnosticResult(success = false, message = message) else null,
        message = message,
    )

    override suspend fun scanSingle(timeoutMillis: Long): RfidTagRead = throwUnavailable()

    override suspend fun scanBatch(durationMillis: Long): List<RfidTagRead> = throwUnavailable()

    override suspend fun locate(targetEpc: String, durationMillis: Long): TagSignal? = throwUnavailable()

    override suspend fun locateContinuous(targetEpc: String, onSignal: (TagSignal?) -> Unit): TagSignal? = throwUnavailable()

    private fun <T> throwUnavailable(): T = throw ScannerException.Unavailable(message)
}
