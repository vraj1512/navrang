package com.navrang.rfidscanner.ui.stock

import android.content.Intent
import android.app.AlertDialog
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.widget.ArrayAdapter
import android.widget.EditText
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityAddStockBinding
import com.navrang.rfidscanner.network.StockCreateRequest
import com.navrang.rfidscanner.network.StockAddonRequest
import com.navrang.rfidscanner.network.StockItemDto
import com.navrang.rfidscanner.network.userMessage
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.showError
import com.navrang.rfidscanner.ui.showMessage
import com.navrang.rfidscanner.ui.requireScannerSession
import com.navrang.rfidscanner.ui.returnHome
import com.navrang.rfidscanner.ui.verify.VerifyActivity
import kotlinx.coroutines.launch
import retrofit2.HttpException
import java.util.UUID

class AddStockActivity : AppCompatActivity() {
    private lateinit var binding: ActivityAddStockBinding
    private var createdTag: Long? = null
    private var createdItem: StockItemDto? = null
    private val recoveryPrefs by lazy {
        getSharedPreferences("stock_create_recovery", MODE_PRIVATE)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityAddStockBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.backButton.setOnClickListener { returnHome() }
        binding.status.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("pending_hallmark", "sent_for_hallmarking", "in_stock", "reserved", "on_approval", "returned", "damaged"))
        binding.location.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("showroom", "vault", "karigar", "other"))
        binding.metal.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("Gold"))
        binding.makingChargeType.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
            listOf("Fixed", "/g", "%"))
        listOf(binding.grossWeight, binding.lessWeight, binding.packagingWeight, binding.meltingGhat).forEach { it.watch { updateNet() } }
        binding.createButton.setOnClickListener { submit() }
        recoverPendingCreation()
    }

    private fun updateNet() {
        val net = number(binding.grossWeight) - number(binding.lessWeight) - number(binding.packagingWeight) - number(binding.meltingGhat)
        binding.netWeight.text = "${"%.3f".format(net.coerceAtLeast(0.0))} g"
    }

    private fun submit() {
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
        require(net >= 0) { "Less, packaging, and melting weights cannot exceed gross weight." }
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
            shelf = optional(binding.shelf), supplierId = optional(binding.supplierId), supplierBatch = optional(binding.supplierBatch),
            poNumber = optional(binding.poNumber), notes = optional(binding.notes),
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
        requireScannerSession()
    }

    companion object {
        private const val PREF_KEY = "pending_idempotency_key"
        private const val PREF_TAG = "pending_tag_number"
    }
}
