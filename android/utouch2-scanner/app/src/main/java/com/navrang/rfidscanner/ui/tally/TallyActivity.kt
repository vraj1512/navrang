package com.navrang.rfidscanner.ui.tally

import android.app.AlertDialog
import android.os.Bundle
import android.widget.EditText
import android.widget.ArrayAdapter
import android.widget.LinearLayout
import android.widget.Spinner
import android.view.KeyEvent
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityTallyBinding
import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.isAmbiguousNetworkFailure
import com.navrang.rfidscanner.scanner.RfidTagRead
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.showError
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.scanner.SeuicTriggerDiagnostics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

class TallyActivity : AppCompatActivity() {
    private lateinit var binding: ActivityTallyBinding
    private var tally: StockTallyDto? = null
    private var pendingBatchId: String? = null
    private var pendingReads: List<RfidTagRead> = emptyList()
    private var pendingCreateName: String? = null
    private var pendingCreateLocation: String? = null
    private var pendingCreateKey: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityTallyBinding.inflate(layoutInflater)
        setContentView(binding.root)
        pendingBatchId = savedInstanceState?.getString(STATE_BATCH_ID)
        val epcs = savedInstanceState?.getStringArrayList(STATE_BATCH_EPCS).orEmpty()
        val tids = savedInstanceState?.getStringArrayList(STATE_BATCH_TIDS).orEmpty()
        pendingReads = epcs.zip(tids).map { (epc, tid) -> RfidTagRead(epc, tid) }
        pendingCreateName = savedInstanceState?.getString(STATE_CREATE_NAME)
        pendingCreateLocation = savedInstanceState?.getString(STATE_CREATE_LOCATION)
        pendingCreateKey = savedInstanceState?.getString(STATE_CREATE_KEY)
        binding.backButton.setOnClickListener { finish() }
        binding.resumeButton.setOnClickListener { loadTallies() }
        binding.newButton.setOnClickListener {
            if (pendingCreateKey != null) retryCreateTally() else promptNewTally()
        }
        binding.scanButton.setOnClickListener {
            if (pendingBatchId != null) savePendingBatch() else scanBatch()
        }
        binding.completeButton.setOnClickListener { confirmComplete() }
        loadTallies()
    }

    private fun loadTallies() {
        binding.resumeButton.busy(true)
        lifecycleScope.launch {
            runCatching { container.tallyRepository.list() }
                .onSuccess { items ->
                    val resumable = items.filter { it.status in setOf("active", "in_progress") }
                    if (resumable.isEmpty()) render(null)
                    else AlertDialog.Builder(this@TallyActivity)
                        .setTitle("Resume stock tally")
                        .setItems(resumable.map { "${it.name} · ${it.scannedCount}/${it.expectedCount}" }.toTypedArray()) { _, index -> resume(resumable[index].id) }
                        .setNegativeButton("Cancel", null).show()
                }
                .onFailure { showError(it) }
            binding.resumeButton.busy(false)
        }
    }

    private fun resume(id: String) {
        lifecycleScope.launch {
            runCatching { container.tallyRepository.resume(id) }.onSuccess(::render).onFailure(::showError)
        }
    }

    private fun promptNewTally() {
        val input = EditText(this).apply { hint = "Morning showroom count"; setSingleLine() }
        val locations = listOf("showroom", "vault", "karigar", "other")
        val location = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@TallyActivity,
                android.R.layout.simple_spinner_dropdown_item,
                locations,
            )
        }
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 12, 48, 0)
            addView(input)
            addView(location)
        }
        AlertDialog.Builder(this).setTitle("New stock tally").setView(form)
            .setPositiveButton("Create") { _, _ ->
                beginCreateTally(input.text.toString(), locations[location.selectedItemPosition])
            }
            .setNegativeButton("Cancel", null).show()
    }

    private fun beginCreateTally(name: String, location: String) {
        if (name.isBlank()) return
        pendingCreateName = name.trim()
        pendingCreateLocation = location
        pendingCreateKey = UUID.randomUUID().toString()
        retryCreateTally()
    }

    private fun retryCreateTally() {
        val name = pendingCreateName ?: return
        val location = pendingCreateLocation ?: return
        val key = pendingCreateKey ?: return
        lifecycleScope.launch {
            runCatching { container.tallyRepository.create(name, location, key) }
                .onSuccess {
                    pendingCreateName = null
                    pendingCreateLocation = null
                    pendingCreateKey = null
                    binding.newButton.text = "New tally"
                    render(it)
                }.onFailure {
                    binding.newButton.text = "Retry tally creation"
                    showError(it)
                }
        }
    }

    private fun scanBatch() {
        val current = tally ?: return
        binding.scanButton.busy(true)
        binding.status.text = "Reading nearby tags…"
        lifecycleScope.launch {
            runCatching {
                val reads = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanBatch()
                }
                pendingBatchId = UUID.randomUUID().toString()
                pendingReads = reads
            }.onSuccess { savePendingBatch() }.onFailure {
                binding.status.text = "No tally batch was saved."
                binding.scanButton.busy(false)
                showError(it)
            }
        }
    }

    private fun savePendingBatch() {
        val current = tally ?: return
        val batchId = pendingBatchId ?: return
        val reads = pendingReads
        binding.scanButton.busy(true)
        binding.scanButton.text = "Saving ${reads.size} tag(s)…"
        lifecycleScope.launch {
            runCatching { container.tallyRepository.saveBatch(current.id, reads, batchId) }
                .onSuccess {
                    pendingBatchId = null
                    pendingReads = emptyList()
                    binding.scanButton.text = "Scan area and save batch"
                    render(it)
                }.onFailure {
                    if (it.isAmbiguousNetworkFailure()) {
                        binding.status.text = "Save result uncertain. Retry the same saved batch."
                        binding.scanButton.text = "Retry saved batch"
                    } else {
                        pendingBatchId = null
                        pendingReads = emptyList()
                        binding.scanButton.text = "Scan area and save batch"
                    }
                    showError(it)
                }
            binding.scanButton.busy(false)
        }
    }

    private fun confirmComplete() {
        val current = tally ?: return
        AlertDialog.Builder(this)
            .setTitle("Complete tally?")
            .setMessage("Review missing and unexpected counts first. Completion locks this tally.")
            .setPositiveButton("Complete") { _, _ ->
                lifecycleScope.launch {
                    runCatching { container.tallyRepository.complete(current.id) }.onSuccess(::render).onFailure(::showError)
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
        val active = value?.status in setOf("active", "in_progress")
        binding.scanButton.isEnabled = active
        binding.completeButton.isEnabled = active
        binding.reportDetails.text = value?.let(::formatReport).orEmpty()
    }

    private fun formatReport(value: StockTallyDto): String {
        val lines = mutableListOf<String>()
        lines += "Location: ${value.locationScope.replaceFirstChar(Char::uppercase)}"
        lines += "Duplicates: ${value.counts.duplicate}  Invalid: ${value.counts.invalid}"
        if (value.missingItems.isNotEmpty()) {
            lines += "\nMISSING"
            value.missingItems.take(25).forEach { item ->
                lines += "#${item.tagNumber} · ${item.itemName} · ${item.purity} · ${item.shelf ?: item.location}"
            }
            if (value.missingItems.size > 25) lines += "+${value.missingItems.size - 25} more in ERP report"
        }
        if (value.unexpectedReads.isNotEmpty()) {
            lines += "\nUNEXPECTED"
            value.unexpectedReads.take(15).forEach { read ->
                lines += "${read.decodedTagNumber ?: read.epc} · ${read.reason.replace('_', ' ')}"
            }
        }
        return lines.joinToString("\n")
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_BATCH_ID, pendingBatchId)
        outState.putStringArrayList(STATE_BATCH_EPCS, ArrayList(pendingReads.map { it.epc }))
        outState.putStringArrayList(STATE_BATCH_TIDS, ArrayList(pendingReads.map { it.tid }))
        outState.putString(STATE_CREATE_NAME, pendingCreateName)
        outState.putString(STATE_CREATE_LOCATION, pendingCreateLocation)
        outState.putString(STATE_CREATE_KEY, pendingCreateKey)
    }

    override fun onPause() {
        super.onPause()
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { container.scanner.stop() }
            runCatching { container.scanner.close() }
        }
    }

    override fun onStart() {
        super.onStart()
        requireScannerSession()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        SeuicTriggerDiagnostics.observe(event)
        return super.dispatchKeyEvent(event)
    }

    companion object {
        private const val STATE_BATCH_ID = "pending_batch_id"
        private const val STATE_BATCH_EPCS = "pending_batch_epcs"
        private const val STATE_BATCH_TIDS = "pending_batch_tids"
        private const val STATE_CREATE_NAME = "pending_create_name"
        private const val STATE_CREATE_LOCATION = "pending_create_location"
        private const val STATE_CREATE_KEY = "pending_create_key"
    }
}
