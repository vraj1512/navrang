package com.navrang.rfidscanner.ui.find

import android.content.res.ColorStateList
import android.graphics.Typeface
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.setPadding
import androidx.lifecycle.lifecycleScope
import coil.load
import com.navrang.rfidscanner.R
import com.navrang.rfidscanner.databinding.ActivityFindTagBinding
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import com.navrang.rfidscanner.scanner.TagSignal
import com.navrang.rfidscanner.ui.apiImageUrl
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.isSeuicTriggerPress
import com.navrang.rfidscanner.ui.showError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.roundToInt

class FindTagActivity : AppCompatActivity() {
    private lateinit var binding: ActivityFindTagBinding
    private var allItems: List<StockItemDto> = emptyList()
    private var target: StockItemDto? = null
    private var locateJob: Job? = null
    private var scannerOwnerToken = 0L
    private var isLocating = false
    private var tone: ToneGenerator? = null
    private var lastCueAt = 0L
    private val directionTracker = DirectionalSignalTracker()
    private lateinit var headingProvider: DeviceHeadingProvider
    private var currentHeadingDegrees: Float? = null
    private var directionSensorAvailable = false

    // Exponential moving average for signal smoothing — removes jitter like AirTag
    private var smoothedRssi: Double? = null
    private val SMOOTH_ALPHA = 0.25

    private val vibrator: Vibrator by lazy {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSystemService(VibratorManager::class.java).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(VIBRATOR_SERVICE) as Vibrator
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityFindTagBinding.inflate(layoutInflater)
        setContentView(binding.root)
        headingProvider = DeviceHeadingProvider(this, ::onHeadingChanged)
        onBackPressedDispatcher.addCallback(this) {
            stopLocating()
            returnHome()
        }
        tone = ToneGenerator(AudioManager.STREAM_MUSIC, 80)
        binding.backButton.setOnClickListener {
            stopLocating()
            returnHome()
        }
        binding.searchButton.setOnClickListener { search(binding.searchInput.text?.toString().orEmpty()) }
        binding.searchInput.setOnEditorActionListener { _, _, _ ->
            search(binding.searchInput.text?.toString().orEmpty())
            true
        }
        binding.locateButton.setOnClickListener { toggleLocating() }
        binding.changeTargetButton.setOnClickListener { clearTarget() }
        loadTaggedStock()
    }

    private fun loadTaggedStock() {
        binding.resultStatus.text = "Loading tagged stock…"
        lifecycleScope.launch {
            runCatching { container.stockRepository.loadAllTagged() }
                .onSuccess { items ->
                    allItems = items.filter { !it.rfidEpc.isNullOrBlank() }
                    renderCategories(allItems)
                    renderProducts(allItems)
                }
                .onFailure { binding.resultStatus.text = "Could not load tagged stock."; showError(it) }
        }
    }

    private fun search(query: String) {
        if (query.isBlank()) { renderProducts(allItems); return }
        binding.searchButton.busy(true)
        binding.resultStatus.text = "Searching ERP…"
        lifecycleScope.launch {
            runCatching { container.stockRepository.loadAllTagged(search = query) }
                .onSuccess(::renderProducts)
                .onFailure { binding.resultStatus.text = "Search failed."; showError(it) }
            binding.searchButton.busy(false)
        }
    }

