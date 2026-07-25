package com.navrang.rfidscanner

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory

class NavrangScannerApp : Application(), ImageLoaderFactory {
    val container: AppContainer by lazy { AppContainer(this) }

    override fun newImageLoader(): ImageLoader = ImageLoader.Builder(this)
        .okHttpClient(container.apiClient.client)
        .crossfade(true)
        .build()
}
