package com.navrang.rfidscanner.ui.stock

import android.content.Intent
import android.app.AlertDialog
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.EditText
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityAddStockBinding
import com.navrang.rfidscanner.network.StockCreateRequest
import com.navrang.rfidscanner.network.StockAddonRequest
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.network.SupplierDto
import com.navrang.rfidscanner.network.UserDto
import com.navrang.rfidscanner.network.userMessage
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.showError
import com.navrang.rfidscanner.ui.showMessage
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.verify.VerifyActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import retrofit2.HttpException
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

class AddStockActivity : AppCompatActivity() {
    private lateinit var binding: ActivityAddStockBinding
    private var createdTag: Long? = null
    private var createdItem: StockItemDto? = null
    private var suppliers: List<SupplierDto> = emptyList()
    private var jewelleryPhotoUrl: String? = null
    private var supplierTagPhotoUrl: String? = null
    private var pendingPhotoTarget: PhotoTarget? = null
    private var pendingPhotoUri: Uri? = null
    private var pendingPhotoFile: File? = null
    private var photoUploadsInProgress = 0
    private var screenInitialized = false
    private var accessRedirected = false
    private var restoredUser: Deferred<UserDto?>? = null
    private val recoveryPrefs by lazy {
        getSharedPreferences("stock_create_recovery", MODE_PRIVATE)
    }
    private val capturePhoto = registerForActivityResult(ActivityResultContracts.TakePicture()) { captured ->
        val target = pendingPhotoTarget
        val uri = pendingPhotoUri
        val file = pendingPhotoFile
        pendingPhotoTarget = null
        pendingPhotoUri = null
        pendingPhotoFile = null
        if (captured && target != null && uri != null) {
            uploadCapturedPhoto(target, uri, file)
        } else {
            file?.delete()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityAddStockBinding.inflate(layoutInflater)
        setContentView(binding.root)
        restoreActivityState(savedInstanceState)
        val user = container.authRepository.currentUser
        if (user != null) {
            if (StockEntryPolicy.canAddStock(user)) initializeScreen() else denyAddStockAccess()
        } else {
            lifecycleScope.launch {
                val restored = restoreUser().await()
                if (StockEntryPolicy.canAddStock(restored)) initializeScreen() else denyAddStockAccess()
            }
        }
    }

    private fun initializeScreen() {
        if (screenInitialized || isFinishing || isDestroyed) return
        screenInitialized = true
        binding.backButton.setOnClickListener { returnHome() }
        binding.status.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("pending_hallmark", "sent_for_hallmarking", "in_stock", "reserved", "on_approval", "returned", "damaged"))
        binding.location.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("showroom", "vault", "karigar", "other"))
        binding.metal.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("Gold"))
        binding.makingChargeType.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("Fixed", "/g", "%"))
        configureSupplierInputs()
        configurePhotoInputs()
        restoreEvidenceStatus()
        listOf(binding.grossWeight, binding.lessWeight, binding.packagingWeight, binding.meltingGhat).forEach { it.watch { updateNet() } }
        binding.createButton.setOnClickListener { submit() }
        loadSuppliers()
        recoverPendingCreation()
    }

    private fun configureSupplierInputs() {
        binding.supplier.adapter = ArrayAdapter(
            this,
            android.R.layout.simple_spinner_dropdown_item,
            listOf("Loading suppliers..."),
        )
        binding.supplierPurity.adapter = ArrayAdapter(
            this,
            android.R.layout.simple_spinner_dropdown_item,
            listOf("Choose supplier purity") + StockEntryPolicy.purityPresets.map { it.label },
        )
        binding.supplier.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                applySupplierWastage()
            }
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
        binding.supplierPurity.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                selectedPurityPreset()?.let { preset ->
                    binding.purity.setText(preset.purity)
                    binding.touch.setText(preset.touch)
                    applySupplierWastage()
                }
            }
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
    }

    private fun loadSuppliers() {
        lifecycleScope.launch {
            runCatching { container.stockRepository.loadSuppliers() }
                .onSuccess { loaded ->
                    suppliers = loaded
                    binding.supplier.adapter = ArrayAdapter(
                        this@AddStockActivity,
                        android.R.layout.simple_spinner_dropdown_item,
                        listOf("Choose supplier") + loaded.map { it.name },
                    )
                }
                .onFailure {
                    binding.supplier.adapter = ArrayAdapter(
                        this@AddStockActivity,
                        android.R.layout.simple_spinner_dropdown_item,
                        listOf("Suppliers unavailable"),
                    )
                    binding.error.text = "Could not load suppliers. ${it.userMessage()}"
                }
        }
    }

    private fun selectedSupplier(): SupplierDto? =
        suppliers.getOrNull(binding.supplier.selectedItemPosition - 1)

    private fun selectedPurityPreset(): SupplierPurityPreset? =
        StockEntryPolicy.purityPresets.getOrNull(binding.supplierPurity.selectedItemPosition - 1)

    private fun applySupplierWastage() {
        binding.wastagePercent.setText(
            StockEntryPolicy.supplierWastageTextFor(
                selectedSupplier(),
                selectedPurityPreset()?.supplierPurity,
            ),
        )
    }

    private fun configurePhotoInputs() {
        val required = StockEntryPolicy.photosRequired(container.authRepository.currentUser)
        binding.photoRequirement.text = if (required) {
            "Both photos are required before VIVEK can create this item."
        } else {
            "Photos are optional for admin stock entry."
        }
        binding.jewelleryPhotoButton.setOnClickListener { startPhotoCapture(PhotoTarget.JEWELLERY) }
        binding.supplierTagPhotoButton.setOnClickListener { startPhotoCapture(PhotoTarget.SUPPLIER_TAG) }
    }

    private fun startPhotoCapture(target: PhotoTarget) {
        if (!requireAddStockAccess()) return
        val directory = File(cacheDir, "stock_photos").apply { mkdirs() }
        val file = File.createTempFile("${target.filenamePrefix}-", ".jpg", directory)
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        pendingPhotoTarget = target
        pendingPhotoUri = uri
        pendingPhotoFile = file
        capturePhoto.launch(uri)
    }

    private fun uploadCapturedPhoto(target: PhotoTarget, uri: Uri, file: File?) {
        if (container.authRepository.currentUser == null) {
            lifecycleScope.launch {
                val user = restoreUser().await()
                if (StockEntryPolicy.canAddStock(user)) {
                    initializeScreen()
                    uploadCapturedPhoto(target, uri, file)
                } else {
                    file?.delete()
                    denyAddStockAccess()
                }
            }
            return
        }
        if (!requireAddStockAccess()) {
            file?.delete()
            return
        }
        when (target) {
            PhotoTarget.JEWELLERY -> {
                jewelleryPhotoUrl = null
                binding.jewelleryPhotoPreview.visibility = View.GONE
                binding.jewelleryPhotoStatus.text = "Compressing and uploading..."
            }
            PhotoTarget.SUPPLIER_TAG -> {
                supplierTagPhotoUrl = null
                binding.supplierTagPhotoPreview.visibility = View.GONE
                binding.supplierTagPhotoStatus.text = "Compressing and uploading..."
            }
        }
        photoUploadsInProgress += 1
        updatePhotoControls()
        lifecycleScope.launch {
            runCatching {
                val prepared = withContext(Dispatchers.IO) { preparePhoto(uri) }
                showPreparedPreview(target, prepared.preview)
                container.stockRepository.uploadPhoto(
                    prepared.jpeg,
                    "${target.filenamePrefix}-${UUID.randomUUID()}.jpg",
                )
            }.onSuccess { url ->
                when (target) {
                    PhotoTarget.JEWELLERY -> {
                        jewelleryPhotoUrl = url
                        binding.jewelleryPhotoStatus.text = "Jewellery photo uploaded"
                    }
                    PhotoTarget.SUPPLIER_TAG -> {
                        supplierTagPhotoUrl = url
                        binding.supplierTagPhotoStatus.text = "Supplier tag photo uploaded"
                    }
                }
            }.onFailure { error ->
                when (target) {
                    PhotoTarget.JEWELLERY -> binding.jewelleryPhotoStatus.text = "Upload failed. Take the photo again."
                    PhotoTarget.SUPPLIER_TAG -> binding.supplierTagPhotoStatus.text = "Upload failed. Take the photo again."
                }
                showError(error)
            }
            file?.delete()
            photoUploadsInProgress -= 1
            updatePhotoControls()
        }
    }

    private fun preparePhoto(uri: Uri): PreparedPhoto {
        val source = ImageDecoder.createSource(contentResolver, uri)
        val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            val width = info.size.width
            val height = info.size.height
            val longest = maxOf(width, height)
            if (longest > MAX_PHOTO_EDGE) {
                val scale = MAX_PHOTO_EDGE.toDouble() / longest
                decoder.setTargetSize(
                    (width * scale).toInt().coerceAtLeast(1),
                    (height * scale).toInt().coerceAtLeast(1),
                )
            }
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
        try {
            val jpeg = ByteArrayOutputStream().use { output ->
                check(bitmap.compress(Bitmap.CompressFormat.JPEG, PHOTO_QUALITY, output)) {
                    "Could not compress photo."
                }
                output.toByteArray()
            }
            val longest = maxOf(bitmap.width, bitmap.height)
            val preview = if (longest > MAX_PREVIEW_EDGE) {
                val scale = MAX_PREVIEW_EDGE.toDouble() / longest
                Bitmap.createScaledBitmap(
                    bitmap,
                    (bitmap.width * scale).toInt().coerceAtLeast(1),
                    (bitmap.height * scale).toInt().coerceAtLeast(1),
                    true,
                )
            } else {
                bitmap
            }
            if (preview !== bitmap) bitmap.recycle()
            return PreparedPhoto(jpeg, preview)
        } catch (error: Throwable) {
            bitmap.recycle()
            throw error
        }
    }

    private fun showPreparedPreview(target: PhotoTarget, preview: Bitmap) {
        val imageView = when (target) {
            PhotoTarget.JEWELLERY -> binding.jewelleryPhotoPreview
            PhotoTarget.SUPPLIER_TAG -> binding.supplierTagPhotoPreview
        }
        imageView.setImageBitmap(preview)
        imageView.visibility = View.VISIBLE
        when (target) {
            PhotoTarget.JEWELLERY -> binding.jewelleryPhotoStatus.text = "Uploading jewellery photo..."
            PhotoTarget.SUPPLIER_TAG -> binding.supplierTagPhotoStatus.text = "Uploading supplier tag photo..."
        }
    }

    private fun updatePhotoControls() {
        val enabled = photoUploadsInProgress == 0
        binding.jewelleryPhotoButton.isEnabled = enabled
        binding.supplierTagPhotoButton.isEnabled = enabled
        binding.createButton.isEnabled = enabled
    }

    private fun updateNet() {
        val net = number(binding.grossWeight) - number(binding.lessWeight) - number(binding.packagingWeight) - number(binding.meltingGhat)
        binding.netWeight.text = "${"%.3f".format(net.coerceAtLeast(0.0))} g"
    }

    private fun submit() {
        if (!requireAddStockAccess()) return
        if (photoUploadsInProgress > 0) {
            binding.error.text = "Wait for both photo uploads to finish."
            return
        }
        if (createdTag != null) {
            retryPrint()
            return
        }
        val request = runCatching { buildRequest() }.getOrElse { binding.error.text = it.message; return }
        binding.createButton.busy(true)
        binding.error.text = ""
        val idempotencyKey = recoveryPrefs.getString(PREF_KEY, null) ?: UUID.randomUUID().toString()
        if (!recoveryPrefs.contains(PREF_KEY) &&
            !recoveryPrefs.edit().putString(PREF_KEY, idempotencyKey).commit()
        ) {
            binding.error.text = "Could not durably save the stock operation ID. Creation was not sent."
            binding.createButton.busy(false)
            return
        }
        lifecycleScope.launch {
            runCatching { container.stockRepository.createAndQueue(request, idempotencyKey) }
                .onSuccess { result ->
                    createdTag = result.item.tagNumber
                    createdItem = result.item
                    recoveryPrefs.edit().putLong(PREF_TAG, result.item.tagNumber).apply()
                    if (result.printQueued) {
                        continueToVerification(result.item)
                    } else {
                        binding.error.text = "Tag #${result.item.tagNumber} was created, but printing was not queued: ${result.printError?.userMessage()}"
                        binding.createButton.text = "Retry print for #${result.item.tagNumber}"
                    }
                }
                .onFailure {
                    binding.error.text = "Creation result may be pending. Retry uses the same operation ID. ${it.userMessage()}"
                    binding.createButton.text = "Retry same stock creation"
                    showError(it)
                }
            binding.createButton.busy(false)
        }
    }

    private fun recoverPendingCreation() {
        val key = recoveryPrefs.getString(PREF_KEY, null) ?: return
        lifecycleScope.launch {
            runCatching { container.stockRepository.recover(key) }
                .onSuccess { item ->
                    createdTag = item.tagNumber
                    createdItem = item
                    when (item.tagWorkflowState) {
                        "tag_printed" -> {
                            binding.error.text = "Recovered tag #${item.tagNumber}. The printer confirmed it; attach the tag before verification."
                            binding.createButton.text = "Continue to verify #${item.tagNumber}"
                        }
                        "print_unknown" -> {
                            binding.error.text = "Printer delivery for #${item.tagNumber} is uncertain. Inspect the printer before requesting a reasoned reprint."
                            binding.createButton.text = "Reasoned reprint for #${item.tagNumber}"
                        }
                        else -> {
                            binding.error.text = "Recovered created tag #${item.tagNumber}. Printing still needs confirmation."
                            binding.createButton.text = "Queue print for #${item.tagNumber}"
                        }
                    }
                }.onFailure { failure ->
                    if (failure !is HttpException || failure.code() != 404) {
                        binding.error.text = "Could not check the previous stock operation. ${failure.userMessage()}"
                    }
                }
        }
    }

    private fun retryPrint() {
        val item = createdItem ?: run {
            recoverPendingCreation()
            return
        }
        if (item.tagWorkflowState == "tag_printed") {
            continueToVerification(item)
            return
        }
        if (item.tagWorkflowState == "print_unknown") {
            promptReasonedReprint(item)
            return
        }
        queuePrint(item)
    }

    private fun promptReasonedReprint(item: StockItemDto) {
        val input = EditText(this).apply { hint = "Reason after physical printer inspection" }
        AlertDialog.Builder(this)
            .setTitle("Reprint uncertain tag?")
            .setMessage("First check whether a label already printed. Reprinting writes the EPC again and requires a reason.")
            .setView(input)
            .setPositiveButton("Reprint") { _, _ ->
                val reason = input.text?.toString().orEmpty().trim()
                if (reason.isBlank()) {
                    binding.error.text = "A reprint reason is required."
                } else {
                    queuePrint(item, forceReprint = true, reason = reason)
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun queuePrint(
        item: StockItemDto,
        forceReprint: Boolean = false,
        reason: String? = null,
    ) {
        binding.createButton.busy(true)
        lifecycleScope.launch {
            val result = runCatching {
                container.stockRepository.queue(item, forceReprint, reason)
            }.getOrElse {
                binding.createButton.busy(false)
                showError(it)
                return@launch
            }
            createdItem = result.item
            if (result.printQueued) continueToVerification(result.item)
            else {
                binding.error.text = "Printing was not queued: ${result.printError?.userMessage()}"
                binding.createButton.text = "Retry print for #${item.tagNumber}"
                binding.createButton.busy(false)
            }
        }
    }

    private fun continueToVerification(item: StockItemDto) {
        recoveryPrefs.edit().clear().apply()
        showMessage("Product added. Tag #${item.tagNumber} is queued for printing. Attach it before RFID verification.")
        startActivity(Intent(this, VerifyActivity::class.java)
            .putExtra(VerifyActivity.EXTRA_TAG_NUMBER, item.tagNumber))
        finish()
    }

    private fun buildRequest(): StockCreateRequest {
        fun required(input: EditText, name: String): String = input.text?.toString().orEmpty().trim().also { require(it.isNotBlank()) { "$name is required." } }
        fun optional(input: EditText): String? = input.text?.toString()?.trim()?.takeIf(String::isNotBlank)
        fun nonNegative(input: EditText, name: String): Double = number(input).also { require(it >= 0) { "$name cannot be negative." } }
        val gross = nonNegative(binding.grossWeight, "Gross weight")
        require(gross > 0) { "Gross weight must be greater than zero." }
        val less = nonNegative(binding.lessWeight, "Less weight")
        val packaging = nonNegative(binding.packagingWeight, "Packaging weight")
        val melting = nonNegative(binding.meltingGhat, "Melting ghat")
        val net = gross - less - packaging - melting
        require(net > 0) { "Net weight must be greater than zero after deductions." }
        val pieceCount = binding.pieceCount.text?.toString()?.toIntOrNull() ?: 0
        require(pieceCount >= 1) { "Piece count must be at least one." }
        val addons = mutableListOf<StockAddonRequest>()
        fun fixedAddon(type: String, amount: Double, label: String = type) {
            if (amount > 0) addons += StockAddonRequest(type, label, amount = amount, rate = amount)
        }
        val diamond = nonNegative(binding.diamondCharges, "Diamond charges")
        val rhodium = nonNegative(binding.rhodiumCharges, "Rhodium charges")
        val hallmark = nonNegative(binding.hallmarkCharges, "Hallmark charges")
        val other = nonNegative(binding.otherCharges, "Other charges")
        val makingRate = nonNegative(binding.makingChargeRate, "Making value")
        val supplier = selectedSupplier()
        val supplierPurity = selectedPurityPreset()?.supplierPurity
        StockEntryPolicy.validateEvidence(
            container.authRepository.currentUser,
            supplier?.id,
            supplierPurity,
            binding.wastagePercent.text?.toString().orEmpty(),
            jewelleryPhotoUrl,
            supplierTagPhotoUrl,
        )?.let { throw IllegalArgumentException(it) }
        fixedAddon("Diamond", diamond)
        fixedAddon("Rhodium", rhodium)
        fixedAddon("Hallmark", hallmark)
        fixedAddon("Other", other, optional(binding.otherChargesDesc) ?: "Other")
        optional(binding.addonType)?.let { type ->
            val quantity = binding.addonQuantity.text?.toString()?.toIntOrNull() ?: 1
            require(quantity >= 1) { "Addon quantity must be at least one." }
            addons += StockAddonRequest(
                addonType = type,
                label = optional(binding.addonLabel) ?: type,
                quantity = quantity,
                weight = nonNegative(binding.addonWeight, "Addon weight"),
                rate = nonNegative(binding.addonRate, "Addon rate"),
                amount = nonNegative(binding.addonAmount, "Addon amount"),
            )
        }
        return StockCreateRequest(
            itemName = required(binding.itemName, "Item name"), category = required(binding.category, "Category"),
            subcategory = optional(binding.subcategory), purity = required(binding.purity, "Purity"), touch = required(binding.touch, "Touch"),
            grossWeightGrams = gross, lessWeightGrams = less, packagingWeightGrams = packaging, meltingGhatGrams = melting, netWeightGrams = net,
            makingCode = required(binding.makingCode, "Making code"), makingCharges = makingRate,
            diamondCharges = diamond, rhodiumCharges = rhodium,
            hallmarkCharges = hallmark, otherCharges = other,
            otherChargesDesc = optional(binding.otherChargesDesc), huid = optional(binding.huid), hasBisHallmark = binding.hasBisHallmark.isChecked,
            size = optional(binding.size), status = binding.status.selectedItem.toString(), location = binding.location.selectedItem.toString(),
            shelf = optional(binding.shelf), supplierId = supplier?.id, supplierPurity = supplierPurity,
            supplierBatch = optional(binding.supplierBatch),
            poNumber = optional(binding.poNumber), notes = optional(binding.notes),
            imageUrls = listOfNotNull(jewelleryPhotoUrl), thumbnailUrl = jewelleryPhotoUrl,
            supplierTagImageUrl = supplierTagPhotoUrl,
            metal = binding.metal.selectedItem.toString(),
            pieceCount = pieceCount,
            makingChargeType = binding.makingChargeType.selectedItem.toString(),
            makingChargeRate = makingRate,
            wastagePercent = nonNegative(binding.wastagePercent, "Wastage percent"),
            addons = addons,
        )
    }

    private fun number(input: EditText): Double = input.text?.toString()?.trim()?.toDoubleOrNull() ?: 0.0
    private fun EditText.watch(block: () -> Unit) = addTextChangedListener(object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = block()
        override fun afterTextChanged(s: Editable?) = Unit
    })

    override fun onStart() {
        super.onStart()
        container.authRepository.currentUser?.let { user ->
            if (!StockEntryPolicy.canAddStock(user)) denyAddStockAccess()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_PENDING_TARGET, pendingPhotoTarget?.name)
        outState.putString(STATE_PENDING_URI, pendingPhotoUri?.toString())
        outState.putString(STATE_PENDING_FILE, pendingPhotoFile?.name)
        outState.putString(STATE_JEWELLERY_URL, jewelleryPhotoUrl)
        outState.putString(STATE_SUPPLIER_TAG_URL, supplierTagPhotoUrl)
    }

    private fun restoreActivityState(state: Bundle?) {
        if (state == null) return
        pendingPhotoTarget = state.getString(STATE_PENDING_TARGET)?.let { name ->
            runCatching { PhotoTarget.valueOf(name) }.getOrNull()
        }
        pendingPhotoUri = state.getString(STATE_PENDING_URI)?.let(Uri::parse)
        pendingPhotoFile = state.getString(STATE_PENDING_FILE)?.let { name ->
            File(File(cacheDir, "stock_photos"), name)
        }
        jewelleryPhotoUrl = state.getString(STATE_JEWELLERY_URL)
        supplierTagPhotoUrl = state.getString(STATE_SUPPLIER_TAG_URL)
    }

    private fun restoreEvidenceStatus() {
        if (!jewelleryPhotoUrl.isNullOrBlank()) {
            binding.jewelleryPhotoStatus.text = "Jewellery photo uploaded"
        }
        if (!supplierTagPhotoUrl.isNullOrBlank()) {
            binding.supplierTagPhotoStatus.text = "Supplier tag photo uploaded"
        }
    }

    private fun requireAddStockAccess(): Boolean {
        if (!requireScannerSession()) return false
        if (StockEntryPolicy.canAddStock(container.authRepository.currentUser)) return true
        denyAddStockAccess()
        return false
    }

    private fun denyAddStockAccess() {
        if (accessRedirected) return
        accessRedirected = true
        if (container.authRepository.currentUser == null) {
            requireScannerSession()
            return
        }
        showMessage("Your account does not have permission to add stock.")
        returnHome()
    }

    private fun restoreUser(): Deferred<UserDto?> = restoredUser ?: lifecycleScope.async {
        container.authRepository.currentUser ?: runCatching {
            container.authRepository.restore()
        }.getOrNull()
    }.also { restoredUser = it }

    companion object {
        private const val PREF_KEY = "pending_idempotency_key"
        private const val PREF_TAG = "pending_tag_number"
        private const val MAX_PHOTO_EDGE = 1920
        private const val MAX_PREVIEW_EDGE = 640
        private const val PHOTO_QUALITY = 85
        private const val STATE_PENDING_TARGET = "pending_photo_target"
        private const val STATE_PENDING_URI = "pending_photo_uri"
        private const val STATE_PENDING_FILE = "pending_photo_file"
        private const val STATE_JEWELLERY_URL = "jewellery_photo_url"
        private const val STATE_SUPPLIER_TAG_URL = "supplier_tag_photo_url"
    }

    private data class PreparedPhoto(val jpeg: ByteArray, val preview: Bitmap)

    private enum class PhotoTarget(val filenamePrefix: String) {
        JEWELLERY("jewellery"),
        SUPPLIER_TAG("supplier-tag"),
    }
}
