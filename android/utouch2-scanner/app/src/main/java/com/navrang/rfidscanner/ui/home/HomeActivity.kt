package com.navrang.rfidscanner.ui.home

import android.content.Intent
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
import com.navrang.rfidscanner.ui.stock.AddStockActivity
import com.navrang.rfidscanner.ui.stock.StockEntryPolicy
import com.navrang.rfidscanner.network.UserDto
import com.navrang.rfidscanner.scanner.ScannerDiagnostics
import android.view.View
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
        updateAddStockVisibility(user)
        binding.addStockButton.setOnClickListener { startActivity(Intent(this, AddStockActivity::class.java)) }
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
        lifecycleScope.launch {
            runCatching { container.authRepository.probe() }
                .onSuccess { user ->
                    binding.erpStatus.text = "Connected"
                    binding.userName.text = user.fullName.ifBlank { user.username }
                    updateAddStockVisibility(user)
                }
                .onFailure { binding.erpStatus.text = "Offline" }
            runCatching { withContext(Dispatchers.IO) { container.scanner.diagnostics(testTid = false) } }
                .onSuccess { diagnostics -> binding.deviceStatus.text = diagnostics.homeStatusLabel() }
                .onFailure { binding.deviceStatus.text = "Unavailable" }
        }
    }

    private fun updateAddStockVisibility(user: UserDto?) {
        binding.addStockButton.visibility = if (StockEntryPolicy.canAddStock(user)) View.VISIBLE else View.GONE
    }
}

internal fun ScannerDiagnostics.homeStatusLabel(): String = when {
    ready -> "Ready · ${region ?: "region?"}"
    available && sharedLibraryPresent && firmwareVersion != null && region != null ->
        "Detected · $region"
    else -> "Tap diagnostics"
}
