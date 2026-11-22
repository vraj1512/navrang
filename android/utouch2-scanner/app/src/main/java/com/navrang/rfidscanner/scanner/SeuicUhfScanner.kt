package com.navrang.rfidscanner.scanner

import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import android.view.KeyEvent
import com.navrang.rfidscanner.domain.EpcCodec
import com.seuic.uhf.EPC
import com.seuic.uhf.IReadTagsListener
import com.seuic.uhf.UHFService
import java.util.concurrent.ConcurrentLinkedQueue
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
    private var embeddedTidEnabled = false
    private var readTagsRegistered = false
    private val callbackTags = ConcurrentLinkedQueue<EPC>()
    private val readTagsListener = object : IReadTagsListener {
        override fun tagsRead(tags: MutableList<EPC>?) {
            val received = tags.orEmpty()
            received.forEach(callbackTags::add)
        }
    }

    init {
        require(config.powerDbm in MIN_POWER_DBM..MAX_POWER_DBM) {
            "SEUIC scan power must be between $MIN_POWER_DBM and $MAX_POWER_DBM dBm"
        }
        require(config.tidLengthBytes in 2..MAX_TID_LENGTH_BYTES) {
            "SEUIC TID byte length must be between 2 and $MAX_TID_LENGTH_BYTES"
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

    override fun requestStop() {
        stopRequested = true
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
            callbackTags.clear()
            runCatching { radio.registerReadTags(readTagsListener) }
                .onSuccess { readTagsRegistered = true }
                .onFailure { error ->
                    readTagsRegistered = false
                    Log.w(TAG, "SEUIC reader callback registration failed; polling fallback remains active", error)
                }

            val reportedRegion = radio.getRegion()
            val regionCheck = regionPolicy.check(reportedRegion)
            if (!regionCheck.isAllowed) throw ScannerException.RegionNotConfirmed(regionCheck.reason)

            previousPower = readPowerSafely(radio)
            if (!radio.setPower(configuredPowerDbm)) {
                throw ScannerException.Unavailable(
                    "SEUIC reader rejected configured scan power $configuredPowerDbm dBm",
                )
            }
            val appliedPower = readPowerSafely(radio)
            if (appliedPower != configuredPowerDbm) {
                throw ScannerException.Unavailable(
                    "SEUIC reader power did not verify: requested=$configuredPowerDbm dBm " +
                        "reported=${appliedPower ?: "not-reported"}",
                )
            }

            // Match the connected OEM UHF Tool inventory profile. The reader service is shared
            // with other apps, so relying on its previous session/profile leaves range dependent
            // on whichever app used the gun last.
            setReaderParameter(radio, UHFService.PARAMETER_LINK_PROFILE, OEM_LINK_PROFILE, "link profile")
            // E710-class tuning from the decompiled OEM UHF Tool: fastest inventory speed and
            // start Q=1 (IDs verified against app/libs/uhf.jar AND the gun's own
            // /system/framework/uhf.jar). This gun carries an R106G module whose reader service
            // rejects some E710 params, so these are best-effort: a rejection must not kill the
            // scan. The OEM tool itself only enforces the session param and treats the rest as
            // optional (UhfService.C() ignores their return values).
            trySetReaderParameter(radio, UHFService.PARAMETER_INVENTORY_SPEED, 1, "inventory speed")
            trySetReaderParameter(radio, UHFService.PARAMETER_ALGORITHM_STARTQVALUE, 1, "start Q value")
            // Dense-stack anti-collision: let Q grow to 8 (256 slots) for trays with 100+ tags
            // and allow extra retries before a tag is dropped from a round. Best-effort on R106G.
            trySetReaderParameter(radio, UHFService.PARAMETER_ALGORITHM_MAXQVALUE, 8, "max Q value")
            trySetReaderParameter(radio, UHFService.PARAMETER_ALGORITHM_RETRYCOUNT, 3, "inventory retry count")
            // S2 sessions keep answered tags quiet until the target flips. Toggling A/B each
            // round makes stragglers re-answer on "scan again" passes without a session reset.
            // id 13 verified in the device uhf.jar; effect on R106G firmware unproven, so best-effort.
            trySetReaderParameter(radio, UHFService.PARAMETER_ALGORITHM_TOGGLETARGET, 1, "toggle target")
            // Module beeper off: the app plays its own throttled tones, doubling beeps wastes
            // battery and drowns the geiger cadence in Find mode.
            trySetReaderParameter(radio, UHFService.PARAMETER_SOUND, 0, "module beeper")
            setReaderParameter(
                radio,
                UHFService.PARAMETER_INVENTORY_SESSION,
                OEM_INVENTORY_SESSION,
                "inventory session",
            )
            setReaderParameter(
                radio,
                UHFService.PARAMETER_INVENTORY_SESSION_TARGET,
                OEM_INVENTORY_TARGET,
                "inventory target",
            )
            setReaderParameter(radio, UHFService.PARAMETER_EXTENSIONS_TAGFOCUS, 0, "tag focus")
            setReaderParameter(radio, UHFService.PARAMETER_EXTENSIONS_FASTID, 0, "FastID")
            setReaderParameter(
                radio,
                UHFService.PARAMETER_CLEAR_EPCLIST_WHEN_START_INVENTORY,
                1,
                "inventory list reset",
            )
            if (!radio.setParamBytes(UHFService.PARAMETER_TAG_FILTER, null)) {
                throw ScannerException.Unavailable("SEUIC reader could not clear its previous EPC filter")
            }

            // PARAMETER_HIDE_PC=0 exposes the Protocol Control word in EPC.getId(). Printed
            // Navrang tags return 4 PC + 24 EPC hex characters; factory EPC length may vary with
            // supplier programming. The PC word lets the adapter validate the actual EPC length.
            if (!radio.setParameters(UHFService.PARAMETER_HIDE_PC, 0)) {
                throw ScannerException.Unavailable("SEUIC reader could not expose the EPC protocol-control word")
            }
            if (!radio.setParameters(UHFService.PARAMETER_CLEAR_EPCLIST_WHEN_START_INVENTORY, 1)) {
                throw ScannerException.Unavailable("SEUIC reader could not enable fresh inventory lists")
            }
            embeddedTidEnabled = radio.setParamBytes(
                UHFService.PARAMETER_TAG_EMBEDEDDATA,
                byteArrayOf(
                    TID_MEMORY_BANK.toByte(),
                    TID_START_OFFSET_BYTES.toByte(),
                    configuredTidLengthBytes.toByte(),
                    0, 0, 0, 0,
                ),
            )
            if (!embeddedTidEnabled) {
                Log.w(TAG, "SEUIC embedded TID inventory is unavailable; direct bank-2 reads will be used")
            }

            verifiedRegion = reportedRegion.trim()
            verifiedPower = appliedPower
            state = State.OPEN
            Log.i(
                TAG,
                "Opened SEUIC UHF firmware=${safeDiagnostic(radio.getFirmwareVersion())} " +
                    "region=${safeDiagnostic(verifiedRegion)} powerDbm=${verifiedPower ?: "not-reported"}",
            )
            currentStatus()
        } catch (error: Throwable) {
            clearEmbeddedTidQuietly(radio)
            unregisterReadTagsQuietly(radio)
            closeRadioQuietly(radio)
            device = null
            verifiedRegion = null
            verifiedPower = null
            previousPower = null
            embeddedTidEnabled = false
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
            // Module temperature: long 33 dBm tallies heat the R106G; surface it so staff can
            // pause before thermal throttling silently slows the count. Best-effort: some
            // firmware returns null or a sentinel.
            val temperature = radio?.let {
                runCatching {
                    it.getTemperature()?.trim()?.replace(Regex("[^0-9.\\-]"), "")?.toDoubleOrNull()
                        ?.takeIf { degrees -> degrees in -20.0..120.0 }
                }.getOrNull()
            }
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
                temperatureC = temperature,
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
        // A short inventory window proves that exactly one physical chip is nearby. The OEM
        // inventoryOnce API returns an arbitrary tag and cannot reject an accidental second tag.
        val tag = requireSingleInventoryResult(
            inventoryWindow(radio, window, requestedGeneration),
        )
        val read = readTag(radio, tag)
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
        val duration = durationMillis.coerceIn(MIN_BATCH_WINDOW_MS, MAX_BATCH_WINDOW_MS)
        val roundCount = ((duration + MAX_EMBEDDED_TID_ROUND_MS - 1) / MAX_EMBEDDED_TID_ROUND_MS)
            .toInt()
            .coerceAtLeast(1)
        val roundDuration = duration / roundCount
        val remainder = (duration % roundCount).toInt()
        val accumulated = SeuicInventoryAccumulator<EPC>()
        repeat(roundCount) { index ->
            val tags = inventoryWindow(
                radio,
                roundDuration + if (index < remainder) 1L else 0L,
                requestedGeneration,
            )
            tags.forEach { tag -> accumulated.addVendorTag(tag) }
        }
        val tags = accumulated.values()
        if (tags.isEmpty()) throw ScannerException.NoTag()
        if (tags.size > MAX_BATCH_TAGS) {
            throw ScannerException.Unavailable("More than $MAX_BATCH_TAGS tags were detected; scan a smaller area")
        }
        val embeddedTidCount = tags.count {
            SeuicTidReader.parseEmbedded(it.getEmbeded(), configuredTidLengthBytes) != null
        }
        Log.i(
            TAG,
            "Batch inventory completed rounds=$roundCount tags=${tags.size} " +
                "embeddedTid=$embeddedTidCount",
        )
        if (embeddedTidCount < tags.size) Thread.sleep(DIRECT_READ_SETTLE_MS)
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

    override suspend fun scanContinuous(
        idleTimeoutMs: Long,
        onProgress: (tagCount: Int) -> Unit,
        onTag: (epc: String) -> Unit,
        onTidProgress: (done: Int, total: Int) -> Unit,
    ): List<RfidTagRead> {
        val requestedGeneration = sessionGeneration.get()
        return serialized {
            requireActiveSession(requestedGeneration)
            stopRequested = false
            val radio = requireOpenDevice()
            val idleTimeout = idleTimeoutMs.coerceIn(MIN_CONTINUOUS_IDLE_MS, MAX_CONTINUOUS_IDLE_MS)
            val tags = inventoryContinuous(radio, requestedGeneration, idleTimeout, onProgress, onTag)
            if (tags.isEmpty()) throw ScannerException.NoTag()
            if (tags.size > MAX_BATCH_TAGS) {
                throw ScannerException.Unavailable("More than $MAX_BATCH_TAGS tags were detected; scan a smaller area")
            }
            val embeddedTidCount = tags.count {
                SeuicTidReader.parseEmbedded(it.getEmbeded(), configuredTidLengthBytes) != null
            }
            Log.i(TAG, "Continuous inventory completed tags=${tags.size} embeddedTid=$embeddedTidCount")
            if (embeddedTidCount < tags.size) Thread.sleep(DIRECT_READ_SETTLE_MS)
            // inventoryContinuous honored stopRequested and returned cleanly; clear the flag so the
            // TID-read loop (which calls requireActiveSession on every tag) doesn't throw.
            stopRequested = false
            onTidProgress(0, tags.size)
            buildList {
                for (tag in tags) {
                    requireActiveSession(requestedGeneration)
                    val read = readTag(radio, tag)
                    requireActiveSession(requestedGeneration)
                    add(read)
                    onTidProgress(size, tags.size)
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
            // Only a real teardown (disarm bumped the generation) may reject this call. A
            // sticky stopRequested left by the previous Stop must not poison the next Start:
            // clearing it below is what makes stop -> start work without leaving the screen.
            requireForegroundSession(requestedGeneration)
            stopRequested = false
            val radio = requireOpenDevice()
            withLocateRadioProfile(radio) {
                inventoryTargetWindow(
                    radio = radio,
                    durationMillis = durationMillis.coerceIn(MIN_LOCATE_WINDOW_MS, MAX_LOCATE_WINDOW_MS),
                    expectedGeneration = requestedGeneration,
                    accumulator = accumulator,
                )
            }
        }
    }

    override suspend fun locateContinuous(
        targetEpc: String,
        onSignal: (TagSignal?) -> Unit,
    ): TagSignal? {
        val requestedGeneration = sessionGeneration.get()
        val normalizedTarget = try {
            SeuicEpcParser.normalizeEpc(targetEpc)
        } catch (error: IllegalArgumentException) {
            throw ScannerException.InvalidTag(error.message ?: "Invalid target EPC")
        }
        return serialized {
            // Same rule as locate(): a user Stop is a clean finish, not a dead session. The
            // old code checked stopRequested here and every Start after a Stop failed with
            // "session is no longer in the foreground" until the user left and re-entered.
            requireForegroundSession(requestedGeneration)
            stopRequested = false
            val radio = requireOpenDevice()
            withLocateRadioProfile(radio) {
                locateContinuousInternal(normalizedTarget, radio, requestedGeneration, onSignal)
            }
        }
    }

    private fun locateContinuousInternal(
        targetEpc: String,
        radio: UHFService,
        requestedGeneration: Long,
        onSignal: (TagSignal?) -> Unit,
    ): TagSignal? {
        if (!readTagsRegistered) {
            return locateContinuousWithPollingFallback(
                targetEpc = targetEpc,
                radio = radio,
                requestedGeneration = requestedGeneration,
                onSignal = onSignal,
            )
        }

        state = State.SCANNING
        var stopped = false
        val tracker = FreshTagSignalTracker(targetEpc, LOCATE_SIGNAL_FRESHNESS_MS)
        var nextUpdateNanos = System.nanoTime()
        try {
            callbackTags.clear()
            if (!radio.inventoryStart()) {
                throw ScannerException.Unavailable("SEUIC continuous target inventory did not start")
            }
            while (
                !stopRequested &&
                sessionArmed &&
                sessionGeneration.get() == requestedGeneration
            ) {
                val nowMillis = System.currentTimeMillis()
                observeTargetCallbacks(tracker, nowMillis)
                // OEM UHF Tool polls the retained tag map alongside callbacks; with S0 every
                // round refreshes the target RSSI even when the callback batch misses a cycle.
                collectTargetTags(radio, tracker, nowMillis)
                val nowNanos = System.nanoTime()
                if (nowNanos >= nextUpdateNanos) {
                    onSignal(tracker.current(nowMillis))
                    nextUpdateNanos = nowNanos + LOCATE_UPDATE_INTERVAL_MS * 1_000_000L
                }
                Thread.sleep(INVENTORY_POLL_INTERVAL_MS)
            }
            // OEM stop sequence: flag first, let the in-flight round settle, then stop once.
            Thread.sleep(LOCATE_STOP_SETTLE_MS)
            if (!radio.inventoryStop()) {
                throw ScannerException.Unavailable("SEUIC continuous target inventory did not stop")
            }
            stopped = true
            observeTargetCallbacks(tracker, System.currentTimeMillis())
            if (!sessionArmed || sessionGeneration.get() != requestedGeneration) {
                throw ScannerException.Unavailable("SEUIC continuous locate was canceled")
            }
            return tracker.latest()
        } finally {
            if (!stopped) runCatching { radio.inventoryStop() }
            if (state != State.CLOSED) state = State.OPEN
        }
    }

    private fun locateContinuousWithPollingFallback(
        targetEpc: String,
        radio: UHFService,
        requestedGeneration: Long,
        onSignal: (TagSignal?) -> Unit,
    ): TagSignal? {
        state = State.SCANNING
        var lastSignal: TagSignal? = null
        while (
            !stopRequested &&
            sessionArmed &&
            sessionGeneration.get() == requestedGeneration
        ) {
            val signal = inventoryTargetCycle(
                radio = radio,
                expectedGeneration = requestedGeneration,
                targetEpc = targetEpc,
            )
            onSignal(signal)
            if (signal != null) lastSignal = signal
        }
        if (!sessionArmed || sessionGeneration.get() != requestedGeneration) {
            throw ScannerException.Unavailable("SEUIC continuous locate was canceled")
        }
        state = State.OPEN
        return lastSignal
    }

    private fun observeTargetCallbacks(tracker: FreshTagSignalTracker, observedAtMillis: Long) {
        drainCallbackTags().forEach { tag ->
            val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                ?: return@forEach
            tracker.observe(parsed.epcHex, tag.rssi, observedAtMillis)
        }
    }

    private fun collectTargetTags(radio: UHFService, tracker: FreshTagSignalTracker, observedAtMillis: Long) {
        for (tag in radio.getTagIDs().orEmpty()) {
            val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                ?: continue
            tracker.observe(parsed.epcHex, tag.rssi, observedAtMillis)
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
                    clearEmbeddedTidQuietly(radio)
                    clearTargetFilterQuietly(radio)
                    restorePreviousPowerQuietly(radio)
                    unregisterReadTagsQuietly(radio)
                    closeRadioQuietly(radio)
                }
                device = null
                callbackTags.clear()
                verifiedRegion = null
                verifiedPower = null
                previousPower = null
                embeddedTidEnabled = false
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
        val unique = SeuicInventoryAccumulator<EPC>()
        try {
            callbackTags.clear()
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
                    unique.addVendorTag(tag)
                }
                drainCallbackTags().forEach { tag -> unique.addVendorTag(tag) }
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
            return unique.values()
        } finally {
            if (!stopped) runCatching { radio.inventoryStop() }
            if (state != State.CLOSED) state = State.OPEN
        }
    }

    private fun inventoryContinuous(
        radio: UHFService,
        expectedGeneration: Long,
        idleTimeoutMs: Long,
        onProgress: (tagCount: Int) -> Unit,
        onTag: (epc: String) -> Unit,
    ): List<EPC> {
        state = State.SCANNING
        var stopped = false
        val accumulated = SeuicInventoryAccumulator<EPC>()
        var lastProgressCount = 0
        val announcedEpcs = mutableSetOf<String>()
        fun absorb(tag: EPC) {
            accumulated.addVendorTag(tag)
            val rawId = tag.getId()?.filterNot(Char::isWhitespace)?.uppercase().orEmpty()
            val parsed = runCatching { SeuicEpcParser.parseInventoryId(rawId) }.getOrNull() ?: return
            val epc = runCatching { com.navrang.rfidscanner.domain.EpcCodec.normalize(parsed.epcHex) }.getOrNull() ?: return
            if (announcedEpcs.add(epc)) runCatching { onTag(epc) }
        }
        // OEM UHF Tool behavior: fire continuously at full power until Stop. The idle timeout is
        // only a no-NEW-tags safety net; every fresh unique tag resets it.
        var lastNewTagMillis = System.currentTimeMillis()
        try {
            callbackTags.clear()
            if (!radio.inventoryStart()) {
                throw ScannerException.Unavailable("SEUIC inventory did not start")
            }
            while (
                !stopRequested &&
                sessionArmed &&
                sessionGeneration.get() == expectedGeneration
            ) {
                val beforeCount = accumulated.count()
                for (tag in radio.getTagIDs().orEmpty()) {
                    absorb(tag)
                }
                drainCallbackTags().forEach { tag -> absorb(tag) }
                val afterCount = accumulated.count()
                if (afterCount > beforeCount) {
                    lastNewTagMillis = System.currentTimeMillis()
                    if (afterCount != lastProgressCount) {
                        lastProgressCount = afterCount
                        onProgress(afterCount)
                    }
                } else if (System.currentTimeMillis() - lastNewTagMillis > idleTimeoutMs) {
                    Log.i(TAG, "Continuous inventory idle safety timeout after ${idleTimeoutMs}ms with ${afterCount} tags")
                    break
                }
                Thread.sleep(INVENTORY_POLL_INTERVAL_MS)
            }
            if (!radio.inventoryStop()) {
                throw ScannerException.Unavailable("SEUIC inventory did not stop")
            }
            stopped = true
            // A user Stop only sets stopRequested; the session is still armed and the generation is
            // unchanged. That is a clean finish — return everything collected so far. onPause/disarm
            // additionally clears sessionArmed and bumps the generation, which is a real teardown.
            if (!sessionArmed || sessionGeneration.get() != expectedGeneration) {
                throw ScannerException.Unavailable("SEUIC continuous inventory was canceled")
            }
            return accumulated.values()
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
            callbackTags.clear()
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
                    val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                        ?: continue
                    accumulator.observe(parsed.epcHex, tag.rssi)
                }
                drainCallbackTags().forEach { tag ->
                    val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                        ?: return@forEach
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
            collectTargetTagsAfterStop(radio, accumulator)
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

    /** One fresh reader window. E710 retains its tag map while inventory runs, so each cycle is
     * restarted to make a missing result mean "not seen now" rather than "seen earlier". */
    private fun inventoryTargetCycle(
        radio: UHFService,
        expectedGeneration: Long,
        targetEpc: String,
    ): TagSignal? {
        val accumulator = TagSignalAccumulator(targetEpc)
        var stopped = false
        try {
            callbackTags.clear()
            if (!radio.inventoryStart()) {
                throw ScannerException.Unavailable("SEUIC target inventory cycle did not start")
            }
            val deadlineNanos = System.nanoTime() + LOCATE_CYCLE_MS * 1_000_000L
            while (
                !stopRequested &&
                sessionArmed &&
                sessionGeneration.get() == expectedGeneration
            ) {
                for (tag in radio.getTagIDs().orEmpty()) {
                    val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                        ?: continue
                    accumulator.observe(parsed.epcHex, tag.rssi)
                }
                drainCallbackTags().forEach { tag ->
                    val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                        ?: return@forEach
                    accumulator.observe(parsed.epcHex, tag.rssi)
                }
                val remainingMillis = (deadlineNanos - System.nanoTime()) / 1_000_000L
                if (remainingMillis <= 0) break
                Thread.sleep(minOf(INVENTORY_POLL_INTERVAL_MS, remainingMillis))
            }
            if (!radio.inventoryStop()) {
                throw ScannerException.Unavailable("SEUIC target inventory cycle did not stop")
            }
            stopped = true
            collectTargetTagsAfterStop(radio, accumulator)
            if (stopRequested || !sessionArmed || sessionGeneration.get() != expectedGeneration) {
                throw ScannerException.Unavailable("SEUIC target inventory was canceled")
            }
            return accumulator.result(System.currentTimeMillis())
        } finally {
            if (!stopped) runCatching { radio.inventoryStop() }
        }
    }

    private fun collectTargetTags(radio: UHFService, accumulator: TagSignalAccumulator) {
        for (tag in radio.getTagIDs().orEmpty()) {
            val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                ?: continue
            accumulator.observe(parsed.epcHex, tag.rssi)
        }
    }

    private fun collectTargetTagsAfterStop(radio: UHFService, accumulator: TagSignalAccumulator) {
        repeat(TARGET_RESULT_SETTLE_POLLS) { attempt ->
            val tags = radio.getTagIDs().orEmpty() + drainCallbackTags()
            if (tags.isNotEmpty()) {
                tags.forEach { tag ->
                    val parsed = runCatching { SeuicEpcParser.parseInventoryId(tag.getId()) }.getOrNull()
                        ?: return@forEach
                    accumulator.observe(parsed.epcHex, tag.rssi)
                }
            }
            if (attempt + 1 < TARGET_RESULT_SETTLE_POLLS) {
                Thread.sleep(TARGET_RESULT_SETTLE_INTERVAL_MS)
            }
        }
    }

    private fun drainCallbackTags(): List<EPC> = buildList {
        while (true) add(callbackTags.poll() ?: break)
    }

    private fun runTidDiagnostic(
        radio: UHFService,
        expectedGeneration: Long,
    ): TidDiagnosticResult = try {
        requireActiveSession(expectedGeneration)
        stopRequested = false
        val tag = inventoryOnce(
            radio = radio,
            timeoutMillis = configuredInventoryTimeoutMs.toLong()
                .coerceIn(MIN_SINGLE_WINDOW_MS, MAX_SINGLE_WINDOW_MS),
            expectedGeneration = expectedGeneration,
        )
        val detailedRead = readTagDetailed(radio, tag)
        val read = detailedRead.read
        if (read.tid.isBlank()) {
            TidDiagnosticResult(
                success = false,
                epc = read.epc,
                message = "EPC inventory succeeded, but the tag did not return its factory TID. " +
                    (detailedRead.tidReadFailure ?: "Keep one tag in the antenna field and retry."),
            )
        } else {
            TidDiagnosticResult(
                success = true,
                epc = read.epc,
                tid = read.tid,
                byteLength = read.tid.length / 2,
                message = "Isolated-tag TID read succeeded using " +
                    detailedRead.tidReadMethod,
            )
        }
    } catch (error: Throwable) {
        TidDiagnosticResult(
            success = false,
            message = safeMessage(error),
        )
    }

    /** Uses the documented single-shot OEM API; no inventoryStop is needed for this path. */
    private fun inventoryOnce(
        radio: UHFService,
        timeoutMillis: Long,
        expectedGeneration: Long,
    ): EPC {
        state = State.SCANNING
        try {
            requireActiveSession(expectedGeneration)
            val tag = EPC()
            if (!radio.inventoryOnce(tag, timeoutMillis.toInt())) {
                throw ScannerException.NoTag()
            }
            if (tag.getId().isNullOrBlank()) throw ScannerException.NoTag()
            requireActiveSession(expectedGeneration)
            return tag
        } finally {
            if (state != State.CLOSED) state = State.OPEN
        }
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
                    rawPowerDbm = readPowerSafely(radio)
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

    private fun readPowerSafely(radio: UHFService): Int? = runCatching {
        radio.getPower().takeIf { it in MIN_POWER_DBM..MAX_POWER_DBM }
    }.getOrNull()

    private fun setReaderParameter(radio: UHFService, parameter: Int, value: Int, name: String) {
        if (!radio.setParameters(parameter, value)) {
            throw ScannerException.Unavailable("SEUIC reader rejected $name=$value")
        }
    }

    /** Best-effort tuning: older modules (e.g. R106G) reject E710 params; keep scanning anyway. */
    private fun trySetReaderParameter(radio: UHFService, parameter: Int, value: Int, name: String) {
        val applied = runCatching { radio.setParameters(parameter, value) }.getOrDefault(false)
        if (!applied) {
            Log.i(TAG, "SEUIC reader does not support $name=$value on this module; using firmware default")
        }
    }

    private fun <T> withLocateRadioProfile(
        radio: UHFService,
        operation: () -> T,
    ): T {
        val restoreEmbeddedTid = embeddedTidEnabled
        if (restoreEmbeddedTid) {
            val cleared = runCatching {
                radio.setParamBytes(UHFService.PARAMETER_TAG_EMBEDEDDATA, null)
            }.getOrDefault(false)
            if (!cleared) {
                Log.w(TAG, "SEUIC embedded TID could not be disabled for proximity search")
            } else {
                embeddedTidEnabled = false
            }
        }
        // Nonstop locate profile, copied from the OEM UHF Tool SearchActivity.onResume:
        // session S0 makes the target answer EVERY inventory round (S2 goes quiet after one
        // read, which on this R106G means seconds of silence between beeps), and link
        // profile 0 is the most robust modulation for weak far-away backscatter. Both are
        // restored on exit so tallies keep their fast P6/S2 profile.
        trySetReaderParameter(radio, UHFService.PARAMETER_INVENTORY_SESSION, LOCATE_SESSION, "locate session S0")
        trySetReaderParameter(radio, UHFService.PARAMETER_INVENTORY_SESSION_TARGET, 0, "locate target A")
        trySetReaderParameter(radio, UHFService.PARAMETER_LINK_PROFILE, LOCATE_LINK_PROFILE, "locate link profile")
        // Filter in software from the normal inventory callback. On the connected CRUISE2
        // firmware, PARAMETER_TAG_FILTER reports successful inventory rounds but suppresses
        // both IReadTagsListener and getTagIDs results for the selected short Navrang EPC.
        if (!radio.setParamBytes(UHFService.PARAMETER_TAG_FILTER, null)) {
            if (restoreEmbeddedTid) restoreEmbeddedTidQuietly(radio)
            restoreInventoryProfileQuietly(radio)
            throw ScannerException.Unavailable("SEUIC reader could not clear its previous EPC filter")
        }
        return try {
            operation()
        } finally {
            clearTargetFilterQuietly(radio)
            restoreInventoryProfileQuietly(radio)
            if (restoreEmbeddedTid) restoreEmbeddedTidQuietly(radio)
        }
    }

    private fun restoreInventoryProfileQuietly(radio: UHFService) {
        trySetReaderParameter(radio, UHFService.PARAMETER_LINK_PROFILE, OEM_LINK_PROFILE, "restore link profile")
        trySetReaderParameter(radio, UHFService.PARAMETER_INVENTORY_SESSION, OEM_INVENTORY_SESSION, "restore inventory session")
        trySetReaderParameter(radio, UHFService.PARAMETER_INVENTORY_SESSION_TARGET, OEM_INVENTORY_TARGET, "restore inventory target")
    }

    private fun restoreEmbeddedTidQuietly(radio: UHFService) {
        val restored = runCatching {
            radio.setParamBytes(
                UHFService.PARAMETER_TAG_EMBEDEDDATA,
                byteArrayOf(
                    TID_MEMORY_BANK.toByte(),
                    TID_START_OFFSET_BYTES.toByte(),
                    configuredTidLengthBytes.toByte(),
                    0, 0, 0, 0,
                ),
            )
        }.getOrDefault(false)
        embeddedTidEnabled = restored
        if (!restored) Log.w(TAG, "SEUIC embedded TID inventory setting could not be restored")
    }

    private fun clearTargetFilterQuietly(radio: UHFService) {
        val cleared = runCatching {
            radio.setParamBytes(UHFService.PARAMETER_TAG_FILTER, null)
        }.getOrDefault(false)
        if (!cleared) Log.w(TAG, "SEUIC EPC filter could not be cleared")
    }

    private fun restorePreviousPowerQuietly(radio: UHFService) {
        val power = previousPower ?: return
        if (!radio.setPower(power)) {
            Log.w(TAG, "SEUIC previous RF power could not be restored: $power dBm")
        }
    }

    private fun SeuicInventoryAccumulator<EPC>.addVendorTag(tag: EPC) {
        val rawId = tag.getId()?.filterNot(Char::isWhitespace)?.uppercase().orEmpty()
        val parsed = runCatching { SeuicEpcParser.parseInventoryId(rawId) }.getOrNull()
        if (parsed == null || !EpcCodec.isNavrangEpc(parsed.epcHex)) return
        val epc = parsed.epcHex
        val tid = if (embeddedTidEnabled) {
            SeuicTidReader.parseEmbedded(tag.getEmbeded(), configuredTidLengthBytes)
        } else {
            null
        }
        add(epc, tid, tag)
    }

    private fun readTag(radio: UHFService, vendorTag: EPC): RfidTagRead =
        readTagDetailed(radio, vendorTag).read

    private fun readTagDetailed(radio: UHFService, vendorTag: EPC): DetailedTagRead {
        val parsed = try {
            SeuicEpcParser.parseInventoryId(vendorTag.getId())
        } catch (error: IllegalArgumentException) {
            throw ScannerException.InvalidTag(error.message ?: "SEUIC returned an invalid inventory ID")
        }
        val embeddedTid = if (embeddedTidEnabled) {
            SeuicTidReader.parseEmbedded(vendorTag.getEmbeded(), configuredTidLengthBytes)
        } else {
            null
        }
        val tidRead = if (embeddedTid != null) {
            TidReadAttempt(
                tid = embeddedTid,
                tidReadMethod = "embedded bank-2 inventory read",
            )
        } else try {
            val outcome = SeuicTidReader.read(configuredTidLengthBytes) { password, output ->
                val sdkBuffer = ByteArray(maxOf(output.size, SDK_MIN_BUFFER_BYTES))
                val ok = radio.readTagData(
                    parsed.selectorBytes,
                    password,
                    TID_MEMORY_BANK,
                    TID_START_OFFSET_BYTES,
                    configuredTidLengthBytes,
                    sdkBuffer,
                )
                if (ok) sdkBuffer.copyInto(output, endIndex = output.size)
                ok
            }
            TidReadAttempt(
                tid = SeuicEpcParser.normalizeTid(outcome.tidBytes.toHex(), configuredTidLengthBytes),
                tidReadMethod = "${outcome.passwordBufferBytes}-byte zero access-password buffer",
            )
        } catch (error: ScannerException.TidReadFailed) {
            // Inventory is allowed to complete so diagnostics can report the actual label state,
            // but attach verification and tally remain TID-gated by their ERP contracts.
            val detail = error.message ?: "TID read failed"
            Log.w(
                TAG,
                "TID read skipped (selector=${parsed.selectorBytes.toHex()} " +
                    "bank=$TID_MEMORY_BANK address=$TID_START_OFFSET_BYTES bytes " +
                    "length=$configuredTidLengthBytes bytes): $detail",
            )
            TidReadAttempt(tid = "", tidReadFailure = detail)
        }
        return DetailedTagRead(
            read = RfidTagRead(
                epc = parsed.epcHex,
                tid = tidRead.tid,
                rssi = vendorTag.rssi,
            ),
            tidReadFailure = tidRead.tidReadFailure,
            tidReadMethod = tidRead.tidReadMethod,
        )
    }

    private fun requireOpenDevice(): UHFService = device?.takeIf { state == State.OPEN }
        ?: throw ScannerException.Unavailable("SEUIC UHF scanner is not open")

    private fun requireActiveSession(expectedGeneration: Long) {
        if (!sessionArmed || stopRequested || sessionGeneration.get() != expectedGeneration) {
            throw ScannerException.Unavailable("SEUIC scanner session is no longer in the foreground")
        }
    }

    /** Entry check for a NEW operation: a pending stop flag belongs to the previous run. */
    private fun requireForegroundSession(expectedGeneration: Long) {
        if (!sessionArmed || sessionGeneration.get() != expectedGeneration) {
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

    private fun clearEmbeddedTidQuietly(radio: UHFService) {
        if (!embeddedTidEnabled) return
        val cleared = runCatching {
            radio.setParamBytes(UHFService.PARAMETER_TAG_EMBEDEDDATA, null)
        }.getOrDefault(false)
        if (!cleared) Log.w(TAG, "SEUIC embedded TID inventory setting could not be cleared")
    }

    private fun unregisterReadTagsQuietly(radio: UHFService) {
        if (!readTagsRegistered) return
        runCatching { radio.unregisterReadTags(readTagsListener) }
            .onFailure { error -> Log.w(TAG, "SEUIC reader callback unregister failed", error) }
        readTagsRegistered = false
    }

    private fun closeRadioQuietly(radio: UHFService) {
        try {
            radio.close()
        } catch (error: Exception) {
            Log.w(TAG, "SEUIC UHF radio close failed", error)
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

    private data class DetailedTagRead(
        val read: RfidTagRead,
        val tidReadFailure: String? = null,
        val tidReadMethod: String = "direct bank-2 read",
    )

    private data class TidReadAttempt(
        val tid: String,
        val tidReadFailure: String? = null,
        val tidReadMethod: String = "direct bank-2 read",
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
        const val TID_MEMORY_BANK = 2
        // SEUIC readTagData documents both offset and length in bytes.
        const val TID_START_OFFSET_BYTES = 0
        // Bytes of TID to read.
        const val DEFAULT_TID_LENGTH_BYTES = 12
        // Vendor demo (InventoryFragment.MAX_LEN) always allocates 64 bytes for readTagData output.
        // The SDK returns false immediately if the buffer is smaller than this floor.
        const val SDK_MIN_BUFFER_BYTES = 64
        const val DEFAULT_INVENTORY_TIMEOUT_MS = 100
        const val MAX_INVENTORY_TIMEOUT_MS = 500
        const val MAX_TID_LENGTH_BYTES = 64
        const val MIN_SINGLE_WINDOW_MS = 100L
        const val MAX_SINGLE_WINDOW_MS = 500L
        const val MIN_BATCH_WINDOW_MS = 500L
        const val MAX_BATCH_WINDOW_MS = 10_000L
        const val MIN_CONTINUOUS_IDLE_MS = 1_000L
        const val MAX_CONTINUOUS_IDLE_MS = 600_000L
        const val MIN_LOCATE_WINDOW_MS = 100L
        const val MAX_LOCATE_WINDOW_MS = 2_000L
        const val MAX_BATCH_TAGS = 5000
        const val INVENTORY_POLL_INTERVAL_MS = 25L
        const val LOCATE_CYCLE_MS = 100L
        const val LOCATE_UPDATE_INTERVAL_MS = 100L
        const val LOCATE_SIGNAL_FRESHNESS_MS = 750L
        // OEM UHF Tool SearchActivity.b(): wait 150ms after the stop flag before inventoryStop
        // so the module finishes its in-flight round instead of erroring mid-command.
        const val LOCATE_STOP_SETTLE_MS = 150L
        const val TARGET_RESULT_SETTLE_POLLS = 6
        const val TARGET_RESULT_SETTLE_INTERVAL_MS = 25L
        const val MAX_EMBEDDED_TID_ROUND_MS = 1_000L
        const val DIRECT_READ_SETTLE_MS = 100L
        const val DIAGNOSTIC_SETTLE_TIMEOUT_MS = 1_000L
        const val DIAGNOSTIC_POLL_INTERVAL_MS = 25L
        const val MIN_POWER_DBM = 0
        const val MAX_POWER_DBM = 33
        const val META_APPROVED_REGION = "com.navrang.rfidscanner.SEUIC_APPROVED_REGION"
        /** Configured RF power for the scanner session; verified on open and restored on close. */
        const val META_VERIFY_POWER_DBM = "com.navrang.rfidscanner.SEUIC_VERIFY_POWER_DBM"
        const val META_TID_LENGTH_BYTES = "com.navrang.rfidscanner.SEUIC_TID_LENGTH_BYTES"
        const val META_INVENTORY_TIMEOUT_MS = "com.navrang.rfidscanner.SEUIC_INVENTORY_TIMEOUT_MS"
        const val META_BATCH_TALLY_ENABLED = "com.navrang.rfidscanner.SEUIC_BATCH_TALLY_ENABLED"
        const val SEUIC_SHARED_LIBRARY = "com.seuic.uhf"

        private fun loadConfig(context: Context): SeuicConfig {
            val applicationInfo = context.packageManager.getApplicationInfo(
                context.packageName,
                PackageManager.GET_META_DATA,
            )
            val metadata = applicationInfo.metaData
            return SeuicConfig(
                approvedRegion = metadata?.getString(META_APPROVED_REGION)?.trim().orEmpty(),
                powerDbm = metadata?.getInt(META_VERIFY_POWER_DBM, DEFAULT_SCAN_POWER_DBM)
                    ?: DEFAULT_SCAN_POWER_DBM,
                tidLengthBytes = metadata?.getInt(META_TID_LENGTH_BYTES, DEFAULT_TID_LENGTH_BYTES)
                    ?: DEFAULT_TID_LENGTH_BYTES,
                inventoryTimeoutMs = metadata?.getInt(
                    META_INVENTORY_TIMEOUT_MS,
                    DEFAULT_INVENTORY_TIMEOUT_MS,
                ) ?: DEFAULT_INVENTORY_TIMEOUT_MS,
                batchTallyEnabled = metadata?.getBoolean(META_BATCH_TALLY_ENABLED, false) ?: false,
            )
        }

        const val DEFAULT_SCAN_POWER_DBM = 33
        // Connected CRUISE2 OEM UHF Tool custom profile: P6 / S2 / target A.
        const val OEM_LINK_PROFILE = 6
        const val OEM_INVENTORY_SESSION = 2
        const val OEM_INVENTORY_TARGET = 0
        // OEM UHF Tool SEARCH profile (SearchActivity.onResume): P0 / S0. S0 tags re-answer
        // every round for nonstop RSSI; P0 is the most sensitive profile for distance finding.
        const val LOCATE_LINK_PROFILE = 0
        const val LOCATE_SESSION = 0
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
