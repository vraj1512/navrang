package com.navrang.rfidscanner

import android.content.Context
import com.navrang.rfidscanner.data.AuthRepository
import com.navrang.rfidscanner.data.RfidRepository
import com.navrang.rfidscanner.data.StockRepository
import com.navrang.rfidscanner.data.StockOperationsRepository
import com.navrang.rfidscanner.data.TallyRepository
import com.navrang.rfidscanner.network.ApiClient
import com.navrang.rfidscanner.scanner.ScannerFactory
import com.navrang.rfidscanner.scanner.UhfScanner

class AppContainer(context: Context) {
    val apiClient = ApiClient(BuildConfig.API_BASE_URL, context.applicationContext)
    val authRepository = AuthRepository(apiClient.api, apiClient.cookieJar, context.applicationContext)
    val rfidRepository = RfidRepository(apiClient.api)
    val stockRepository = StockRepository(apiClient.api)
    val stockOperationsRepository = StockOperationsRepository(apiClient.api)
    val tallyRepository = TallyRepository(apiClient.api)
    val scanner: UhfScanner = ScannerFactory.create(context.applicationContext)
    val barcodeScanner = com.navrang.rfidscanner.scanner.SeuicBarcodeScanner()
}
