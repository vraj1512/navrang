package com.navrang.rfidscanner.ui.location

import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.data.LocationPreviewResult
import com.navrang.rfidscanner.databinding.ActivityNameLocationBinding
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
    private var pendingPreview: LocationPreviewResult? = null
    private var scannerOwnerToken = 0L
    private var isScanning = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityNameLocationBinding.inflate(layoutInflater)
        setContentView(binding.root)
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        binding.backButton.setOnClickListener { returnHome() }
        binding.scanButton.setOnClickListener {
            if (pendingPreview == null) scanLocation() else savePendingPreview()
        }
        binding.rescanButton.setOnClickListener { clearPreviewForRescan() }
    }

    private fun scanLocation() {
        val locationName = binding.locationName.text?.toString()?.trim().orEmpty()
        if (locationName.isEmpty()) {
            binding.status.text = "Enter a name such as Display Tray 1 or Ring Box 4."
            return
        }
        if (isScanning) return
        isScanning = true
        binding.locationName.isEnabled = false
        binding.scanButton.busy(true)
        binding.status.text = "Reading every tag in this tray or box…"
        lifecycleScope.launch {
            runCatching {
                val reads = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanBatch(5_000)
                }
                require(reads.isNotEmpty()) { "No RFID tags were read." }
                if (reads.any { it.tid.isNotBlank() }) playRfidReadConfirmation()
                container.stockOperationsRepository.previewLocation(locationName, reads)
            }.onSuccess(::renderPreview).onFailure {
                pendingPreview = null
                binding.locationName.isEnabled = true
                binding.status.text = "Nothing was changed in ERP."
                showError(it)
            }
            isScanning = false
            binding.scanButton.busy(false)
            pendingPreview?.let { binding.scanButton.isEnabled = it.items.isNotEmpty() }
        }
    }

    private fun renderPreview(preview: LocationPreviewResult) {
        pendingPreview = preview
        binding.assignedLabel.text = "READY TO SAVE"
        binding.assignedCount.text = preview.items.size.toString()
        binding.rejectedCount.text = preview.rejectedDetails.size.toString()
        binding.status.text = if (preview.items.isEmpty()) {
            "No verified products are ready. Nothing has been changed in ERP."
        } else {
            "Review ${preview.items.size} product(s) for ${preview.locationName}. Nothing is saved until you confirm."
        }
        binding.details.text = buildString {
            if (preview.items.isNotEmpty()) {
                append("READY TO SAVE\n")
                preview.items.forEach { append("#${it.tagNumber} · ${it.itemName}\n") }
            }
            if (preview.rejectedDetails.isNotEmpty()) {
                if (isNotEmpty()) append("\n")
                append("NOT READY / RESCAN\n")
                preview.rejectedDetails.forEach { append("$it\n") }
            }
        }.trim()
        binding.scanButton.text = if (preview.items.isEmpty()) {
            "No products ready"
        } else {
            "Confirm ${preview.items.size} product(s)"
        }
        binding.scanButton.isEnabled = preview.items.isNotEmpty()
        binding.rescanButton.visibility = View.VISIBLE
    }

    private fun savePendingPreview() {
        val preview = pendingPreview ?: return
        if (preview.reads.isEmpty()) return
        if (isScanning) return
        isScanning = true
        binding.scanButton.busy(true)
        binding.rescanButton.isEnabled = false
        binding.scanButton.text = "Saving ${preview.reads.size} tag(s)…"
        lifecycleScope.launch {
            runCatching {
                container.stockOperationsRepository.assignLocation(preview.locationName, preview.reads)
            }
                .onSuccess { result ->
                    pendingPreview = null
                    binding.locationName.isEnabled = true
                    binding.assignedLabel.text = "ASSIGNED"
                    binding.assignedCount.text = result.assigned.size.toString()
                    binding.rejectedCount.text = (
                        result.rejected.size + preview.rejectedDetails.size
                    ).toString()
                    binding.status.text = "${result.assigned.size} product(s) are now saved in ${result.locationName}."
                    binding.details.text = buildString {
                        if (result.assigned.isNotEmpty()) {
                            append("ASSIGNED\n")
                            result.assigned.forEach { append("#${it.tagNumber} · ${it.itemName}\n") }
                        }
                        val rejectedLines = buildList {
                            addAll(preview.rejectedDetails)
                            addAll(result.rejected.map {
                                "${it.tagNumber?.let { tag -> "#$tag" } ?: it.epc} · ${it.detail}"
                            })
                        }
                        if (rejectedLines.isNotEmpty()) {
                            if (isNotEmpty()) append("\n")
                            append("NOT ASSIGNED / RESCAN\n")
                            rejectedLines.forEach { append("$it\n") }
                        }
                    }.trim()
                    binding.scanButton.text = "Scan another tray or box"
                    binding.rescanButton.visibility = View.GONE
                }.onFailure {
                    binding.status.text = "Save failed. Review is kept; retry or scan again."
                    binding.scanButton.text = "Retry ${preview.reads.size} product(s)"
                    showError(it)
                }
            isScanning = false
            binding.scanButton.busy(false)
            binding.rescanButton.isEnabled = true
        }
    }

    private fun clearPreviewForRescan() {
        pendingPreview = null
        binding.locationName.isEnabled = true
        binding.assignedLabel.text = "READY TO SAVE"
        binding.assignedCount.text = "0"
        binding.rejectedCount.text = "0"
        binding.status.text = "Nothing was saved. Keep only this tray or box nearby, then scan again."
        binding.details.text = "Scanned products will appear here before anything is saved."
        binding.scanButton.text = "Scan and review products"
        binding.scanButton.isEnabled = true
        binding.rescanButton.visibility = View.GONE
    }

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun onPause() {
        super.onPause()
        if (isScanning) {
            container.scanner.requestStop()
        }
        val ownerToken = scannerOwnerToken
        container.scanner.disarm(ownerToken)
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop(ownerToken) }
            runCatching { container.scanner.close(ownerToken) }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        if (event.isSeuicTriggerPress() && !isScanning && binding.scanButton.isEnabled) {
            if (pendingPreview == null) scanLocation() else savePendingPreview()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
}
