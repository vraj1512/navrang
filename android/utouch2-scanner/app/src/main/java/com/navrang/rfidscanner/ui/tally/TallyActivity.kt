package com.navrang.rfidscanner.ui.tally

import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.navrang.rfidscanner.databinding.ActivityTallyBinding
import com.navrang.rfidscanner.databinding.BottomSheetMissingItemsBinding
import com.navrang.rfidscanner.databinding.BottomSheetTallyScopeBinding
import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.TallyCategoryDto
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
    private var pendingCreateCategories: List<String>? = null
    private var scannerOwnerToken = 0L
    private var isCreatingTally = false
    private var scopeSheet: BottomSheetDialog? = null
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
            ?: recoveryPrefs.getString(STATE_CREATE_NAME, null)
        pendingCreateKey = savedInstanceState?.getString(STATE_CREATE_KEY)
            ?: recoveryPrefs.getString(STATE_CREATE_KEY, null)
        pendingCreateCategories = savedInstanceState?.getStringArrayList(STATE_CREATE_CATEGORIES)
            ?: recoveryPrefs.getString(STATE_CREATE_CATEGORIES, null)?.let { raw ->
                runCatching {
                    val array = JSONArray(raw)
                    List(array.length()) { array.getString(it) }
                }.getOrNull()
            }
        binding.backButton.setOnClickListener { returnHome() }
        binding.resumeButton.setOnClickListener { loadTallies() }
        binding.newButton.setOnClickListener {
            if (pendingCreateKey != null) retryCreateTally() else showTallyScopePicker()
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
                    if (resumable == null) {
                        render(null)
                        binding.status.text = "No active tally. Tap Start new daily tally when you are ready."
                    } else {
                        resume(resumable.id)
                    }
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

    private fun showTallyScopePicker() {
        if (isCreatingTally || scopeSheet?.isShowing == true) return
        val dialog = BottomSheetDialog(this)
        val sheetBinding = BottomSheetTallyScopeBinding.inflate(layoutInflater)
        dialog.setContentView(sheetBinding.root)
        scopeSheet = dialog
        dialog.setOnDismissListener {
            if (scopeSheet === dialog) scopeSheet = null
        }
        sheetBinding.sheetCancelButton.setOnClickListener { dialog.dismiss() }
        loadTallyScopes(dialog, sheetBinding)
        dialog.show()
    }

    private fun loadTallyScopes(dialog: BottomSheetDialog, sheetBinding: BottomSheetTallyScopeBinding) {
        sheetBinding.sheetProgress.visibility = View.VISIBLE
        sheetBinding.optionsContainer.removeAllViews()
        sheetBinding.startTallyButton.isEnabled = false
        sheetBinding.startTallyButton.text = "Start tally"
        sheetBinding.sheetSubtitle.text = "Loading categories…"
        lifecycleScope.launch {
            runCatching { container.tallyRepository.categories().items }
                .onSuccess { categories ->
                    if (!dialog.isShowing) return@onSuccess
                    sheetBinding.sheetProgress.visibility = View.GONE
                    sheetBinding.sheetSubtitle.text = if (categories.isEmpty()) {
                        "No per-category counts available. You can still count the whole shop."
                    } else {
                        "Whole shop is selected by default. Tick one or more categories to narrow the count."
                    }
                    val wholeShopExpected = categories.sumOf { it.expected }
                    val categoryChecks = mutableListOf<Pair<TallyCategoryDto, CheckBox>>()
                    val wholeShopCheck = scopeCheckBox("Whole shop ($wholeShopExpected items)")
                    sheetBinding.optionsContainer.addView(wholeShopCheck)
                    fun selectedCategories(): List<String>? =
                        if (wholeShopCheck.isChecked) null
                        else categoryChecks.filter { it.second.isChecked }.map { it.first.category }
                    fun updateStartButton() {
                        val selected = selectedCategories()
                        val expected = if (selected == null) wholeShopExpected
                        else categoryChecks.filter { it.second.isChecked }.sumOf { it.first.expected }
                        sheetBinding.startTallyButton.isEnabled = selected == null || selected.isNotEmpty()
                        sheetBinding.startTallyButton.text = "Start tally ($expected items)"
                    }
                    wholeShopCheck.setOnCheckedChangeListener { _, checked ->
                        if (checked) categoryChecks.forEach { it.second.isChecked = false }
                        updateStartButton()
                    }
                    categories.forEach { category ->
                        val check = scopeCheckBox("${category.category} (${category.expected} items)")
                        check.setOnCheckedChangeListener { _, checked ->
                            if (checked) wholeShopCheck.isChecked = false
                            updateStartButton()
                        }
                        categoryChecks += category to check
                        sheetBinding.optionsContainer.addView(check)
                    }
                    wholeShopCheck.isChecked = true
                    updateStartButton()
                    sheetBinding.startTallyButton.setOnClickListener {
                        val selected = selectedCategories()
                        val expected = if (selected == null) wholeShopExpected
                        else categoryChecks.filter { it.second.isChecked }.sumOf { it.first.expected }
                        confirmTallyScope(selected, expected)
                    }
                }
                .onFailure { error ->
                    if (!dialog.isShowing) return@onFailure
                    sheetBinding.sheetProgress.visibility = View.GONE
                    sheetBinding.sheetSubtitle.text = "Could not load categories. Check the connection and retry."
                    showError(error)
                    val retry = Button(this@TallyActivity, null, 0, com.google.android.material.R.style.Widget_MaterialComponents_Button_OutlinedButton)
                    retry.text = "Retry loading categories"
                    retry.setOnClickListener { loadTallyScopes(dialog, sheetBinding) }
                    sheetBinding.optionsContainer.addView(retry)
                }
        }
    }

    private fun scopeCheckBox(label: String): CheckBox = CheckBox(this).apply {
        text = label
        textSize = 16f
        minHeight = (56 * resources.displayMetrics.density).toInt()
        val pad = (8 * resources.displayMetrics.density).toInt()
        setPadding(pad, pad, pad, pad)
    }

    private fun confirmTallyScope(categories: List<String>?, expected: Int) {
        val scopeText = categories
            ?.let { "only ${it.joinToString(", ")} ($expected items)" }
            ?: "every eligible gold and silver item in the shop ($expected items)"
        AlertDialog.Builder(this)
            .setTitle(if (categories == null) "Start a new whole-shop tally?" else "Start a category tally?")
            .setMessage("This creates a fresh snapshot of $scopeText. Items outside it will show as unexpected, not missing.")
            .setPositiveButton("Start") { _, _ -> beginCreateTally(categories) }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun beginCreateTally(categories: List<String>? = null) {
        if (isCreatingTally) return
        scopeSheet?.dismiss()
        scopeSheet = null
        val date = LocalDate.now().format(DateTimeFormatter.ofPattern("dd MMM yyyy"))
        val scoped = categories?.takeIf { it.isNotEmpty() }
        pendingCreateCategories = scoped
        pendingCreateName = when {
            scoped == null -> "Daily shop tally · $date"
            scoped.size == 1 -> "${scoped[0]} tally · $date"
            scoped.size == 2 -> "${scoped[0]} + ${scoped[1]} tally · $date"
            else -> "${scoped[0]} + ${scoped.size - 1} more tally · $date"
        }
        pendingCreateKey = UUID.randomUUID().toString()
        persistPendingCreate()
        binding.status.text = scoped
            ?.let { "Creating today's ${it.joinToString(", ")} snapshot…" }
            ?: "Creating today's whole-shop snapshot…"
        retryCreateTally()
    }

    private fun persistPendingCreate() {
        recoveryPrefs.edit()
            .putString(STATE_CREATE_NAME, pendingCreateName)
            .putString(STATE_CREATE_KEY, pendingCreateKey)
            .putString(STATE_CREATE_CATEGORIES, pendingCreateCategories?.let { JSONArray(it).toString() })
            .commit()
    }

    private fun clearPendingCreate() {
        pendingCreateName = null
        pendingCreateKey = null
        pendingCreateCategories = null
        recoveryPrefs.edit()
            .remove(STATE_CREATE_NAME)
            .remove(STATE_CREATE_KEY)
            .remove(STATE_CREATE_CATEGORIES)
            .commit()
    }

    private fun retryCreateTally() {
        if (isCreatingTally) return
        val name = pendingCreateName ?: return
        val key = pendingCreateKey ?: return
        isCreatingTally = true
        binding.newButton.busy(true)
        binding.newButton.text = "Creating tally…"
        lifecycleScope.launch {
            runCatching { container.tallyRepository.create(name, key, pendingCreateCategories) }
                .onSuccess {
                    clearPendingCreate()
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
        binding.status.text = "Scanning for NJ tags… keeps going until you tap Stop"
        lifecycleScope.launch {
            runCatching {
                val reads = withContext(Dispatchers.IO) {
                    if (!container.scanner.status().ready) container.scanner.open()
                    container.scanner.scanContinuous(
                        idleTimeoutMs = 300_000L,
                        onProgress = { count ->
                            runOnUiThread {
                                binding.status.text = "Scanning… $count NJ tag(s) · keeps going until you tap Stop"
                            }
                        },
                        onTidProgress = { done, total ->
                            runOnUiThread {
                                binding.status.text = "Reading tag IDs… $done of $total"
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
        val categories = value?.categories?.takeIf { it.isNotEmpty() }
        binding.screenTitle.text = if (categories == null) "Daily shop tally" else "Category tally"
        binding.categoryLabel.text = when {
            categories == null -> "Whole shop"
            categories.size <= 2 -> "Categories: ${categories.joinToString(", ")}"
            else -> "Categories: ${categories.take(2).joinToString(", ")} +${categories.size - 2} more"
        }
        binding.expectedCount.text = (value?.expectedCount ?: 0).toString()
        binding.scannedCount.text = (value?.scannedCount ?: 0).toString()
        binding.missingCount.text = (value?.missingCount ?: 0).toString()
        binding.unexpectedCount.text = (value?.unexpectedCount ?: 0).toString()
        binding.status.text = value?.status?.replace('_', ' ')?.uppercase() ?: "Create or resume a tally"
        val progress = if ((value?.expectedCount ?: 0) > 0) {
            ((value!!.scannedCount * 100.0) / value.expectedCount).toInt().coerceIn(0, 100)
        } else 0
        binding.progressBar.progress = progress
        binding.progressLabel.text = if (value != null) {
            "${value.scannedCount} of ${value.expectedCount} counted · ${value.scanBatchCount} batches"
        } else {
            "0 of 0 counted"
        }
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
        val wholeShop = value.categories.isNullOrEmpty()
        val sections = if (wholeShop) {
            listOf(formatRows("CATEGORY", categoryRows), formatRows("GOLD / SILVER", metalRows))
        } else {
            listOf(formatRows("GOLD / SILVER", metalRows), formatRows("CATEGORY", categoryRows))
        }
        return sections.filter { it.isNotEmpty() }.joinToString("\n\n").trim()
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
        val categories = value.categories?.takeIf { it.isNotEmpty() }
        val scopeText = categories?.let { "Categories: ${it.joinToString(", ")}" } ?: "Whole shop"
        lines += "$scopeText · Duplicates ${value.counts.duplicate} · Invalid ${value.counts.invalid}"
        val wrongCategoryCount = value.unexpectedReads.count { it.reason == "wrong_category" }
        if (wrongCategoryCount > 0) {
            lines += "Note: $wrongCategoryCount scanned item(s) belong to other categories. That is expected in a category tally - count them in their own tally."
        }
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
                lines += "${read.decodedTagNumber ?: read.epc} · ${tallyUnexpectedReasonMessage(read.reason, read.status)}"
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
            intent.putExtra(VerifyActivity.EXTRA_TAG_NUMBER, tagNumber)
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
        outState.putStringArrayList(STATE_CREATE_CATEGORIES, pendingCreateCategories?.let { ArrayList(it) })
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
        private const val STATE_CREATE_CATEGORIES = "pending_create_categories"
    }
}
