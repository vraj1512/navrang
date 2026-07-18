package com.navrang.rfidscanner.network

import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

fun Throwable.userMessage(): String = when (this) {
    is SocketTimeoutException -> "The server did not respond in time."
    is IOException -> "Network unavailable. Check Wi-Fi and try again."
    is HttpException -> when (code()) {
        401 -> "Session expired. Sign in again."
        403 -> "This account does not have permission for this action."
        404 -> "Record not found."
        409 -> "The record changed. Refresh and try again."
        else -> "Server rejected the request (${code()})."
    }
    else -> message ?: "Unexpected error."
}

fun Throwable.isAmbiguousNetworkFailure(): Boolean =
    this is SocketTimeoutException ||
        this is IOException ||
        (this is HttpException && code() in 500..599)
