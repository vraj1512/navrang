package com.navrang.rfidscanner.network

import org.json.JSONObject
import org.json.JSONArray
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

private fun HttpException.serverDetail(): String? = runCatching {
    val raw = response()?.errorBody()?.string()?.takeIf(String::isNotBlank) ?: return@runCatching null
    fastapiDetail(raw)
}.getOrNull()

internal fun fastapiDetail(raw: String): String? {
    val json = JSONObject(raw)
    return when (val detail = json.opt("detail")) {
        is String -> detail.trim().takeIf(String::isNotBlank)
        is JSONArray -> (0 until detail.length()).mapNotNull { index ->
            when (val item = detail.opt(index)) {
                is String -> item.trim().takeIf(String::isNotBlank)
                is JSONObject -> item.optString("msg").trim().takeIf(String::isNotBlank)
                else -> null
            }
        }.firstOrNull()
        else -> null
    }
}

fun Throwable.userMessage(): String = when (this) {
    is SocketTimeoutException -> "The server did not respond in time."
    is IOException -> "Network unavailable. Check Wi-Fi and try again."
    is HttpException -> when (code()) {
        401 -> "Session expired. Sign in again."
        403 -> "This account does not have permission for this action."
        404 -> "Record not found."
        409 -> serverDetail() ?: "The record changed. Refresh and try again."
        else -> serverDetail() ?: "Server rejected the request (${code()})."
    }
    else -> message ?: "Unexpected error."
}

fun Throwable.isAmbiguousNetworkFailure(): Boolean =
    this is SocketTimeoutException ||
        this is IOException ||
        (this is HttpException && code() in 500..599)
