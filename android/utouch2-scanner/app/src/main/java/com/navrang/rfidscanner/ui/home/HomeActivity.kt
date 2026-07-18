package com.navrang.rfidscanner.ui.home

import android.content.Intent
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityHomeBinding
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.login.LoginActivity
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.stock.AddStockActivity
import com.navrang.rfidscanner.ui.tally.TallyActivity
import com.navrang.rfidscanner.ui.verify.VerifyActivity
import kotlinx.coroutines.launch

class HomeActivity : AppCompatActivity() {
    private lateinit var binding: ActivityHomeBinding
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityHomeBinding.inflate(layoutInflater)
        setContentView(binding.root)
        val user = container.authRepository.currentUser
        binding.userName.text = user?.fullName ?: user?.username ?: "Scanner operator"
        binding.verifyButton.setOnClickListener { startActivity(Intent(this, VerifyActivity::class.java)) }
        binding.tallyButton.setOnClickListener { startActivity(Intent(this, TallyActivity::class.java)) }
        binding.addStockButton.setOnClickListener { startActivity(Intent(this, AddStockActivity::class.java)) }
        binding.logoutButton.setOnClickListener {
            lifecycleScope.launch {
                container.authRepository.logout()
                startActivity(Intent(this@HomeActivity, LoginActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    override fun onStart() {
        super.onStart()
        requireScannerSession()
    }
}
