package com.navrang.rfidscanner.ui.batch

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityVerifyBatchBinding
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.network.isAmbiguousNetworkFailure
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

class VerifyBatchActivity : AppCompatActivity() {
    private lateinit var binding: ActivityVerifyBatchBinding
    private var batchItems: List<StockItemDto> = emptyList()
    private var remainingTags: List<Long> = emptyList()
    private var verifiedTags: MutableSet<Long> = mutableSetOf()
    private var lastWrongDetails: List<String> = emptyList()
    private var scannerOwnerToken = 0L
    private var isScanning = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityVerifyBatchBinding.inflate(layoutInflater)
        setContentView(binding.root)
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        binding.backButton.setOnClickListener { returnHome() }
        binding.pickBatchButton.setOnClickListener { pickRecentBatch() }
        binding.loadButton.setOnClickListener { loadBatch() }
        binding.scanButton.setOnClickListener { scanRemaining() }
    }

    private fun pickRecentBatch() {
        binding.pickBatchButton.busy(true)
        binding.status.text = "Loading recent batches from ERP…"
        lifecycleScope.launch {
            runCatching { container.stockOperationsRepository.recentBatches() }
                .onSuccess { batches ->
                    if (batches.isEmpty()) {
                        binding.status.text = "No recent batches were found. Type the batch ID instead."
                    } else {
                        showBatchChooser(batches)
                    }
                }
                .onFailure {
                    binding.status.text = "Could not load recent batches. Type the batch ID instead."
                    showError(it)
                }
            binding.pickBatchButton.busy(false)
        }
    }

    private fun showBatchChooser(batches: List<com.navrang.rfidscanner.network.RecentBatchDto>) {
        val labels = batches.map { batch ->
            val supplier = batch.supplierNames.firstOrNull()?.takeIf { it.isNotBlank() } ?: "Supplier"
            val pending = if (batch.printPendingCount > 0) " · ${batch.printPendingCount} to print" else ""
            "${batch.batchId}\n${batch.itemCount} items · $supplier$pending"
        }.toTypedArray()
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Pick a batch")
            .setItems(labels) { _, index ->
                binding.batchId.setText(batches[index].batchId)
                loadBatch()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun loadBatch() {
        val batchId = binding.batchId.text?.toString().orEmpty()
        binding.loadButton.busy(true)
        binding.scanButton.isEnabled = false
        binding.status.text = "Loading the printed products in this batch…"
        lifecycleScope.launch {
            runCatching { container.stockOperationsRepository.loadBatch(batchId) }
                .onSuccess(::selectBatch)
                .onFailure {
                    binding.status.text = "Batch was not loaded."
                    showError(it)
                }
            binding.loadButton.busy(false)
        }
    }

    private fun selectBatch(items: List<StockItemDto>) {
        batchItems = items
        verifiedTags = items.filter(::isVerified).mapTo(mutableSetOf()) { it.tagNumber }
        remainingTags = items.filter(::isReadyToVerify).map { it.tagNumber }
        lastWrongDetails = emptyList()
        render()
    }

    private fun scanRemaining() {
        if (remainingTags.isEmpty() || isScanning) return
        isScanning = true
        binding.scanButton.busy(true)
        binding.loadButton.isEnabled = false
        binding.status.text = "Reading every attached tag nearby…"
        lifecycleScope.launch {
            runCatching {
                val reads = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanBatch(5_000)
                }
                if (reads.isNotEmpty() && reads.any { it.tid.isNotBlank() }) playRfidReadConfirmation()
                binding.status.text = "Read ${reads.size} tag(s). Checking them with ERP…"
                container.stockOperationsRepository.verifyPrintedBatch(remainingTags, reads)
            }.onSuccess { result ->
                verifiedTags.addAll(result.verified.map { it.tagNumber })
                remainingTags = result.remainingTagNumbers
                lastWrongDetails = result.wrongDetails
                render()
            }.onFailure {
                binding.status.text = if (it.isAmbiguousNetworkFailure()) {
                    "ERP response was lost. Reload this batch before scanning again; saved tags will appear verified."
                } else {
                    "Verification was rejected. Review the error, then reload this batch."
                }
                showError(it)
            }
            isScanning = false
            binding.scanButton.busy(false)
            binding.loadButton.isEnabled = true
        }
    }

    private fun render() {
        val waitingForPrint = batchItems.count { !isVerified(it) && !isReadyToVerify(it) }
        binding.expectedCount.text = batchItems.size.toString()
        binding.verifiedCount.text = verifiedTags.size.toString()
        binding.missingCount.text = remainingTags.size.toString()
        binding.wrongCount.text = lastWrongDetails.size.toString()
        if (!isScanning) {
            binding.scanButton.isEnabled = remainingTags.isNotEmpty()
            binding.scanButton.text = when {
                remainingTags.isEmpty() -> "Batch verification complete"
                verifiedTags.isEmpty() -> "Scan all attached tags"
                else -> "Rescan ${remainingTags.size} missing tag(s) only"
            }
        }
        binding.status.text = when {
            batchItems.isEmpty() -> "No products were found for this batch ID."
            remainingTags.isEmpty() && waitingForPrint == 0 -> "DONE — every product in this batch is attached and verified."
            remainingTags.isEmpty() -> "$waitingForPrint product(s) are still waiting for printing."
            verifiedTags.isEmpty() -> "Attach each printed label to its exact product, place the batch together, then scan."
            else -> "${remainingTags.size} product(s) are still missing. Put only those products near the gun and rescan."
        }
        val pendingLines = batchItems.filter { it.tagNumber in remainingTags }
            .joinToString("\n") { "#${it.tagNumber} · ${it.itemName}" }
        val wrongLines = lastWrongDetails.joinToString("\n")
        binding.details.text = buildString {
            if (waitingForPrint > 0) append("WAITING FOR PRINTER: $waitingForPrint\n")
            if (pendingLines.isNotBlank()) append("\nMISSING / RESCAN\n$pendingLines\n")
            if (wrongLines.isNotBlank()) append("\nWRONG OR REJECTED READS\n$wrongLines")
            if (isBlank()) append("All ${batchItems.size} products are verified.")
        }.trim()
    }

    private fun isVerified(item: StockItemDto): Boolean =
        item.tagWorkflowState == "attached_tallied" ||
            (!item.rfidEpc.isNullOrBlank() && !item.rfidTid.isNullOrBlank() && !item.tagVerifiedAt.isNullOrBlank())

    private fun isReadyToVerify(item: StockItemDto): Boolean =
        !isVerified(item) &&
            item.status !in setOf("sold", "melted") &&
            item.invoiceId == null &&
            (item.tagWorkflowState == "tag_printed" || !item.tagWorkflowRequired)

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
        if (event.isSeuicTriggerPress() && !isScanning && binding.scanButton.isEnabled && remainingTags.isNotEmpty()) {
            scanRemaining()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
}
