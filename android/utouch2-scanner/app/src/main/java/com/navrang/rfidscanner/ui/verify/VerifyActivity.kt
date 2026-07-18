package com.navrang.rfidscanner.ui.verify

import android.os.Bundle
import android.view.KeyEvent
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.core.widget.doAfterTextChanged
import com.navrang.rfidscanner.data.VerifyOutcome
import com.navrang.rfidscanner.databinding.ActivityVerifyBinding
import com.navrang.rfidscanner.domain.EpcCodec
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.showError
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class VerifyActivity : AppCompatActivity() {
    private lateinit var binding: ActivityVerifyBinding
    private var selectedTag: Long? = null
    private var scannerOwnerToken = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityVerifyBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.backButton.setOnClickListener { finish() }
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
        val tag = binding.tagNumber.text?.toString()?.toLongOrNull()
        if (tag == null) { binding.result.text = "Enter a valid tag number."; return }
        binding.loadButton.busy(true)
        lifecycleScope.launch {
            runCatching { container.rfidRepository.load(tag) }
                .onSuccess { item ->
                    if (binding.tagNumber.text?.toString()?.toLongOrNull() != tag) {
                        return@onSuccess
                    }
                    selectedTag = tag
                    binding.itemSummary.text = "#${item.tagNumber}  ${item.itemName}\n${item.purity} · ${"%.3f".format(item.netWeightGrams)} g\nExpected EPC ${EpcCodec.forTag(tag)}"
                    val businessEligible = item.status !in setOf("sold", "melted") && item.invoiceId == null
                    val alreadyComplete = item.tagWorkflowState == "attached_tallied"
                        || (item.tagWorkflowState == null && !item.rfidEpc.isNullOrBlank() && !item.rfidTid.isNullOrBlank())
                    val printerReady = item.tagWorkflowState == "tag_printed" || !item.tagWorkflowRequired
                    binding.scanButton.isEnabled = businessEligible && printerReady && !alreadyComplete
                    binding.result.text = when {
                        alreadyComplete -> "ATTACHED AND TALLIED\nThis product and RFID chip are already linked in ERP."
                        !businessEligible -> "This item is not eligible for RFID verification."
                        !printerReady -> "The printer has not confirmed this tag yet. Tap Refresh item status after printing."
                        else -> "Stick the printed tag on this product. Keep only this product near the reader."
                    }
                }
                .onFailure { showError(it) }
            binding.loadButton.busy(false)
        }
    }

    private fun scanAndVerify() {
        val tag = selectedTag ?: return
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
            if (!verified) binding.scanButton.busy(false)
        }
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

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        return super.dispatchKeyEvent(event)
    }

    companion object { const val EXTRA_TAG_NUMBER = "tag_number" }
}
