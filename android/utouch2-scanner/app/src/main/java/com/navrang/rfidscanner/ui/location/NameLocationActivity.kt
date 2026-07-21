package com.navrang.rfidscanner.ui.location

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityNameLocationBinding
import com.navrang.rfidscanner.scanner.RfidTagRead
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.isSeuicTriggerPress
import com.navrang.rfidscanner.ui.playRfidReadConfirmation
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.showError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class NameLocationActivity : AppCompatActivity() {
    private lateinit var binding: ActivityNameLocationBinding
    private var pendingReads: List<RfidTagRead> = emptyList()
    private var pendingLocationName: String? = null
    private var scannerOwnerToken = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityNameLocationBinding.inflate(layoutInflater)
        setContentView(binding.root)
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        binding.backButton.setOnClickListener { returnHome() }
        binding.scanButton.setOnClickListener {
            if (pendingReads.isEmpty()) scanLocation() else savePendingReads()
        }
    }

    private fun scanLocation() {
        val locationName = binding.locationName.text?.toString()?.trim().orEmpty()
        if (locationName.isEmpty()) {
            binding.status.text = "Enter a name such as Display Tray 1 or Ring Box 4."
            return
        }
        pendingLocationName = locationName
        binding.locationName.isEnabled = false
        binding.scanButton.busy(true)
        binding.status.text = "Reading every tag in this tray or box…"
        lifecycleScope.launch {
            runCatching {
                pendingReads = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanBatch(5_000)
                }
                require(pendingReads.isNotEmpty()) { "No RFID tags were read." }
                if (pendingReads.isNotEmpty() && pendingReads.any { it.tid.isNotBlank() }) playRfidReadConfirmation()
            }.onSuccess { savePendingReads() }.onFailure {
                pendingReads = emptyList()
                pendingLocationName = null
                binding.locationName.isEnabled = true
                binding.status.text = "Nothing was changed in ERP."
                binding.scanButton.busy(false)
                showError(it)
            }
        }
    }

    private fun savePendingReads() {
        if (pendingReads.isEmpty()) return
        val locationName = pendingLocationName ?: return
        binding.scanButton.busy(true)
        binding.scanButton.text = "Saving ${pendingReads.size} tag(s)…"
        lifecycleScope.launch {
            runCatching { container.stockOperationsRepository.assignLocation(locationName, pendingReads) }
                .onSuccess { result ->
                    pendingReads = emptyList()
                    pendingLocationName = null
                    binding.locationName.isEnabled = true
                    binding.assignedCount.text = result.assigned.size.toString()
                    binding.rejectedCount.text = result.rejected.size.toString()
                    binding.status.text = "${result.assigned.size} product(s) are now saved in ${result.locationName}."
                    binding.details.text = if (result.rejected.isEmpty()) {
                        result.assigned.joinToString("\n") { "#${it.tagNumber} · ${it.itemName}" }
                    } else {
                        buildString {
                            append("ASSIGNED\n")
                            result.assigned.forEach { append("#${it.tagNumber} · ${it.itemName}\n") }
                            append("\nREJECTED\n")
                            result.rejected.forEach { append("${it.tagNumber?.let { tag -> "#$tag" } ?: it.epc} · ${it.detail}\n") }
                        }.trim()
                    }
                    binding.scanButton.text = "Scan another tray or box"
                }.onFailure {
                    if (it is IllegalArgumentException) {
                        pendingReads = emptyList()
                        pendingLocationName = null
                        binding.locationName.isEnabled = true
                        binding.status.text = "Nothing was saved. Scan this tray or box again."
                        binding.scanButton.text = "Scan and name all products"
                    } else {
                        binding.status.text = "Save failed. The same ${pendingReads.size} reads are kept for a safe retry."
                        binding.scanButton.text = "Retry same ${pendingReads.size} tag(s)"
                    }
                    showError(it)
                }
            binding.scanButton.busy(false)
        }
    }

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun onPause() {
        super.onPause()
        val ownerToken = scannerOwnerToken
        container.scanner.disarm(ownerToken)
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop(ownerToken) }
            runCatching { container.scanner.close(ownerToken) }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        if (event.isSeuicTriggerPress() && binding.scanButton.isEnabled) {
            if (pendingReads.isEmpty()) scanLocation() else savePendingReads()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
}
