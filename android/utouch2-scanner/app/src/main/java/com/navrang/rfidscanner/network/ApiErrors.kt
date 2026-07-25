package com.navrang.rfidscanner.network

import org.json.JSONObject
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

private fun HttpException.serverDetail(): String? = runCatching {
    response()?.errorBody()?.string()
        ?.takeIf(String::isNotBlank)
        ?.let { JSONObject(it).optString("detail").trim() }
        ?.takeIf(String::isNotBlank)
}.getOrNull()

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
