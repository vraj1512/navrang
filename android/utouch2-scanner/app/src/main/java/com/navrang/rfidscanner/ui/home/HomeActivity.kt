package com.navrang.rfidscanner.ui.home

import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityHomeBinding
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.login.LoginActivity
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.diagnostics.DiagnosticsActivity
import com.navrang.rfidscanner.ui.find.FindTagActivity
import com.navrang.rfidscanner.ui.tally.TallyActivity
import com.navrang.rfidscanner.ui.verify.VerifyActivity
import com.navrang.rfidscanner.ui.batch.VerifyBatchActivity
import com.navrang.rfidscanner.ui.location.NameLocationActivity
import com.navrang.rfidscanner.scanner.ScannerDiagnostics
import com.navrang.rfidscanner.scanner.SeuicMisc
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class HomeActivity : AppCompatActivity() {
    private lateinit var binding: ActivityHomeBinding
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityHomeBinding.inflate(layoutInflater)
        setContentView(binding.root)
        val user = container.authRepository.currentUser
        binding.userName.text = user?.fullName ?: user?.username ?: "Scanner operator"
        binding.verifyButton.setOnClickListener { startActivity(Intent(this, VerifyActivity::class.java)) }
        binding.verifyBatchButton.setOnClickListener { startActivity(Intent(this, VerifyBatchActivity::class.java)) }
        binding.nameLocationButton.setOnClickListener { startActivity(Intent(this, NameLocationActivity::class.java)) }
        binding.tallyButton.setOnClickListener { startActivity(Intent(this, TallyActivity::class.java)) }
        binding.findButton.setOnClickListener { startActivity(Intent(this, FindTagActivity::class.java)) }
        binding.diagnosticsButton.setOnClickListener { startActivity(Intent(this, DiagnosticsActivity::class.java)) }
        binding.logoutButton.setOnClickListener {
            lifecycleScope.launch {
                container.authRepository.logout()
                startActivity(Intent(this@HomeActivity, LoginActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    override fun onStart() {
        super.onStart()
        if (requireScannerSession()) refreshReadiness()
    }

    private fun refreshReadiness() {
        binding.erpStatus.text = "Checking…"
        binding.deviceStatus.text = "Checking…"
        refreshBattery()
        lifecycleScope.launch {
            runCatching { container.authRepository.probe() }
                .onSuccess { user ->
                    binding.erpStatus.text = "Connected"
                    binding.userName.text = user.fullName.ifBlank { user.username }
                }
                .onFailure { binding.erpStatus.text = "Offline" }
            runCatching { withContext(Dispatchers.IO) { container.scanner.diagnostics(testTid = false) } }
                .onSuccess { diagnostics -> binding.deviceStatus.text = diagnostics.homeStatusLabel() }
                .onFailure { binding.deviceStatus.text = "Unavailable" }
        }
    }

    /** Gun battery matters mid-tally: a dead gun at 4pm ruins the count. */
    private fun refreshBattery() {
        val battery = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return
        val level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        val status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val mainPct = if (level >= 0 && scale > 0) (level * 100 / scale).takeIf { it in 1..100 } else null
        lifecycleScope.launch {
            // The CRUISE2 grip pack powers the UHF radio; the main-pack broadcast can read 1%
            // while docked. miscservice reads the real grip gauge, so prefer it when present.
            val grip = withContext(Dispatchers.IO) { runCatching { SeuicMisc.gripBatteryPercent() }.getOrNull() }
            val pct = grip ?: mainPct
            binding.batteryStatus.text = when {
                pct != null && charging -> "$pct% · charging"
                pct != null -> "$pct%"
                charging -> "On power"
                else -> "—"
            }
            binding.batteryStatus.setTextColor(
                getColor(if (pct != null && pct <= 15 && !charging) com.navrang.rfidscanner.R.color.signal_red else com.navrang.rfidscanner.R.color.surface),
            )
        }
    }

}

internal fun ScannerDiagnostics.homeStatusLabel(): String = when {
    ready -> "Ready · ${region ?: "region?"}"
    available && sharedLibraryPresent && firmwareVersion != null && region != null ->
        "Detected · $region"
    else -> "Tap diagnostics"
}
