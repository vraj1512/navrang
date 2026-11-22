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
import com.navrang.rfidscanner.network.userMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class VerifyActivity : AppCompatActivity() {
    private lateinit var binding: ActivityVerifyBinding
    private var selectedTag: Long? = null
    private var scannerOwnerToken = 0L
    private var isScanning = false
    private var barcodeListening = false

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
        // HUID fallback: the same gun's 2D imager reads the barcode when RFID won't.
        binding.barcodeButton.setOnClickListener { scanBarcode() }
        binding.barcodeButton.visibility =
            if (container.barcodeScanner.available) View.VISIBLE else View.GONE
        intent.getLongExtra(EXTRA_TAG_NUMBER, -1).takeIf { it >= 0 }?.let {
            binding.tagNumber.setText(it.toString())
            loadItem()
        }
    }

    private fun scanBarcode() {
        if (barcodeListening) return
        binding.result.text = "Aim at the barcode or QR on the tag, then press the trigger."
        lifecycleScope.launch {
            val started = withContext(Dispatchers.IO) {
                container.barcodeScanner.start { barcode ->
                    runOnUiThread {
                        barcodeListening = false
                        binding.barcodeButton.text = "Scan barcode / HUID"
                        binding.barcodeButton.setOnClickListener { scanBarcode() }
                        binding.tagNumber.setText(barcode)
                        playRfidReadConfirmation()
                        loadItem()
                        lifecycleScope.launch(Dispatchers.IO) { runCatching { container.barcodeScanner.stop() } }
                    }
                }
            }
            if (!started) {
                binding.result.text = "Barcode engine unavailable on this device. Type the HUID instead."
                return@launch
            }
            barcodeListening = true
            binding.barcodeButton.text = "Waiting for barcode… tap to cancel"
            binding.barcodeButton.setOnClickListener {
                barcodeListening = false
                binding.barcodeButton.text = "Scan barcode / HUID"
                binding.barcodeButton.setOnClickListener { scanBarcode() }
                binding.result.text = "Barcode scan cancelled."
                lifecycleScope.launch(Dispatchers.IO) { runCatching { container.barcodeScanner.stop() } }
            }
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
        // Reset scan state — staff may be loading a new product after a successful verify
        isScanning = false
        binding.tagNumber.setText(item.tagNumber.toString())
        selectedTag = item.tagNumber
        binding.itemImage.visibility = View.VISIBLE
        binding.itemImage.load(apiImageUrl(item.thumbnailUrl ?: item.imageUrls.firstOrNull())) { crossfade(true) }
        binding.itemSummary.text = "#${item.tagNumber}  ·  ${item.itemName}\n${item.metal} ${item.purity}  ·  ${item.category}  ·  ${"%.3f".format(item.netWeightGrams)} g\nHUID ${item.huid ?: "—"}\nExpected EPC ${EpcCodec.forTag(item.tagNumber)}"
        val businessEligible = item.status !in setOf("sold", "melted") && item.invoiceId == null
        val alreadyComplete = item.tagWorkflowState == "attached_tallied"
            || (item.tagWorkflowState == null && !item.rfidEpc.isNullOrBlank() && !item.rfidTid.isNullOrBlank())
        val printerReady = item.tagWorkflowState == "tag_printed" || !item.tagWorkflowRequired
        val canScan = businessEligible && printerReady && !alreadyComplete
        binding.scanButton.isEnabled = canScan
        binding.scanButton.busy(false)
        binding.result.text = when {
            alreadyComplete -> "ATTACHED AND TALLIED\nThis product and RFID chip are already linked in ERP."
            !businessEligible -> "This item is not eligible for RFID verification."
            !printerReady -> "ERP has not confirmed tag printing yet. Refresh after the label prints."
            else -> "Stick the printed tag on this exact product. Keep every other tag away from the reader, then press the trigger."
        }
    }

    private fun scanAndVerify() {
        val tag = selectedTag ?: return
        if (isScanning) return
        isScanning = true
        binding.scanButton.busy(true)
        binding.result.text = "Confirm the tag is physically attached to the product before scanning."
        lifecycleScope.launch {
            var verified = false
            runCatching {
                val expectedEpc = EpcCodec.forTag(tag)
                val read = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    // Use a short batch window then pick the tag matching the expected EPC.
                    // This handles the case where nearby tags or the reader gun's own label
                    // are in the field — we only care about the one product we're verifying.
                    try {
                        val single = container.scanner.scanSingle()
                        single
                    } catch (e: com.navrang.rfidscanner.scanner.ScannerException.MultipleTags) {
                        // Multiple tags detected — run a short batch and pick the expected one
                        val reads = container.scanner.scanBatch(1_500)
                        val normalized = expectedEpc.uppercase().trim()
                        reads.firstOrNull { it.epc.uppercase().trim() == normalized }
                            ?: throw com.navrang.rfidscanner.scanner.ScannerException.InvalidTag(
                                "Scanned ${reads.size} tags but none matched tag #$tag. Remove other tags and retry."
                            )
                    }
                }
                if (read.epc.isNotBlank() && read.tid.isNotBlank()) playRfidReadConfirmation()
                binding.result.text = "Read EPC ${read.epc}\nCertifying with server…"
                container.rfidRepository.verify(tag, read.epc, read.tid)
            }.onSuccess { outcome ->
                when (outcome) {
                    is VerifyOutcome.Verified -> {
                        verified = true
                        binding.result.text = "ATTACHED AND TALLIED ✓\nTag #${outcome.item.tagNumber} — ${outcome.item.itemName}\nRFID chip linked in ERP.${if (outcome.reconciled) "\nConfirmed after network reconciliation." else ""}\n\nSearch a new product above to verify another."
                        binding.scanButton.isEnabled = false
                    }
                    is VerifyOutcome.Rejected -> binding.result.text = outcome.reason
                }
            }.onFailure {
                val message = it.userMessage()
                binding.result.text = "RFID was not saved.\n$message"
                showError(it, message)
            }
            isScanning = false
            if (!verified) binding.scanButton.busy(false)
        }
    }

    override fun onPause() {
        super.onPause()
        if (barcodeListening) {
            barcodeListening = false
            lifecycleScope.launch(Dispatchers.IO) { runCatching { container.barcodeScanner.stop() } }
        }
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

    override fun onStart() {
        super.onStart()
        scannerOwnerToken = container.scanner.arm()
        requireScannerSession()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        if (event.isSeuicTriggerPress()) {
            if (barcodeListening) {
                lifecycleScope.launch(Dispatchers.IO) { runCatching { container.barcodeScanner.triggerScan() } }
                return true
            }
            if (!isScanning && binding.scanButton.isEnabled && selectedTag != null) {
                scanAndVerify()
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    companion object { const val EXTRA_TAG_NUMBER = "tag_number" }
}
