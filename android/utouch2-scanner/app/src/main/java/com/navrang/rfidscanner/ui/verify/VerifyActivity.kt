package com.navrang.rfidscanner.ui.verify

import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.app.AlertDialog
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.core.widget.doAfterTextChanged
import coil.load
import com.navrang.rfidscanner.data.VerifyOutcome
import com.navrang.rfidscanner.databinding.ActivityVerifyBinding
import com.navrang.rfidscanner.domain.EpcCodec
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.ui.apiImageUrl
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.showError
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.isSeuicTriggerPress
import com.navrang.rfidscanner.ui.playRfidReadConfirmation
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class VerifyActivity : AppCompatActivity() {
    private lateinit var binding: ActivityVerifyBinding
    private var selectedTag: Long? = null
    private var scannerOwnerToken = 0L
    private var isScanning = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityVerifyBinding.inflate(layoutInflater)
        setContentView(binding.root)
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        binding.backButton.setOnClickListener { returnHome() }
        binding.tagNumber.doAfterTextChanged {
            selectedTag = null
            binding.scanButton.isEnabled = false
        }
        binding.loadButton.setOnClickListener { loadItem() }
        binding.scanButton.setOnClickListener { scanAndVerify() }
        intent.getLongExtra(EXTRA_TAG_NUMBER, -1).takeIf { it >= 0 }?.let {
            binding.tagNumber.setText(it.toString())
            loadItem()
        }
    }

    private fun loadItem() {
        selectedTag = null
        binding.scanButton.isEnabled = false
        val query = binding.tagNumber.text?.toString()?.trim().orEmpty()
        if (query.isBlank()) { binding.result.text = "Enter a tag number or HUID."; return }
        binding.loadButton.busy(true)
        lifecycleScope.launch {
            runCatching { container.rfidRepository.search(query) }
                .onSuccess { items ->
                    when {
                        items.isEmpty() -> binding.result.text = "No ERP product matches $query."
                        items.size == 1 -> selectItem(items.single())
                        else -> AlertDialog.Builder(this@VerifyActivity)
                            .setTitle("Choose product")
                            .setItems(items.map { "#${it.tagNumber} · ${it.itemName} · ${it.huid ?: "No HUID"}" }.toTypedArray()) { _, index -> selectItem(items[index]) }
                            .setNegativeButton("Cancel", null)
                            .show()
                    }
                }
                .onFailure { showError(it) }
            binding.loadButton.busy(false)
        }
    }

    private fun selectItem(item: StockItemDto) {
        binding.tagNumber.setText(item.tagNumber.toString())
        selectedTag = item.tagNumber
        binding.itemImage.visibility = View.VISIBLE
        binding.itemImage.load(apiImageUrl(item.thumbnailUrl ?: item.imageUrls.firstOrNull())) { crossfade(true) }
        binding.itemSummary.text = "#${item.tagNumber}  ·  ${item.itemName}\n${item.metal} ${item.purity}  ·  ${item.category}  ·  ${"%.3f".format(item.netWeightGrams)} g\nHUID ${item.huid ?: "—"}\nExpected EPC ${EpcCodec.forTag(item.tagNumber)}"
        val businessEligible = item.status !in setOf("sold", "melted") && item.invoiceId == null
        val alreadyComplete = item.tagWorkflowState == "attached_tallied"
            || (item.tagWorkflowState == null && !item.rfidEpc.isNullOrBlank() && !item.rfidTid.isNullOrBlank())
        val printerReady = item.tagWorkflowState == "tag_printed" || !item.tagWorkflowRequired
        binding.scanButton.isEnabled = businessEligible && printerReady && !alreadyComplete
        binding.result.text = when {
            alreadyComplete -> "ATTACHED AND TALLIED\nThis product and RFID chip are already linked in ERP."
            !businessEligible -> "This item is not eligible for RFID verification."
            !printerReady -> "ERP has not confirmed tag printing yet. Refresh after the label prints."
            else -> "Stick the printed tag on this exact product. Keep every other tag away from the reader."
        }
    }

    private fun scanAndVerify() {
        val tag = selectedTag ?: return
        if (isScanning) return
        isScanning = true
        binding.scanButton.busy(true)
        binding.result.text = "Reading EPC and TID…"
        lifecycleScope.launch {
            var verified = false
            runCatching {
                binding.result.text = "Confirm the tag is physically attached to the product before scanning."
                val read = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanSingle()
                }
                if (read.epc.isNotBlank() && read.tid.isNotBlank()) playRfidReadConfirmation()
                binding.result.text = "Read ${read.epc}\nCertifying with server…"
                container.rfidRepository.verify(tag, read.epc, read.tid)
            }.onSuccess { outcome ->
                when (outcome) {
                    is VerifyOutcome.Verified -> {
                        verified = true
                        binding.result.text = "ATTACHED AND TALLIED\nTag #${outcome.item.tagNumber}\nProduct and chip updated in ERP${if (outcome.reconciled) "\nConfirmed after network reconciliation" else ""}"
                        binding.scanButton.isEnabled = false
                    }
                    is VerifyOutcome.Rejected -> binding.result.text = outcome.reason
                }
            }.onFailure { binding.result.text = "RFID was not saved."; showError(it) }
            if (!verified) {
                isScanning = false
                binding.scanButton.busy(false)
            }
        }
    }

    override fun onPause() {
        super.onPause()
        isScanning = false
        val ownerToken = scannerOwnerToken
        container.scanner.disarm(ownerToken)
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop(ownerToken) }
            runCatching { container.scanner.close(ownerToken) }
        }
    }

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        if (event.isSeuicTriggerPress() && !isScanning && binding.scanButton.isEnabled && selectedTag != null) {
            scanAndVerify()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    companion object { const val EXTRA_TAG_NUMBER = "tag_number" }
}
