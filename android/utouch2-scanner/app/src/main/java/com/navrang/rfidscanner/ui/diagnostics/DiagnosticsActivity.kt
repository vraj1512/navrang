package com.navrang.rfidscanner.ui.diagnostics

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.BuildConfig
import com.navrang.rfidscanner.R
import com.navrang.rfidscanner.databinding.ActivityDiagnosticsBinding
import com.navrang.rfidscanner.scanner.ScannerDiagnostics
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import com.navrang.rfidscanner.scanner.SeuicMisc
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.playRfidReadConfirmation
import com.navrang.rfidscanner.ui.showError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class DiagnosticsActivity : AppCompatActivity() {
    private lateinit var binding: ActivityDiagnosticsBinding
    private var scannerOwnerToken = 0L
    private var erpReady = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityDiagnosticsBinding.inflate(layoutInflater)
        setContentView(binding.root)
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        binding.backButton.setOnClickListener { returnHome() }
        binding.refreshButton.setOnClickListener { refresh() }
        binding.tidTestButton.setOnClickListener { runTidTest() }
    }

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        if (requireScannerSession()) refresh()
    }

    private fun refresh() {
        binding.refreshButton.busy(true)
        binding.summary.text = "Running checks…"
        lifecycleScope.launch {
            val erp = async { runCatching { container.authRepository.probe() } }
            val hardware = async(Dispatchers.IO) { runCatching { container.scanner.diagnostics(false) } }
            val erpResult = erp.await()
            erpReady = erpResult.isSuccess
            val hardwareResult = hardware.await()
            hardwareResult.onSuccess { render(it, erpReady) }
                .onFailure {
                    binding.summary.text = "RFID diagnostics failed"
                    binding.details.text = "ERP: ${if (erpResult.isSuccess) "connected" else "offline"}\nRFID: ${it.message}"
                    showError(it)
                }
            binding.refreshButton.busy(false)
        }
    }

    private fun render(value: ScannerDiagnostics, erpReady: Boolean) {
        val region = value.region ?: "NOT REPORTED"
        val approvedRegion = BuildConfig.SEUIC_APPROVED_REGION.trim()
        val regionConfirmed = approvedRegion.isNotBlank() &&
            value.region == approvedRegion && value.region != "FCC"
        val allReady = erpReady && value.available && value.sharedLibraryPresent && regionConfirmed
        binding.summary.text = if (allReady) "Core systems detected" else "Action required before production scanning"
        binding.summary.setTextColor(ContextCompat.getColor(this, if (allReady) R.color.signal_green else R.color.signal_red))
        binding.details.text = buildString {
            appendLine("ERP API       ${if (erpReady) "CONNECTED" else "OFFLINE"}")
            appendLine("API base      ${BuildConfig.API_BASE_URL}")
            appendLine("SEUIC library ${if (value.sharedLibraryPresent) "PRESENT" else "MISSING"}")
            appendLine("Radio session ${if (value.ready) "OPEN" else "CLOSED"}")
            appendLine("Firmware      ${value.firmwareVersion ?: "not reported"}")
            appendLine("Region        $region")
            appendLine("Approved      ${approvedRegion.ifBlank { "NOT CONFIGURED" }}")
            appendLine("Power         ${value.powerDbm?.let { "$it dBm" } ?: "not reported"}")
            appendLine("Module temp   ${value.temperatureC?.let { "%.1f °C".format(it) } ?: "not reported"}")
            appendLine("Gun battery   ${batteryLine()}")
            appendLine("Gun serial    ${SeuicMisc.serialNumber() ?: "not reported"}")
            appendLine("TID read      ${if (value.tidReadSupported) "SUPPORTED" else "UNAVAILABLE"}")
            append("Status        ${value.message}")
        }
    }

    private fun batteryLine(): String {
        // Grip pack first: it powers the UHF radio; the broadcast reflects the main pack.
        val grip = runCatching { SeuicMisc.gripBatteryPercent() }.getOrNull()
        val battery = registerReceiver(null, android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED))
            ?: return grip?.let { "$it% (grip)" } ?: "not reported"
        val level = battery.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1)
        val scale = battery.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, -1)
        if (level < 0 || scale <= 0) return "not reported"
        val percent = level * 100 / scale
        val status = battery.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1)
        val charging = status == android.os.BatteryManager.BATTERY_STATUS_CHARGING ||
            status == android.os.BatteryManager.BATTERY_STATUS_FULL
        // SEUIC docks can report nonsense levels (0%, 200%): trust the charge state, not the number.
        val main = when {
            charging && percent in 1..100 -> "$percent% (charging)"
            charging -> "on power"
            percent in 1..100 -> "$percent%"
            else -> "not reported"
        }
        return if (grip != null) "$grip% grip · $main main" else main
    }

    private fun runTidTest() {
        binding.tidTestButton.busy(true)
        binding.tidResult.text = "Opening radio and reading one isolated tag…"
        lifecycleScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.diagnostics(true)
                }
            }.onSuccess { value ->
                val test = value.tidTest
                binding.tidResult.text = if (test?.success == true) {
                    playRfidReadConfirmation()
                    "PASS\nEPC ${test.epc}\nTID ${test.tid}\nTID length ${test.byteLength} bytes"
                } else {
                    "FAILED\n${test?.message ?: value.message}"
                }
                binding.tidResult.setTextColor(ContextCompat.getColor(this@DiagnosticsActivity, if (test?.success == true) R.color.signal_green else R.color.signal_red))
                render(value, erpReady = erpReady)
            }.onFailure {
                binding.tidResult.text = "FAILED\n${it.message ?: "Tag read failed"}"
                binding.tidResult.setTextColor(ContextCompat.getColor(this@DiagnosticsActivity, R.color.signal_red))
                showError(it)
            }
            binding.tidTestButton.busy(false)
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            binding.triggerResult.text = "Detected keyCode=${event.keyCode}  scanCode=${event.scanCode}\nDevice ${event.deviceId}  repeat ${event.repeatCount}"
            binding.triggerResult.setTextColor(ContextCompat.getColor(this, R.color.signal_green))
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onPause() {
        val ownerToken = scannerOwnerToken
        container.scanner.disarm(ownerToken)
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop(ownerToken) }
            runCatching { container.scanner.close(ownerToken) }
        }
        super.onPause()
    }

}