    private fun renderCategories(items: List<StockItemDto>) {
        binding.categoryContainer.removeAllViews()
        val categories = listOf("All") + items.map { it.category }.filter(String::isNotBlank).distinct().sorted()
        categories.forEach { category ->
            val button = Button(this).apply {
                text = category
                isAllCaps = false
                minHeight = dp(52)
                setTextColor(ContextCompat.getColor(context, R.color.maroon))
                backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(context, R.color.surface))
                setOnClickListener {
                    renderProducts(if (category == "All") allItems else allItems.filter { it.category == category })
                }
            }
            binding.categoryContainer.addView(button, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(52)).apply { marginEnd = dp(8) })
        }
    }

    private fun renderProducts(items: List<StockItemDto>) {
        binding.productContainer.removeAllViews()
        binding.resultStatus.text = when {
            items.isEmpty() -> "No attached RFID products match this search."
            items.size == 1 -> "1 tagged product"
            else -> "${items.size} tagged products"
        }
        items.forEach { item -> binding.productContainer.addView(productRow(item)) }
    }

    private fun productRow(item: StockItemDto): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10))
            setBackgroundResource(R.drawable.bg_surface)
        }
        val image = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(ContextCompat.getColor(context, R.color.surface_alt))
            contentDescription = "${item.itemName} product image"
            load(apiImageUrl(item.thumbnailUrl ?: item.imageUrls.firstOrNull())) { crossfade(true) }
        }
        row.addView(image, LinearLayout.LayoutParams(dp(74), dp(74)))
        val copy = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, dp(8), 0) }
        copy.addView(TextView(this).apply { text = item.itemName; setTextColor(color(R.color.charcoal)); textSize = 16f; setTypeface(typeface, Typeface.BOLD) })
        copy.addView(TextView(this).apply {
            text = "#${item.tagNumber}  ·  ${item.huid ?: "No HUID"}\n${item.category}  ·  ${item.purity}  ·  ${"%.3f".format(item.netWeightGrams)} g"
            setTextColor(color(R.color.muted)); textSize = 13f
        })
        row.addView(copy, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(Button(this).apply {
            text = "Find"
            isAllCaps = false
            minWidth = dp(70)
            minHeight = dp(52)
            setTextColor(color(R.color.surface))
            backgroundTintList = ColorStateList.valueOf(color(R.color.maroon))
            setOnClickListener { selectTarget(item) }
        }, LinearLayout.LayoutParams(dp(76), dp(52)))
        return row.apply { layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) } }
    }

    private fun selectTarget(item: StockItemDto) {
        stopLocating()
        target = item
        smoothedRssi = null
        directionTracker.clear()
        binding.searchPanel.visibility = View.GONE
        binding.locatorPanel.visibility = View.VISIBLE
        binding.targetTitle.text = item.itemName
        binding.targetMeta.text = "Tag #${item.tagNumber}  ·  HUID ${item.huid ?: "—"}\n${item.category}  ·  ${item.purity}  ·  ${"%.3f".format(item.netWeightGrams)} g"
        binding.targetImage.load(apiImageUrl(item.thumbnailUrl ?: item.imageUrls.firstOrNull())) { crossfade(true) }
        renderSignal(null)
        binding.locateButton.text = "Start searching"
        binding.locatorPanel.requestFocus()
    }

    private fun clearTarget() {
        stopLocating()
        target = null
        smoothedRssi = null
        directionTracker.clear()
        binding.locatorPanel.visibility = View.GONE
        binding.searchPanel.visibility = View.VISIBLE
    }

    private fun toggleLocating() {
        if (isLocating) stopLocating() else startLocating()
    }

    private fun startLocating() {
        val item = target ?: return
        val epc = item.rfidEpc ?: return
        if (isLocating) return
        isLocating = true
        smoothedRssi = null
        directionTracker.clear()
        lastCueAt = 0L
        binding.locateButton.text = "Stop searching"
        binding.signalLabel.text = "SCANNING"
        binding.signalLabel.setTextColor(color(R.color.muted))
        binding.rssiValue.text = "Searching for a fresh tag signal"
        renderDirectionIndicator()

        locateJob = lifecycleScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                }
                container.scanner.locateContinuous(epc) { signal ->
                    if (!isActive) return@locateContinuous
                    runOnUiThread { onSignalUpdate(signal) }
                }
            }.onFailure { error ->
                if (isActive) {
                    runOnUiThread {
                        binding.signalLabel.text = "ERROR"
                        binding.signalLabel.setTextColor(color(R.color.signal_red))
                        binding.rssiValue.text = error.message ?: "Scanner error"
                    }
                    showError(error)
                }
            }
            runOnUiThread {
                isLocating = false
                binding.locateButton.text = "Start searching"
                tone?.stopTone()
            }
        }
    }

    private fun onSignalUpdate(signal: TagSignal?) {
        if (!isLocating) return
        if (signal != null) {
            currentHeadingDegrees?.let { heading ->
                directionTracker.observe(heading, signal.rssi, signal.observedAtMillis)
            }
        }
        if (signal == null) {
            // Tag not seen this cycle — fade smoothed value toward null slowly
            val current = smoothedRssi
            if (current != null) {
                smoothedRssi = current - 3.0  // drift down 3dBm per cycle when not seen
                if (smoothedRssi!! < -95) smoothedRssi = null
            }
        } else {
            smoothedRssi = if (smoothedRssi == null) {
                signal.rssi.toDouble()
            } else {
                SMOOTH_ALPHA * signal.rssi + (1 - SMOOTH_ALPHA) * smoothedRssi!!
            }
        }
        renderSignal(smoothedRssi?.roundToInt()?.let { TagSignal(signal?.epc ?: "", it, System.currentTimeMillis()) })
    }

    private fun renderSignal(signal: TagSignal?) {
        if (signal == null || smoothedRssi == null) {
            binding.signalLabel.text = if (isLocating) "SCANNING" else "READY"
            binding.signalLabel.setTextColor(color(R.color.muted))
            binding.rssiValue.text = if (isLocating) "Searching for a fresh tag signal" else "Signal guidance ready"
            binding.signalMeter.progress = 0
            binding.signalMeter.progressTintList = ColorStateList.valueOf(color(R.color.muted))
            renderDirectionIndicator()
            return
        }
        val rssi = smoothedRssi!!.roundToInt()
        val level = SignalLevel.from(rssi)
        val progress = ((rssi + 90) * 2).coerceIn(4, 100)
        binding.signalLabel.text = level.label
        binding.signalLabel.setTextColor(color(level.color))
        binding.signalMeter.progress = progress
        binding.signalMeter.progressTintList = ColorStateList.valueOf(color(level.color))
        binding.rssiValue.text = level.hint
        renderDirectionIndicator(level)

        val now = System.currentTimeMillis()
        if (now - lastCueAt >= level.cadenceMillis) {
            lastCueAt = now
            tone?.startTone(ToneGenerator.TONE_PROP_BEEP, level.toneMillis)
            if (level.vibrate && vibrator.hasVibrator()) {
                vibrator.vibrate(VibrationEffect.createOneShot(level.vibrateDurationMs, VibrationEffect.DEFAULT_AMPLITUDE))
            }
        }
    }

    private fun stopLocating() {
        if (!isLocating && locateJob == null) return
        isLocating = false
        container.scanner.requestStop()
        locateJob?.cancel()
        locateJob = null
        tone?.stopTone()
        runCatching { vibrator.cancel() }
        binding.locateButton.text = "Start searching"
        renderDirectionIndicator()
    }

    private fun onHeadingChanged(headingDegrees: Float) {
        currentHeadingDegrees = headingDegrees
        if (target != null) renderDirectionIndicator()
    }

    private fun renderDirectionIndicator(level: SignalLevel? = smoothedRssi?.roundToInt()?.let(SignalLevel::from)) {
        if (!directionSensorAvailable) {
            binding.directionArrow.alpha = 0.22f
            binding.directionArrow.rotation = 0f
            binding.directionArrow.imageTintList = ColorStateList.valueOf(color(R.color.muted))
            binding.directionStatus.text = "SIGNAL ONLY"
            binding.directionStatus.setTextColor(color(R.color.muted))
            binding.turnValue.text = "—"
            binding.directionArrow.contentDescription = "Direction sensor unavailable"
            return
        }
        if (!isLocating) {
            binding.directionArrow.alpha = 0.28f
            binding.directionArrow.rotation = 0f
            binding.directionArrow.imageTintList = ColorStateList.valueOf(color(R.color.maroon))
            binding.directionStatus.text = "READY"
            binding.directionStatus.setTextColor(color(R.color.muted))
            binding.turnValue.text = "—"
            binding.directionArrow.contentDescription = "Direction guidance ready"
            return
        }

        val heading = currentHeadingDegrees
        val estimate = heading?.let { directionTracker.estimate(it, System.currentTimeMillis()) }
        if (estimate == null) {
            binding.directionArrow.alpha = 0.32f
            binding.directionArrow.rotation = 0f
            binding.directionArrow.imageTintList = ColorStateList.valueOf(color(R.color.signal_amber))
            binding.directionStatus.text = "BUILDING DIRECTION"
            binding.directionStatus.setTextColor(color(R.color.signal_amber))
            binding.turnValue.text = "SWEEP"
            binding.directionArrow.contentDescription = "Direction is being measured"
            return
        }

        val desiredRotation = estimate.turnDegrees
        val currentRotation = binding.directionArrow.rotation
        binding.directionArrow.rotation = currentRotation + DirectionalSignalTracker.shortestTurn(
            currentRotation,
            desiredRotation,
        )
        val absoluteTurn = abs(estimate.turnDegrees).roundToInt()
        val directionText = when {
            absoluteTurn <= AHEAD_TOLERANCE_DEGREES -> "AHEAD"
            estimate.turnDegrees > 0f -> "$absoluteTurn° RIGHT"
            else -> "$absoluteTurn° LEFT"
        }
        val locked = estimate.confidence >= DIRECTION_LOCK_CONFIDENCE
        val directionColor = level?.color ?: R.color.gold
        binding.directionArrow.alpha = if (locked) 1f else 0.72f
        binding.directionArrow.imageTintList = ColorStateList.valueOf(color(directionColor))
        binding.directionStatus.text = if (locked) "DIRECTION LOCKED" else "REFINING DIRECTION"
        binding.directionStatus.setTextColor(color(directionColor))
        binding.turnValue.text = directionText
        binding.directionArrow.contentDescription = "Tag direction: $directionText"
    }

    override fun onStart() {
        super.onStart()
        directionSensorAvailable = headingProvider.start()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun onPause() {
        stopLocating()
        isLocating = false
        headingProvider.stop()
        directionSensorAvailable = false
        currentHeadingDegrees = null
        val ownerToken = scannerOwnerToken
        container.scanner.disarm(ownerToken)
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop(ownerToken) }
            runCatching { container.scanner.close(ownerToken) }
        }
        super.onPause()
    }

    override fun onDestroy() {
        headingProvider.stop()
        tone?.release()
        tone = null
        super.onDestroy()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        if (event.isSeuicTriggerPress() && target != null) {
            toggleLocating()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun color(id: Int) = ContextCompat.getColor(this, id)
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private companion object {
        const val AHEAD_TOLERANCE_DEGREES = 12
        const val DIRECTION_LOCK_CONFIDENCE = 0.45f
    }

    private enum class SignalLevel(
        val label: String,
        val hint: String,
        val color: Int,
        val cadenceMillis: Long,
        val toneMillis: Int,
        val vibrate: Boolean = false,
        val vibrateDurationMs: Long = 0L,
    ) {
        COLD(
            "COLD",
            "Keep moving — you're far away.",
            R.color.signal_amber,
            1_200, 80,
        ),
        WARMER(
            "WARMER",
            "Getting closer — slow down and sweep.",
            R.color.gold,
            600, 100,
        ),
        HOT(
            "HOT",
            "Very close — check nearby items.",
            R.color.signal_green,
            250, 120,
            vibrate = true, vibrateDurationMs = 60,
        ),
        FOUND(
            "FOUND",
            "Tag is right here!",
            R.color.signal_green,
            150, 140,
            vibrate = true, vibrateDurationMs = 100,
        );

        companion object {
            fun from(rssi: Int): SignalLevel = when {
                rssi >= -38 -> FOUND
                rssi >= -52 -> HOT
                rssi >= -66 -> WARMER
                else -> COLD
            }
        }
    }
}
