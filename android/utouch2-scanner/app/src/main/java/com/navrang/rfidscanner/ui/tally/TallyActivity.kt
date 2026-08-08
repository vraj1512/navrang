package com.navrang.rfidscanner.ui.tally

import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.navrang.rfidscanner.databinding.ActivityTallyBinding
import com.navrang.rfidscanner.databinding.BottomSheetMissingItemsBinding
import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.isAmbiguousNetworkFailure
import com.navrang.rfidscanner.scanner.RfidTagRead
import com.navrang.rfidscanner.ui.MissingItemsAdapter
import com.navrang.rfidscanner.ui.MissingItemWithImages
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.showError
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.isSeuicTriggerPress
import com.navrang.rfidscanner.ui.playRfidReadConfirmation
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import com.navrang.rfidscanner.ui.verify.VerifyActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import retrofit2.HttpException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.UUID

class TallyActivity : AppCompatActivity() {
    private lateinit var binding: ActivityTallyBinding
    private var tally: StockTallyDto? = null
    private var pendingTallyId: String? = null
    private var pendingBatchId: String? = null
    private var pendingReads: List<RfidTagRead> = emptyList()
    private var pendingCreateName: String? = null
    private var pendingCreateKey: String? = null
    private var scannerOwnerToken = 0L
    private var isCreatingTally = false
    private var createConfirmation: AlertDialog? = null
    private val recoveryPrefs by lazy {
        getSharedPreferences("tally_recovery", MODE_PRIVATE)
    }

