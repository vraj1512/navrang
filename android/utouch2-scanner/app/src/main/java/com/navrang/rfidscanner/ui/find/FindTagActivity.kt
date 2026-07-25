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
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class FindTagActivity : AppCompatActivity() {
    private lateinit var binding: ActivityFindTagBinding
    private var allItems: List<StockItemDto> = emptyList()
    private var target: StockItemDto? = null
    private var locateJob: Job? = null
    private var scannerOwnerToken = 0L
    private var tone: ToneGenerator? = null
    private var lastCueAt = 0L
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
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        tone = ToneGenerator(AudioManager.STREAM_MUSIC, 75)
        binding.backButton.setOnClickListener { returnHome() }
        binding.searchButton.setOnClickListener { search(binding.searchInput.text?.toString().orEmpty()) }
        binding.searchInput.setOnEditorActionListener { _, _, _ ->
            search(binding.searchInput.text?.toString().orEmpty())
            true
        }
        binding.locateButton.setOnClickListener {
            if (locateJob?.isActive == true) stopLocating() else startLocating()
        }
        loadTaggedStock()
    }

    private fun loadTaggedStock() {
        binding.resultStatus.text = "Loading tagged stock…"
        lifecycleScope.launch {
            runCatching { container.stockRepository.findTagged().items }
                .onSuccess { items ->
                    allItems = items.filter { !it.rfidEpc.isNullOrBlank() }
                    renderCategories(allItems)
                    renderProducts(allItems)
                }
                .onFailure { binding.resultStatus.text = "Could not load tagged stock."; showError(it) }
        }
    }

    private fun search(query: String) {
        if (query.isBlank()) {
            renderProducts(allItems)
            return
        }
        binding.searchButton.busy(true)
        binding.resultStatus.text = "Searching ERP…"
        lifecycleScope.launch {
            runCatching { container.stockRepository.findTagged(search = query).items }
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
        copy.addView(TextView(this).apply { text = "#${item.tagNumber}  ·  ${item.huid ?: "No HUID"}\n${item.category}  ·  ${item.purity}  ·  ${"%.3f".format(item.netWeightGrams)} g"; setTextColor(color(R.color.muted)); textSize = 13f })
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
        binding.locatorPanel.visibility = View.VISIBLE
        binding.targetTitle.text = item.itemName
        binding.targetMeta.text = "Tag #${item.tagNumber}  ·  HUID ${item.huid ?: "—"}\n${item.category}  ·  ${item.purity}  ·  ${"%.3f".format(item.netWeightGrams)} g"
        binding.targetImage.load(item.thumbnailUrl ?: item.imageUrls.firstOrNull()) { crossfade(true) }
        binding.signalLabel.text = "READY"
        binding.rssiValue.text = "Move through the shop with the reader pointed ahead."
        binding.signalMeter.progress = 0
        binding.locateButton.text = "Start proximity search"
        binding.locatorPanel.requestFocus()
    }

    private fun startLocating() {
        val item = target ?: return
        val epc = item.rfidEpc ?: return
        binding.locateButton.text = "Stop proximity search"
        binding.signalLabel.text = "SEARCHING"
        locateJob = lifecycleScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                }
                while (isActive) {
                    val signal = withContext(Dispatchers.IO) { container.scanner.locate(epc, 300) }
                    renderSignal(signal)
                    if (signal == null) delay(120)
                }
            }.onFailure {
                if (isActive) {
                    binding.signalLabel.text = "NOT FOUND"
                    binding.rssiValue.text = "Keep moving and point the reader toward each display."
                    showError(it)
                }
            }
            binding.locateButton.text = "Start proximity search"
        }
    }

    private fun renderSignal(signal: TagSignal?) {
        if (signal == null) {
            binding.signalLabel.text = "NOT FOUND"
            binding.rssiValue.text = "Keep moving through the shop"
            binding.signalMeter.progress = 0
            return
        }
        val level = SignalLevel.from(signal.rssi)
        binding.signalLabel.text = level.label
        binding.rssiValue.text = "Signal ${signal.rssi} dBm"
        binding.signalMeter.progress = ((signal.rssi + 90) * 2).coerceIn(4, 100)
        val tint = color(level.color)
        binding.signalLabel.setTextColor(tint)
        binding.signalMeter.progressTintList = ColorStateList.valueOf(tint)
        val now = System.currentTimeMillis()
        if (now - lastCueAt >= level.cadenceMillis) {
            tone?.startTone(ToneGenerator.TONE_PROP_BEEP, level.toneMillis)
            if (level == SignalLevel.HOT && vibrator.hasVibrator()) {
                vibrator.vibrate(VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE))
            }
            lastCueAt = now
        }
    }

    private fun stopLocating() {
        locateJob?.cancel()
        locateJob = null
        tone?.stopTone()
        vibrator.cancel()
        binding.locateButton.text = "Start proximity search"
    }

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun onPause() {
        stopLocating()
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
        if (event.keyCode == 142) {
            if (event.isSeuicTriggerPress() && target != null && locateJob?.isActive != true) startLocating()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun color(id: Int) = ContextCompat.getColor(this, id)
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private enum class SignalLevel(val label: String, val color: Int, val cadenceMillis: Long, val toneMillis: Int) {
        COLD("COLD", R.color.signal_amber, 1_200, 70),
        WARMER("WARMER", R.color.gold, 650, 90),
        HOT("HOT", R.color.signal_green, 250, 120);

        companion object {
            fun from(rssi: Int): SignalLevel = when {
                rssi >= -48 -> HOT
                rssi >= -66 -> WARMER
                else -> COLD
            }
        }
    }
}
