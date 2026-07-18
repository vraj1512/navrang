package com.navrang.rfidscanner

import android.app.Application

class NavrangScannerApp : Application() {
    val container: AppContainer by lazy { AppContainer(this) }
}