    private var isScanning = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityTallyBinding.inflate(layoutInflater)
        setContentView(binding.root)
        onBackPressedDispatcher.addCallback(this) { returnHome() }
        pendingTallyId = savedInstanceState?.getString(STATE_TALLY_ID)
            ?: recoveryPrefs.getString(STATE_TALLY_ID, null)
        pendingBatchId = savedInstanceState?.getString(STATE_BATCH_ID)
            ?: recoveryPrefs.getString(STATE_BATCH_ID, null)
        val savedEpcs = savedInstanceState?.getStringArrayList(STATE_BATCH_EPCS)
        val savedTids = savedInstanceState?.getStringArrayList(STATE_BATCH_TIDS)
        pendingReads = if (savedEpcs != null && savedTids != null) {
            savedEpcs.zip(savedTids).map { (epc, tid) -> RfidTagRead(epc, tid) }
        } else {
            restorePendingReads()
        }
        pendingCreateName = savedInstanceState?.getString(STATE_CREATE_NAME)
        pendingCreateKey = savedInstanceState?.getString(STATE_CREATE_KEY)
        binding.backButton.setOnClickListener { returnHome() }
        binding.resumeButton.setOnClickListener { loadTallies() }
        binding.newButton.setOnClickListener {
            if (pendingCreateKey != null) retryCreateTally() else confirmNewDailyTally()
        }
        binding.scanButton.setOnClickListener {
            if (pendingBatchId != null) {
                savePendingBatch()
            } else {
                scanBatch()
            }
        }
        binding.stopButton.setOnClickListener { stopScanning() }
        binding.completeButton.setOnClickListener { confirmComplete() }
        binding.viewMissingButton.setOnClickListener { showMissingItemsSheet() }
        loadTallies()
    }

    private fun loadTallies() {
        if (pendingCreateKey != null) {
            retryCreateTally()
            return
        }
        pendingTallyId?.let {
            resume(it)
            return
        }
        binding.resumeButton.busy(true)
        binding.newButton.busy(true)
        lifecycleScope.launch {
            runCatching { container.tallyRepository.list() }
                .onSuccess { items ->
                    val resumable = items.firstOrNull {
                        it.locationScope == "all" && it.status in setOf("active", "in_progress")
                    }
                    if (resumable == null) beginCreateTally() else resume(resumable.id)
                }
                .onFailure { showError(it) }
            binding.resumeButton.busy(false)
            if (!isCreatingTally) binding.newButton.busy(false)
        }
    }

    private fun resume(id: String) {
        lifecycleScope.launch {
            runCatching { container.tallyRepository.resume(id) }.onSuccess(::render).onFailure(::showError)
        }
    }

    private fun confirmNewDailyTally() {
        if (isCreatingTally || createConfirmation?.isShowing == true) return
        val dialog = AlertDialog.Builder(this)
            .setTitle("Start a new whole-shop tally?")
            .setMessage("This creates a fresh snapshot of every eligible gold and silver item in the shop.")
            .setPositiveButton("Start") { _, _ -> beginCreateTally() }
            .setNegativeButton("Cancel", null)
            .create()
        createConfirmation = dialog
        dialog.setOnDismissListener {
            if (createConfirmation === dialog) createConfirmation = null
        }
        dialog.show()
    }

    private fun beginCreateTally() {
        if (isCreatingTally) return
        createConfirmation?.dismiss()
        createConfirmation = null
        val date = LocalDate.now().format(DateTimeFormatter.ofPattern("dd MMM yyyy"))
        pendingCreateName = "Daily shop tally · $date"
        pendingCreateKey = UUID.randomUUID().toString()
        binding.status.text = "Creating today's whole-shop snapshot…"
        retryCreateTally()
    }

    private fun retryCreateTally() {
        if (isCreatingTally) return
        val name = pendingCreateName ?: return
        val key = pendingCreateKey ?: return
        isCreatingTally = true
        binding.newButton.busy(true)
        binding.newButton.text = "Creating tally…"
        lifecycleScope.launch {
            runCatching { container.tallyRepository.create(name, key) }
                .onSuccess {
                    pendingCreateName = null
                    pendingCreateKey = null
                    binding.newButton.text = "Start new daily tally"
                    render(it)
                }.onFailure {
                    binding.newButton.text = "Retry tally creation"
                    showError(it)
                }
            isCreatingTally = false
            binding.newButton.busy(false)
        }
    }

    private fun scanBatch() {
        val current = tally ?: return
        if (isScanning) return
        isScanning = true
        applyScanningUi(true)
        binding.status.text = "Scanning for NJ tags… tap Stop when done"
        lifecycleScope.launch {
            runCatching {
                val reads = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanContinuous(
                        onProgress = { count ->
                            runOnUiThread {
                                binding.status.text = "Scanning… $count NJ tag(s) found · tap Stop when done"
                            }
                        },
                    )
                }
                if (reads.isNotEmpty() && reads.any { it.tid.isNotBlank() }) {
                    playRfidReadConfirmation()
                }
                pendingBatchId = UUID.randomUUID().toString()
                pendingReads = reads
                persistPendingBatch(current.id)
                reads
            }.onSuccess {
                isScanning = false
                applyScanningUi(false)
                savePendingBatch()
            }.onFailure {
                isScanning = false
                applyScanningUi(false)
                if (it is com.navrang.rfidscanner.scanner.ScannerException.NoTag) {
                    binding.status.text = "No NJ tags found in range. Move closer and scan again."
                } else {
                    binding.status.text = "No tally batch was saved."
                    showError(it)
                }
            }
        }
    }

    private fun stopScanning() {
        if (!isScanning) return
        binding.status.text = "Stopping scan…"
        binding.stopButton.busy(true)
        // requestStop() is a direct volatile write — non-blocking, no executor queue.
        // The scan loop sees it within one poll cycle (~25ms) and exits cleanly.
        container.scanner.requestStop()
    }

    /** Toggles the Scan/Stop button pair. Scan is hidden while scanning; Stop is hidden otherwise. */
    private fun applyScanningUi(scanning: Boolean) {
        binding.scanButton.visibility = if (scanning) android.view.View.GONE else android.view.View.VISIBLE
        binding.stopButton.visibility = if (scanning) android.view.View.VISIBLE else android.view.View.GONE
        binding.stopButton.busy(false)
        if (!scanning) {
            binding.scanButton.busy(false)
            binding.scanButton.text = if (pendingBatchId != null) "Retry saved batch" else "Scan area and save batch"
        }
    }

    private fun savePendingBatch() {
        val current = tally ?: return
        val batchId = pendingBatchId ?: return
        val allReads = pendingReads
        isScanning = false
        applyScanningUi(false)
        if (pendingTallyId != current.id) {
            binding.status.text = "Saved batch belongs to tally ${pendingTallyId ?: "unknown"}. Resume that tally first."
            return
        }
        val missingTidCount = allReads.count { it.tid.isBlank() }
        if (missingTidCount > 0) {
            binding.status.text = "$missingTidCount of ${allReads.size} tags had no TID. Scan a smaller area closer to the items."
            clearPendingBatch()
            return
        }
        runCatching { persistPendingBatch(current.id) }.onFailure {
            binding.status.text = it.message
            return
        }
        binding.scanButton.busy(true)
        binding.scanButton.text = "Saving ${allReads.size} tag(s)…"
        lifecycleScope.launch {
            runCatching { container.tallyRepository.saveBatch(current.id, allReads, batchId) }
                .onSuccess {
                    clearPendingBatch()
                    binding.scanButton.text = "Scan area and save batch"
                    render(it)
                }.onFailure {
                    if (it.isAmbiguousNetworkFailure()) {
                        binding.status.text = "Save result uncertain. Retry the same saved batch."
                        binding.scanButton.text = "Retry saved batch"
                    } else {
                        clearPendingBatch()
                        binding.scanButton.text = "Scan area and save batch"
                    }
                    showError(it)
                }
            binding.scanButton.busy(false)
        }
    }

    private fun confirmComplete() {
        val current = tally ?: return
        if (current.unexpectedReads.any { tallyReasonBlocksCompletion(it.reason) }) {
            binding.status.text = "RFID EXCEPTION - RESOLVE IT OR START A FRESH TALLY"
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Complete tally?")
            .setMessage("Review missing and unexpected counts first. Completion locks this tally.")
            .setPositiveButton("Complete") { _, _ ->
                lifecycleScope.launch {
                    runCatching { container.tallyRepository.complete(current.id) }
                        .onSuccess(::render)
                        .onFailure {
                            showError(it)
                            if (it is HttpException && it.code() == 409) resume(current.id)
                        }
                }
            }.setNegativeButton("Cancel", null).show()
    }

    private fun render(value: StockTallyDto?) {
        tally = value
        binding.tallyName.text = value?.name ?: "No active tally"
        binding.expectedCount.text = (value?.expectedCount ?: 0).toString()
        binding.scannedCount.text = (value?.scannedCount ?: 0).toString()
        binding.missingCount.text = (value?.missingCount ?: 0).toString()
        binding.unexpectedCount.text = (value?.unexpectedCount ?: 0).toString()
        binding.status.text = value?.status?.replace('_', ' ')?.uppercase() ?: "Create or resume a tally"
        val progress = if ((value?.expectedCount ?: 0) > 0) {
            ((value!!.scannedCount * 100.0) / value.expectedCount).toInt().coerceIn(0, 100)
        } else 0
        binding.progressBar.progress = progress
        binding.progressLabel.text = "$progress% counted · ${value?.scanBatchCount ?: 0} saved batches"
        val active = value?.status in setOf("active", "in_progress")
        val hasBlockingRfidException = value?.unexpectedReads
            ?.any { tallyReasonBlocksCompletion(it.reason) } == true
        if (!isScanning) {
            binding.scanButton.isEnabled = active
        }
        binding.completeButton.isEnabled = active &&
            pendingBatchId == null &&
            !isScanning &&
            !hasBlockingRfidException
        if (hasBlockingRfidException) {
            binding.status.text = "RFID EXCEPTION - RESOLVE IT OR START A FRESH TALLY"
        }
        binding.breakdownDetails.text = value?.let(::formatBreakdown).orEmpty()
        binding.reportDetails.text = value?.let(::formatVariance).orEmpty()
        val hasMissing = (value?.missingItems?.size ?: 0) > 0
        binding.viewMissingButton.visibility = if (hasMissing) View.VISIBLE else View.GONE
        binding.viewMissingButton.text = "📷  View ${value?.missingItems?.size ?: 0} missing item(s) with photos"
    }

    private fun formatBreakdown(value: StockTallyDto): String {
        fun formatRows(title: String, rows: List<com.navrang.rfidscanner.network.TallyBreakdownRow>): List<String> {
            if (rows.isEmpty()) return emptyList()
            return buildList {
                add(title)
                rows.forEach { row -> add("${row.value}: ${row.scanned}/${row.expected} counted · ${row.missing} missing") }
            }
        }
        val metalRows = value.breakdown.metal.ifEmpty {
            derivedBreakdown(value, selector = { it.metal })
        }
        val categoryRows = value.breakdown.category.ifEmpty {
            derivedBreakdown(value, selector = { it.category })
        }
        return (formatRows("GOLD / SILVER", metalRows) + listOf("") + formatRows("CATEGORY", categoryRows))
            .joinToString("\n").trim()
    }

    private fun derivedBreakdown(
        value: StockTallyDto,
        selector: (com.navrang.rfidscanner.network.TallyItemDto) -> String,
    ): List<com.navrang.rfidscanner.network.TallyBreakdownRow> {
        val expected = value.expectedSnapshot.groupingBy(selector).eachCount()
        val scanned = value.scannedItems.groupingBy(selector).eachCount()
        return expected.keys.sorted().map { key ->
            val expectedCount = expected[key] ?: 0
            val scannedCount = scanned[key] ?: 0
            com.navrang.rfidscanner.network.TallyBreakdownRow(key, expectedCount, scannedCount, (expectedCount - scannedCount).coerceAtLeast(0))
        }
    }

    private fun formatVariance(value: StockTallyDto): String {
        val lines = mutableListOf<String>()
        lines += "Whole shop · Duplicates ${value.counts.duplicate} · Invalid ${value.counts.invalid}"
        if (value.missingItems.isNotEmpty()) {
            lines += "\nMISSING"
            value.missingItems.forEach { item ->
                lines += "#${item.tagNumber} · ${item.itemName} · ${item.metal} ${item.purity} · ${item.category} · ${item.shelf ?: item.location}${item.huid?.let { " · HUID $it" }.orEmpty()}"
            }
        } else if (value.unexpectedReads.any { tallyReasonBlocksCompletion(it.reason) }) {
            lines += "\nNo frozen-snapshot products are missing, but this tally has unresolved RFID exceptions."
            lines += "Do not complete it. Resolve the RFID issue or start a fresh tally."
        } else lines += "\nNo products missing from the frozen snapshot."
        if (value.unexpectedReads.isNotEmpty()) {
            lines += "\nUNEXPECTED"
            value.unexpectedReads.forEach { read ->
                lines += "${read.decodedTagNumber ?: read.epc} · ${tallyUnexpectedReasonMessage(read.reason)}"
            }
        }
        return lines.joinToString("\n")
    }

    private fun showMissingItemsSheet() {
        val currentTally = tally ?: return
        if (currentTally.missingItems.isEmpty()) return
        val dialog = BottomSheetDialog(this)
        val sheetBinding = BottomSheetMissingItemsBinding.inflate(layoutInflater)
        dialog.setContentView(sheetBinding.root)
        sheetBinding.missingSheetSubtitle.text = "Find these ${currentTally.missingItems.size} item(s) and scan again"
        val adapter = MissingItemsAdapter { tagNumber ->
            dialog.dismiss()
            val intent = Intent(this, VerifyActivity::class.java)
            intent.putExtra("TAG_NUMBER", tagNumber)
            startActivity(intent)
        }
        sheetBinding.missingItemsRecycler.adapter = adapter
        sheetBinding.missingItemsRecycler.layoutManager = LinearLayoutManager(this)
        sheetBinding.closeSheetButton.setOnClickListener { dialog.dismiss() }
        adapter.submitList(currentTally.missingItems.map { item ->
            MissingItemWithImages(
                tagNumber = item.tagNumber,
                itemName = item.itemName,
                location = item.shelf ?: item.location,
                imageUrl = item.thumbnailUrl ?: item.imageUrls.firstOrNull(),
            )
        })
        dialog.show()
    }


    private fun persistPendingBatch(tallyId: String) {
        pendingTallyId = tallyId
        val readsJson = JSONArray().apply {
            pendingReads.forEach { read ->
                put(JSONObject().put("epc", read.epc).put("tid", read.tid))
            }
        }.toString()
        val persisted = recoveryPrefs.edit()
            .putString(STATE_TALLY_ID, tallyId)
            .putString(STATE_BATCH_ID, pendingBatchId)
            .putString(STATE_BATCH_READS, readsJson)
            .commit()
        if (!persisted) {
            pendingTallyId = null
            pendingBatchId = null
            pendingReads = emptyList()
            throw IllegalStateException("Could not durably save the tally batch. Nothing was sent to ERP.")
        }
    }

    private fun restorePendingReads(): List<RfidTagRead> {
        val raw = recoveryPrefs.getString(STATE_BATCH_READS, null) ?: return emptyList()
        return runCatching {
            val array = JSONArray(raw)
            List(array.length()) { index ->
                val row = array.getJSONObject(index)
                RfidTagRead(row.getString("epc"), row.optString("tid", ""))
            }
        }.getOrElse {
            recoveryPrefs.edit().clear().commit()
            emptyList()
        }
    }

    private fun clearPendingBatch() {
        pendingTallyId = null
        pendingBatchId = null
        pendingReads = emptyList()
        recoveryPrefs.edit().clear().commit()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_TALLY_ID, pendingTallyId)
        outState.putString(STATE_BATCH_ID, pendingBatchId)
        outState.putStringArrayList(STATE_BATCH_EPCS, ArrayList(pendingReads.map { it.epc }))
        outState.putStringArrayList(STATE_BATCH_TIDS, ArrayList(pendingReads.map { it.tid }))
        outState.putString(STATE_CREATE_NAME, pendingCreateName)
        outState.putString(STATE_CREATE_KEY, pendingCreateKey)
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
        if (event.isSeuicTriggerPress()) {
            when {
                isScanning -> stopScanning()
                pendingBatchId != null && binding.scanButton.isEnabled -> savePendingBatch()
                binding.scanButton.isEnabled -> scanBatch()
                else -> return super.dispatchKeyEvent(event)
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    companion object {
        private const val STATE_TALLY_ID = "pending_tally_id"
        private const val STATE_BATCH_ID = "pending_batch_id"
        private const val STATE_BATCH_EPCS = "pending_batch_epcs"
        private const val STATE_BATCH_TIDS = "pending_batch_tids"
        private const val STATE_BATCH_READS = "pending_batch_reads"
        private const val STATE_CREATE_NAME = "pending_create_name"
        private const val STATE_CREATE_KEY = "pending_create_key"
    }
}
