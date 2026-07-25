package com.navrang.rfidscanner.ui

import com.navrang.rfidscanner.BuildConfig

fun apiImageUrl(imageUrl: String?): String? {
    val raw = imageUrl?.trim()?.takeIf(String::isNotBlank) ?: return null
    val base = BuildConfig.API_BASE_URL.trimEnd('/')
    val origin = base.removeSuffix("/api")
    val filename = when {
        raw.startsWith("/api/images/") -> raw.substringAfterLast('/')
        raw.contains("/api/images/") -> raw.substringAfter("/api/images/").substringBefore('?')
        else -> raw.substringAfterLast('/').substringBefore('?')
    }.takeIf(String::isNotBlank) ?: return null
    return "$origin/api/images/$filename"
}
