package com.navrang.rfidscanner.scanner

import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import android.view.KeyEvent
import com.seuic.uhf.EPC
import com.seuic.uhf.UHFService
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext

/** Read-only adapter for the AUTOID9U+ UTouch OEM system UHF service. */
class SeuicUhfScanner private constructor(
    private val applicationContext: Context,
    config: SeuicConfig,
    executor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "seuic-uhf-io").apply { isDaemon = true }
    },
) : UhfScanner {
    constructor(context: Context) : this(
        applicationContext = context.applicationContext,
        config = loadConfig(context.applicationContext),
    )

    private val dispatcher = executor.asCoroutineDispatcher()
    private val regionPolicy = RegionPolicy(config.approvedRegion)
    private val configuredPowerDbm = config.powerDbm
    private val configuredTidLengthBytes = config.tidLengthBytes
    private val configuredInventoryTimeoutMs = config.inventoryTimeoutMs
    private val batchTallyEnabled = config.batchTallyEnabled

    @Volatile
    private var state = State.CLOSED
    @Volatile
    private var stopRequested = false
    @Volatile
    private var sessionArmed = false
    private val sessionGeneration = AtomicLong(0)
    private val currentOwner = AtomicLong(0)
    private var device: UHFService? = null
    private var verifiedRegion: String? = null
    private var verifiedPower: Int? = null
    private var previousPower: Int? = null

    init {
        require(config.powerDbm in MIN_POWER_DBM..MAX_POWER_DBM) {
            "SEUIC verification power must be between $MIN_POWER_DBM and $MAX_POWER_DBM dBm"
        }
        require(config.tidLengthBytes in 1..MAX_TID_LENGTH_BYTES) {
            "SEUIC TID byte length must be between 1 and $MAX_TID_LENGTH_BYTES"
        }
        require(config.inventoryTimeoutMs in 1..MAX_INVENTORY_TIMEOUT_MS) {
            "SEUIC inventory timeout must be between 1 and $MAX_INVENTORY_TIMEOUT_MS ms"
        }
    }

    override fun arm(): Long {
        val ownerToken = sessionGeneration.incrementAndGet()
        currentOwner.set(ownerToken)
        stopRequested = false
        sessionArmed = true
        return ownerToken
    }

    override fun disarm(ownerToken: Long) {
        if (currentOwner.compareAndSet(ownerToken, 0)) {
            sessionArmed = false
            stopRequested = true
            sessionGeneration.incrementAndGet()
        }
    }

    override suspend fun open(): ScannerStatus {
        val requestedGeneration = sessionGeneration.get()
        return serialized {
        requireActiveSession(requestedGeneration)
        if (state != State.CLOSED) return@serialized currentStatus()

        val radio = try {
            UHFService.getInstance(applicationContext)
        } catch (error: Throwable) {
            throw ScannerException.Unavailable("SEUIC UHF system service is unavailable: ${safeMessage(error)}")
        }

        try {
            if (!radio.open()) throw ScannerException.Unavailable("SEUIC UHF radio did not open")
            device = radio

            val reportedRegion = radio.getRegion()
            val regionCheck = regionPolicy.check(reportedRegion)
            if (!regionCheck.isAllowed) throw ScannerException.RegionNotConfirmed(regionCheck.reason)

            previousPower = awaitValidPower(radio)
                ?: throw ScannerException.Unavailable("SEUIC reader did not report a valid pre-session power")
            if (!radio.setPower(configuredPowerDbm) || radio.getPower() != configuredPowerDbm) {
                throw ScannerException.Unavailable("SEUIC verification power could not be set and verified")
            }
            if (!radio.setParameters(UHFService.PARAMETER_HIDE_PC, 0)) {
                throw ScannerException.Unavailable("SEUIC reader could not expose the EPC protocol-control word")
            }
            if (!radio.setParameters(UHFService.PARAMETER_CLEAR_EPCLIST_WHEN_START_INVENTORY, 1)) {
                throw ScannerException.Unavailable("SEUIC reader could not enable fresh inventory lists")
            }

            verifiedRegion = reportedRegion.trim()
            verifiedPower = configuredPowerDbm
            state = State.OPEN
            Log.i(
                TAG,
                "Opened SEUIC UHF firmware=${safeDiagnostic(radio.getFirmwareVersion())} " +
                    "region=${safeDiagnostic(verifiedRegion)} powerDbm=$verifiedPower",
            )
            currentStatus()
        } catch (error: Throwable) {
            restorePreviousPower(radio)
            closeRadioQuietly(radio)
            device = null
            verifiedRegion = null
            verifiedPower = null
            previousPower = null
            state = State.CLOSED
            throw error
        }
        }
    }

    override suspend fun status(): ScannerStatus = serialized { currentStatus() }

    override suspend fun diagnostics(testTid: Boolean): ScannerDiagnostics {
        val requestedGeneration = sessionGeneration.get()
        return serialized {
            val radio = device
            val ready = radio != null && state == State.OPEN
            val closedProbe = if (radio == null) probeClosedHardware() else null
            val firmware = radio?.let {
                runCatching { it.getFirmwareVersion()?.trim()?.takeIf(String::isNotEmpty) }.getOrNull()
            } ?: closedProbe?.firmwareVersion
            val reportedRegion = radio?.let {
                runCatching { it.getRegion()?.trim()?.takeIf(String::isNotEmpty) }.getOrNull()
            } ?: verifiedRegion ?: closedProbe?.region
            val reportedPower = radio?.let {
                runCatching { it.getPower().takeIf { power -> power in MIN_POWER_DBM..MAX_POWER_DBM } }
                    .getOrNull()
            } ?: verifiedPower ?: closedProbe?.powerDbm
            val tidTest = when {
                !testTid -> null
                !ready -> TidDiagnosticResult(
                    success = false,
                    message = "Open the SEUIC scanner before running the isolated-tag TID test",
                )
                else -> runTidDiagnostic(checkNotNull(radio), requestedGeneration)
            }
            ScannerDiagnostics(
                available = true,
                ready = ready,
                sharedLibraryPresent = hasSeuicSharedLibrary(),
                firmwareVersion = firmware,
                region = reportedRegion,
                powerDbm = reportedPower,
                tidReadSupported = true,
                tidTest = tidTest,
                message = when {
                    !ready && closedProbe?.error != null -> closedProbe.error
                    !ready -> "SEUIC hardware detected; scanner session is closed"
                    testTid && tidTest?.success == true -> "SEUIC UHF scanner and isolated-tag TID read are ready"
                    testTid -> tidTest?.message ?: "SEUIC UHF scanner is ready"
                    else -> "SEUIC UHF scanner is ready"
                },
            )
        }
    }

    override suspend fun scanSingle(timeoutMillis: Long): RfidTagRead {
        val requestedGeneration = sessionGeneration.get()
        return serialized {
        requireActiveSession(requestedGeneration)
        stopRequested = false
        val radio = requireOpenDevice()
        val window = timeoutMillis
            .coerceAtMost(configuredInventoryTimeoutMs.toLong())
            .coerceIn(MIN_SINGLE_WINDOW_MS, MAX_SINGLE_WINDOW_MS)
        val tags = inventoryWindow(radio, window, requestedGeneration)
        if (tags.isEmpty()) throw ScannerException.NoTag()
        if (tags.size > 1) throw ScannerException.MultipleTags()
        val read = readTag(radio, tags.single())
        requireActiveSession(requestedGeneration)
        read
        }
    }

    override suspend fun scanBatch(durationMillis: Long): List<RfidTagRead> {
        val requestedGeneration = sessionGeneration.get()
        return serialized {
        requireActiveSession(requestedGeneration)
        if (!batchTallyEnabled) {
            throw ScannerException.Unavailable(
                "Batch tally is disabled until the five-tag physical acceptance test passes",
            )
        }
        stopRequested = false
        val radio = requireOpenDevice()
        val tags = inventoryWindow(
            radio,
            durationMillis.coerceIn(MIN_BATCH_WINDOW_MS, MAX_BATCH_WINDOW_MS),
            requestedGeneration,
        )
        if (tags.isEmpty()) throw ScannerException.NoTag()
        if (tags.size > MAX_BATCH_TAGS) {
            throw ScannerException.Unavailable("More than $MAX_BATCH_TAGS tags were detected; scan a smaller area")
        }
        buildList {
            for (tag in tags) {
                requireActiveSession(requestedGeneration)
                val read = readTag(radio, tag)
                requireActiveSession(requestedGeneration)
                add(read)
            }
            requireActiveSession(requestedGeneration)
        }
        }
    }

    override suspend fun locate(targetEpc: String, durationMillis: Long): TagSignal? {
        val requestedGeneration = sessionGeneration.get()
        val accumulator = try {
            TagSignalAccumulator(targetEpc)
        } catch (error: IllegalArgumentException) {
            throw ScannerException.InvalidTag(error.message ?: "Invalid target EPC")
        }
        return serialized {
            requireActiveSession(requestedGeneration)
            stopRequested = false
            val radio = requireOpenDevice()
            inventoryTargetWindow(
                radio = radio,
                durationMillis = durationMillis.coerceIn(MIN_LOCATE_WINDOW_MS, MAX_LOCATE_WINDOW_MS),
                expectedGeneration = requestedGeneration,
                accumulator = accumulator,
            )
        }
    }

    override suspend fun stop(ownerToken: Long?) {
        if (ownerToken != null && currentOwner.get() !in setOf(0L, ownerToken)) return
        if (ownerToken == null) {
            currentOwner.get().takeIf { it != 0L }?.let(::disarm)
        }
        serialized {
            if (ownerToken != null && currentOwner.get() != 0L) return@serialized
            val radio = device ?: return@serialized
            if (state == State.SCANNING && !radio.inventoryStop()) {
                throw ScannerException.Unavailable("SEUIC inventory did not stop")
            }
            state = State.OPEN
        }
    }

    override suspend fun close(ownerToken: Long?) {
        if (ownerToken != null && currentOwner.get() !in setOf(0L, ownerToken)) return
        if (ownerToken == null) {
            currentOwner.get().takeIf { it != 0L }?.let(::disarm)
        }
        serialized {
            if (ownerToken != null && currentOwner.get() != 0L) return@serialized
            val radio = device
            try {
                if (radio != null && state == State.SCANNING) runCatching { radio.inventoryStop() }
            } finally {
                if (radio != null) {
                    restorePreviousPower(radio)
                    closeRadioQuietly(radio)
                }
                device = null
                verifiedRegion = null
                verifiedPower = null
                previousPower = null
                state = State.CLOSED
            }
        }
    }

    private fun inventoryWindow(
        radio: UHFService,
        durationMillis: Long,
        expectedGeneration: Long,
    ): List<EPC> {
        state = State.SCANNING
        var stopped = false
        val unique = linkedMapOf<String, EPC>()
        try {
            if (!radio.inventoryStart()) {
                throw ScannerException.Unavailable("SEUIC inventory did not start")
            }
            val deadlineNanos = System.nanoTime() + durationMillis * 1_000_000L
            while (
                !stopRequested &&
                sessionArmed &&
                sessionGeneration.get() == expectedGeneration
            ) {
                for (tag in radio.getTagIDs().orEmpty()) {
                    val key = tag.getId()?.filterNot(Char::isWhitespace)?.uppercase().orEmpty()
                    if (key.isNotEmpty()) unique.putIfAbsent(key, tag)
                }
                val remainingMillis = (deadlineNanos - System.nanoTime()) / 1_000_000L
                if (remainingMillis <= 0) break
                Thread.sleep(minOf(INVENTORY_POLL_INTERVAL_MS, remainingMillis))
            }
            if (!radio.inventoryStop()) {
                throw ScannerException.Unavailable("SEUIC inventory did not stop")
            }
            stopped = true
            if (
                stopRequested ||
                !sessionArmed ||
                sessionGeneration.get() != expectedGeneration
            ) {
                throw ScannerException.Unavailable("SEUIC inventory was canceled")
            }
            return unique.values.toList()
        } finally {
            if (!stopped) runCatching { radio.inventoryStop() }
            if (state != State.CLOSED) state = State.OPEN
        }
    }

    private fun inventoryTargetWindow(
        radio: UHFService,
        durationMillis: Long,
        expectedGeneration: Long,
        accumulator: TagSignalAccumulator,
    ): TagSignal? {
        state = State.SCANNING
        var stopped = false
        try {
            if (!radio.inventoryStart()) {
                throw ScannerException.Unavailable("SEUIC target inventory did not start")
            }
            val deadlineNanos = System.nanoTime() + durationMillis * 1_000_000L
            while (
                !stopRequested &&
                sessionArmed &&
                sessionGeneration.get() == expectedGeneration
            ) {
                for (tag in radio.getTagIDs().orEmpty()) {
                    val parsed = runCatching { SeuicEpcParser.parsePcEpc(tag.getId()) }.getOrNull()
                        ?: continue
                    accumulator.observe(parsed.epcHex, tag.rssi)
                }
                val remainingMillis = (deadlineNanos - System.nanoTime()) / 1_000_000L
                if (remainingMillis <= 0) break
                Thread.sleep(minOf(INVENTORY_POLL_INTERVAL_MS, remainingMillis))
            }
            if (!radio.inventoryStop()) {
                throw ScannerException.Unavailable("SEUIC target inventory did not stop")
            }
            stopped = true
            if (
                stopRequested ||
                !sessionArmed ||
                sessionGeneration.get() != expectedGeneration
            ) {
                throw ScannerException.Unavailable("SEUIC target inventory was canceled")
            }
            return accumulator.result(System.currentTimeMillis())
        } finally {
            if (!stopped) runCatching { radio.inventoryStop() }
            if (state != State.CLOSED) state = State.OPEN
        }
    }

    private fun runTidDiagnostic(
        radio: UHFService,
        expectedGeneration: Long,
    ): TidDiagnosticResult = try {
        requireActiveSession(expectedGeneration)
        stopRequested = false
        val tags = inventoryWindow(
            radio = radio,
            durationMillis = configuredInventoryTimeoutMs.toLong()
                .coerceIn(MIN_SINGLE_WINDOW_MS, MAX_SINGLE_WINDOW_MS),
            expectedGeneration = expectedGeneration,
        )
        when {
            tags.isEmpty() -> TidDiagnosticResult(
                success = false,
                message = "No RFID tag was detected; isolate one tag and retry",
            )
            tags.size > 1 -> TidDiagnosticResult(
                success = false,
                message = "More than one RFID tag was detected; isolate one tag and retry",
            )
            else -> {
                val read = readTag(radio, tags.single())
                TidDiagnosticResult(
                    success = true,
                    epc = read.epc,
                    tid = read.tid,
                    byteLength = read.tid.length / 2,
                    message = "Isolated-tag TID read succeeded",
                )
            }
        }
    } catch (error: Throwable) {
        TidDiagnosticResult(
            success = false,
            message = safeMessage(error),
        )
    }

    /**
     * Reads identity/configuration from a closed radio without inventory, changing power, or
     * changing region. This lets first-run diagnostics reveal the device region before deployment
     * configuration is approved.
     */
    private fun probeClosedHardware(): ClosedHardwareProbe {
        val radio = try {
            UHFService.getInstance(applicationContext)
        } catch (error: Throwable) {
            return ClosedHardwareProbe(error = "SEUIC UHF system service is unavailable: ${safeMessage(error)}")
        }
        return try {
            if (!radio.open()) {
                ClosedHardwareProbe(error = "SEUIC UHF radio did not open for diagnostics")
            } else {
                val firmware = runCatching {
                    radio.getFirmwareVersion()?.trim()?.takeIf(String::isNotEmpty)
                }.getOrNull()
                var rawRegion: String? = null
                var rawPowerDbm: Int? = null
                val deadlineNanos = System.nanoTime() + DIAGNOSTIC_SETTLE_TIMEOUT_MS * 1_000_000L
                do {
                    // Some SEUIC firmware reports open() before region/power are populated.
                    rawRegion = runCatching {
                        radio.getRegion()?.trim()?.takeIf(String::isNotEmpty)
                    }.getOrNull()
                    rawPowerDbm = runCatching {
                        radio.getPower().takeIf { it in MIN_POWER_DBM..MAX_POWER_DBM }
                    }.getOrNull()
                    if (rawRegion != null && rawPowerDbm != null) break
                    val remainingMillis = (deadlineNanos - System.nanoTime()) / 1_000_000L
                    if (remainingMillis <= 0) break
                    Thread.sleep(minOf(DIAGNOSTIC_POLL_INTERVAL_MS, remainingMillis))
                } while (true)
                ClosedHardwareProbe(
                    firmwareVersion = firmware,
                    region = rawRegion,
                    powerDbm = rawPowerDbm,
                    error = when {
                        rawRegion == null && rawPowerDbm == null ->
                            "SEUIC radio opened for diagnostics but did not report region or power"
                        rawRegion == null ->
                            "SEUIC radio opened for diagnostics but did not report its raw region"
                        rawPowerDbm == null ->
                            "SEUIC radio opened for diagnostics but did not report valid power"
                        else -> null
                    },
                )
            }
        } catch (error: Throwable) {
            ClosedHardwareProbe(error = "SEUIC diagnostic probe failed: ${safeMessage(error)}")
        } finally {
            closeRadioQuietly(radio)
        }
    }

    /** Waits for delayed SEUIC radio initialization without inventing a fallback power. */
    private fun awaitValidPower(radio: UHFService): Int? {
        val deadlineNanos = System.nanoTime() + DIAGNOSTIC_SETTLE_TIMEOUT_MS * 1_000_000L
        do {
            val power = runCatching {
                radio.getPower().takeIf { it in MIN_POWER_DBM..MAX_POWER_DBM }
            }.getOrNull()
            if (power != null) return power
            val remainingMillis = (deadlineNanos - System.nanoTime()) / 1_000_000L
            if (remainingMillis <= 0) return null
            Thread.sleep(minOf(DIAGNOSTIC_POLL_INTERVAL_MS, remainingMillis))
        } while (true)
    }

    private fun readTag(radio: UHFService, vendorTag: EPC): RfidTagRead {
        val parsed = try {
            SeuicEpcParser.parsePcEpc(vendorTag.getId())
        } catch (error: IllegalArgumentException) {
            throw ScannerException.InvalidTag(error.message ?: "SEUIC returned invalid PC+EPC data")
        }
        val tidBytes = ByteArray(configuredTidLengthBytes)
        if (!radio.readTagData(
                parsed.selectorBytes,
                ByteArray(ACCESS_PASSWORD_BYTES),
                TID_MEMORY_BANK,
                TID_START_OFFSET_BYTES,
                configuredTidLengthBytes,
                tidBytes,
            )
        ) {
            throw ScannerException.TidReadFailed()
        }
        if (tidBytes.all { it == 0.toByte() }) {
            throw ScannerException.TidReadFailed()
        }
        return RfidTagRead(
            epc = parsed.epcHex,
            tid = SeuicEpcParser.normalizeTid(tidBytes.toHex(), configuredTidLengthBytes),
            rssi = vendorTag.rssi,
        )
    }

    private fun requireOpenDevice(): UHFService = device?.takeIf { state == State.OPEN }
        ?: throw ScannerException.Unavailable("SEUIC UHF scanner is not open")

    private fun requireActiveSession(expectedGeneration: Long) {
        if (!sessionArmed || stopRequested || sessionGeneration.get() != expectedGeneration) {
            throw ScannerException.Unavailable("SEUIC scanner session is no longer in the foreground")
        }
    }

    private fun currentStatus(): ScannerStatus = ScannerStatus(
        ready = state == State.OPEN,
        region = verifiedRegion,
        power = verifiedPower,
        message = when (state) {
            State.CLOSED -> "SEUIC UHF scanner is closed"
            State.OPEN -> "SEUIC UHF scanner is ready"
            State.SCANNING -> "SEUIC RFID inventory is running"
        },
    )

    private fun hasSeuicSharedLibrary(): Boolean = runCatching {
        applicationContext.packageManager.systemSharedLibraryNames
            ?.any { it == SEUIC_SHARED_LIBRARY } == true
    }.getOrDefault(false)

    private suspend fun <T> serialized(operation: () -> T): T = withContext(dispatcher) { operation() }

    private fun closeRadioQuietly(radio: UHFService) {
        try {
            radio.close()
        } catch (error: Exception) {
            Log.w(TAG, "SEUIC UHF radio close failed", error)
        }
    }

    private fun restorePreviousPower(radio: UHFService) {
        val prior = previousPower ?: return
        val restored = runCatching { radio.setPower(prior) && radio.getPower() == prior }
            .getOrDefault(false)
        if (!restored) {
            Log.e(TAG, "SEUIC UHF power could not be restored to the pre-session value")
        }
    }

    private fun ByteArray.toHex(): String = joinToString(separator = "") { byte ->
        "%02X".format(byte.toInt() and 0xFF)
    }

    private fun safeMessage(error: Throwable): String =
        error.message?.replace(Regex("[\\r\\n]"), " ") ?: error.javaClass.simpleName

    private fun safeDiagnostic(value: String?): String =
        value?.replace(Regex("[\\r\\n]"), " ") ?: "unknown"

    private enum class State { CLOSED, OPEN, SCANNING }

    private data class ClosedHardwareProbe(
        val firmwareVersion: String? = null,
        val region: String? = null,
        val powerDbm: Int? = null,
        val error: String? = null,
    )

    private data class SeuicConfig(
        val approvedRegion: String,
        val powerDbm: Int,
        val tidLengthBytes: Int,
        val inventoryTimeoutMs: Int,
        val batchTallyEnabled: Boolean,
    )

    companion object {
        const val TAG = "SeuicUhfScanner"
        const val ACCESS_PASSWORD_BYTES = 4
        const val TID_MEMORY_BANK = 2
        const val TID_START_OFFSET_BYTES = 0
        const val DEFAULT_TID_LENGTH_BYTES = 12
        const val DEFAULT_INVENTORY_TIMEOUT_MS = 100
        const val MAX_INVENTORY_TIMEOUT_MS = 500
        const val MAX_TID_LENGTH_BYTES = 64
        const val MIN_SINGLE_WINDOW_MS = 100L
        const val MAX_SINGLE_WINDOW_MS = 500L
        const val MIN_BATCH_WINDOW_MS = 500L
        const val MAX_BATCH_WINDOW_MS = 10_000L
        const val MIN_LOCATE_WINDOW_MS = 100L
        const val MAX_LOCATE_WINDOW_MS = 2_000L
        const val MAX_BATCH_TAGS = 500
        const val INVENTORY_POLL_INTERVAL_MS = 25L
        const val DIAGNOSTIC_SETTLE_TIMEOUT_MS = 1_000L
        const val DIAGNOSTIC_POLL_INTERVAL_MS = 25L
        const val MIN_POWER_DBM = 0
        const val MAX_POWER_DBM = 30
        const val META_APPROVED_REGION = "com.navrang.rfidscanner.SEUIC_APPROVED_REGION"
        const val META_VERIFY_POWER_DBM = "com.navrang.rfidscanner.SEUIC_VERIFY_POWER_DBM"
        const val META_TID_LENGTH_BYTES = "com.navrang.rfidscanner.SEUIC_TID_LENGTH_BYTES"
        const val META_INVENTORY_TIMEOUT_MS = "com.navrang.rfidscanner.SEUIC_INVENTORY_TIMEOUT_MS"
        const val META_BATCH_TALLY_ENABLED = "com.navrang.rfidscanner.SEUIC_BATCH_TALLY_ENABLED"
        const val SEUIC_SHARED_LIBRARY = "com.seuic.uhf"
        private const val DEFAULT_POWER_DBM = 10

        private fun loadConfig(context: Context): SeuicConfig {
            val applicationInfo = context.packageManager.getApplicationInfo(
                context.packageName,
                PackageManager.GET_META_DATA,
            )
            val metadata = applicationInfo.metaData
            return SeuicConfig(
                approvedRegion = metadata?.getString(META_APPROVED_REGION)?.trim().orEmpty(),
                powerDbm = metadata?.getInt(META_VERIFY_POWER_DBM, DEFAULT_POWER_DBM)
                    ?: DEFAULT_POWER_DBM,
                tidLengthBytes = metadata?.getInt(META_TID_LENGTH_BYTES, DEFAULT_TID_LENGTH_BYTES)
                    ?: DEFAULT_TID_LENGTH_BYTES,
                inventoryTimeoutMs = metadata?.getInt(
                    META_INVENTORY_TIMEOUT_MS,
                    DEFAULT_INVENTORY_TIMEOUT_MS,
                ) ?: DEFAULT_INVENTORY_TIMEOUT_MS,
                batchTallyEnabled = metadata?.getBoolean(META_BATCH_TALLY_ENABLED, false) ?: false,
            )
        }
    }
}

/** Logs unknown hardware-key events without assigning or consuming a trigger key code. */
object SeuicTriggerDiagnostics {
    private const val TAG = "SeuicTriggerDiagnostics"

    fun observe(event: KeyEvent): Boolean {
        Log.i(
            TAG,
            "keyEvent action=${event.action} keyCode=${event.keyCode} scanCode=${event.scanCode} " +
                "repeat=${event.repeatCount} deviceId=${event.deviceId}",
        )
        return false
    }
}
