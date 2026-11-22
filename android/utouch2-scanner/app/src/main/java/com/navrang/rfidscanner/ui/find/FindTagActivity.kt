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
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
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
import kotlin.math.roundToInt

class FindTagActivity : AppCompatActivity() {
    private lateinit var binding: ActivityFindTagBinding
    private var target: StockItemDto? = null
    private var locateJob: Job? = null
    private var scannerOwnerToken = 0L
    private var isLocating = false
    private var tone: ToneGenerator? = null
    private var toneVolume = -1
    private var lastCueAt = 0L
    private val trendTracker = RssiTrendTracker()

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
        onBackPressedDispatcher.addCallback(this) {
            stopLocating()
            returnHome()
        }
        tone = ToneGenerator(AudioManager.STREAM_MUSIC, 60)
        toneVolume = 60
        binding.backButton.setOnClickListener {
            stopLocating()
            returnHome()
        }
        binding.searchButton.setOnClickListener { search(binding.searchInput.text?.toString().orEmpty()) }
        // This gun's IME delivers only ACTION_DOWN to editor listeners (traced on device);
        // accept IME_ACTION_SEARCH/DONE/GO or a raw Enter DOWN, and swallow the matching UP.
        binding.searchInput.setOnEditorActionListener { _, actionId, event ->
            val enterDown = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
            val enterUp = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_UP
            if (actionId == EditorInfo.IME_ACTION_SEARCH || actionId == EditorInfo.IME_ACTION_DONE ||
                actionId == EditorInfo.IME_ACTION_GO || enterDown
            ) {
                binding.searchInput.post { search(binding.searchInput.text?.toString().orEmpty()) }
                true
            } else {
                enterUp
            }
        }
        binding.locateButton.setOnClickListener { toggleLocating() }
        binding.changeTargetButton.setOnClickListener { clearTarget() }
        binding.resultStatus.text = "Enter a tag number, HUID, or name"
        intent.getLongExtra(EXTRA_TAG_NUMBER, -1L).takeIf { it >= 0 }?.let { tagNumber ->
            binding.resultStatus.text = "Loading tag #$tagNumber…"
            lifecycleScope.launch {
                runCatching { container.rfidRepository.search(tagNumber.toString()) }
                    .onSuccess { items ->
                        val match = items.firstOrNull { it.tagNumber == tagNumber } ?: items.firstOrNull()
                        if (match != null) {
                            selectTarget(match)
                            if (intent.getBooleanExtra(EXTRA_AUTO_START, false)) startLocating()
                        } else {
                            binding.resultStatus.text = "Tag #$tagNumber not found. Search manually"
                        }
                    }
                    .onFailure {
                        binding.resultStatus.text = "Could not load tag #$tagNumber. Search manually"
                        showError(it)
                    }
            }
        }
    }

    companion object {
        const val EXTRA_TAG_NUMBER = "find_tag_number"
        const val EXTRA_AUTO_START = "find_auto_start"
    }

    private fun search(query: String) {
        hideKeyboard()
        if (query.isBlank()) {
            binding.productContainer.removeAllViews()
            binding.resultStatus.text = "Enter a tag number, HUID, or name"
            return
        }
        binding.searchButton.busy(true)
        binding.resultStatus.text = "Searching ERP…"
        lifecycleScope.launch {
            runCatching { container.rfidRepository.search(query) }
                .onSuccess { items ->
                    val matches = items.take(20)
                    renderProducts(matches)
                    if (matches.size == 1) selectTarget(matches.single())
                }
                .onFailure { binding.resultStatus.text = "Search failed"; showError(it) }
            binding.searchButton.busy(false)
        }
    }

    private fun renderProducts(items: List<StockItemDto>) {
        binding.productContainer.removeAllViews()
        binding.resultStatus.text = when {
            items.isEmpty() -> "No product matched. Check the tag number"
            items.size == 1 -> "1 tagged product"
            else -> "${items.size} tagged products"
        }
        items.take(20).forEach { item -> binding.productContainer.addView(productRow(item)) }
    }

    private fun productRow(item: StockItemDto): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10))
            setBackgroundResource(R.drawable.bg_surface)
        }
        val image = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            setBackgroundColor(ContextCompat.getColor(context, R.color.surface_alt))
            contentDescription = "${item.itemName} product image"
            load(apiImageUrl(item.thumbnailUrl ?: item.imageUrls.firstOrNull())) {
                crossfade(true)
                error(R.color.surface_alt)
            }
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
        hideKeyboard()
        target = item
        smoothedRssi = null
        binding.searchPanel.visibility = View.GONE
        binding.locatorPanel.visibility = View.VISIBLE
        binding.targetTitle.text = item.itemName
        binding.targetMeta.text = "Tag #${item.tagNumber}  ·  HUID ${item.huid ?: "—"}\n${item.category}  ·  ${item.purity}  ·  ${"%.3f".format(item.netWeightGrams)} g"
        val targetImageUrl = apiImageUrl(item.thumbnailUrl ?: item.imageUrls.firstOrNull())
        if (targetImageUrl != null) {
            binding.targetImage.load(targetImageUrl) {
                crossfade(true)
                error(R.color.surface_alt)
            }
        } else {
            binding.targetImage.setImageResource(0)
        }
        renderSignal(null)
        binding.locateButton.text = "Start searching"
        binding.locatorPanel.requestFocus()
    }

    private fun clearTarget() {
        stopLocating()
        target = null
        smoothedRssi = null
        binding.signalDbm.visibility = View.GONE
        binding.locatorPanel.visibility = View.GONE
        binding.searchPanel.visibility = View.VISIBLE
    }

    private fun toggleLocating() {
        if (isLocating) stopLocating() else startLocating()
    }

    private fun startLocating() {
        val item = target ?: return
        val epc = item.rfidEpc
        if (epc.isNullOrBlank()) {
            // Dead-button fix: say why instead of silently doing nothing.
            binding.signalLabel.text = "No RFID tag"
            binding.signalLabel.setTextColor(color(R.color.signal_red))
            binding.rssiValue.text = "Tag #${item.tagNumber} has no EPC in the ERP. Attach a tag first"
            return
        }
        if (isLocating) return
        isLocating = true
        smoothedRssi = null
        lastCueAt = 0L
        trendTracker.reset()
        // The hunt can take minutes of sweeping shelves; never let the screen sleep mid-find.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        binding.locateButton.text = "Stop searching"
        binding.signalLabel.text = "Searching…"
        binding.signalLabel.setTextColor(color(R.color.muted))
        binding.signalDbm.visibility = View.GONE
        binding.rssiValue.text = "Sweep nearby boxes. Faster beeps mean you are closer"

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
                        binding.signalLabel.text = "Error"
                        binding.signalLabel.setTextColor(color(R.color.signal_red))
                        binding.rssiValue.text = "${error.message ?: "Scanner error"}. Tap Start searching to retry"
                    }
                    showError(error)
                }
            }
            runOnUiThread {
                isLocating = false
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                binding.locateButton.text = "Start searching"
                tone?.stopTone()
            }
        }
    }

    private fun onSignalUpdate(signal: TagSignal?) {
        if (!isLocating) return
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
            binding.signalLabel.text = if (isLocating) "Searching…" else "Ready"
            binding.signalLabel.setTextColor(color(R.color.muted))
            binding.rssiValue.text = if (isLocating) {
                "Sweep nearby boxes. Faster beeps mean you are closer"
            } else {
                "Pull the trigger or tap Start searching"
            }
            binding.signalMeter.progress = 0
            binding.signalMeter.progressTintList = ColorStateList.valueOf(color(R.color.muted))
            binding.signalDbm.visibility = View.GONE
            return
        }
        val rssi = smoothedRssi!!.roundToInt()
        val level = SignalLevel.from(rssi)
        val progress = ((rssi + 90) * 2).coerceIn(4, 100)
        // Honest arrow: RSSI carries no direction, only strength. Rising vs ~1s ago means
        // walking toward the tag; falling means walking away. Never a spatial arrow.
        val trend = trendTracker.observe(System.currentTimeMillis(), smoothedRssi!!)
        val arrow = when (trend) {
            RssiTrendTracker.Trend.CLOSER -> "↑ "
            RssiTrendTracker.Trend.FARTHER -> "↓ "
            RssiTrendTracker.Trend.STEADY -> ""
        }
        binding.signalLabel.text = arrow + level.label
        binding.signalLabel.setTextColor(
            color(
                when (trend) {
                    RssiTrendTracker.Trend.CLOSER -> R.color.signal_green
                    RssiTrendTracker.Trend.FARTHER -> R.color.signal_amber
                    RssiTrendTracker.Trend.STEADY -> level.color
                },
            ),
        )
        binding.signalMeter.progress = progress
        binding.signalMeter.progressTintList = ColorStateList.valueOf(color(level.color))
        binding.signalDbm.visibility = View.VISIBLE
        binding.signalDbm.text = "$rssi dBm"
        binding.rssiValue.text = level.hint

        val now = System.currentTimeMillis()
        if (now - lastCueAt >= level.cadenceMillis) {
            lastCueAt = now
            // OEM UHF Tool scales beep loudness with RSSI: a far tag whispers, the box in
            // front of you is loud. With nonstop S0 inventory the FOUND cadence is 150ms,
            // so full-volume beeps back-to-back are unbearable. Recreate only when the
            // volume step changes (ToneGenerator volume is fixed at construction).
            val volume = ((rssi + 85) * 2).coerceIn(15, 70)
            if (volume != toneVolume) {
                runCatching { tone?.release() }
                tone = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, volume) }.getOrNull()
                toneVolume = volume
            }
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
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        binding.locateButton.text = "Start searching"
    }

    private fun hideKeyboard() {
        val imm = getSystemService(InputMethodManager::class.java)
        imm?.hideSoftInputFromWindow(binding.root.windowToken, 0)
        binding.searchInput.clearFocus()
    }

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun onPause() {
        stopLocating()
        isLocating = false
        val ownerToken = scannerOwnerToken
        container.scanner.disarm(ownerToken)
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop(ownerToken) }
            runCatching { container.scanner.close(ownerToken) }
        }
        super.onPause()
    }

    override fun onDestroy() {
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
            "Wrong stack. Move to the next box",
            R.color.signal_amber,
            1_200, 80,
        ),
        WARMER(
            "WARMER",
            "This stack. Open nearby boxes",
            R.color.gold,
            600, 100,
        ),
        HOT(
            "HOT",
            "Open this box",
            R.color.signal_green,
            250, 120,
            vibrate = true, vibrateDurationMs = 60,
        ),
        FOUND(
            "FOUND",
            "In this box. Take it out",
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
