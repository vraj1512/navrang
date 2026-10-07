package com.navrang.rfidscanner.network

import com.squareup.moshi.JsonReader
import okio.Buffer
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

private fun HttpException.serverDetail(): String? = runCatching {
    val raw = response()?.errorBody()?.string()?.takeIf(String::isNotBlank) ?: return@runCatching null
    fastapiDetail(raw)
}.getOrNull()

internal fun fastapiDetail(raw: String): String? {
    val reader = JsonReader.of(Buffer().writeUtf8(raw))
    if (reader.peek() != JsonReader.Token.BEGIN_OBJECT) return null
    reader.beginObject()
    var detail: String? = null
    while (reader.hasNext()) {
        if (reader.nextName() == "detail") {
            detail = readDetail(reader)
        } else {
            reader.skipValue()
        }
    }
    reader.endObject()
    return detail
}

private fun readDetail(reader: JsonReader): String? = when (reader.peek()) {
    JsonReader.Token.STRING -> reader.nextString().trim().takeIf(String::isNotBlank)
    JsonReader.Token.BEGIN_ARRAY -> {
        reader.beginArray()
        var first: String? = null
        while (reader.hasNext()) {
            val current = readDetail(reader)
            if (first == null) first = current
        }
        reader.endArray()
        first
    }
    JsonReader.Token.BEGIN_OBJECT -> {
        reader.beginObject()
        var message: String? = null
        while (reader.hasNext()) {
            if (reader.nextName() == "msg") {
                message = reader.nextString().trim().takeIf(String::isNotBlank)
            } else {
                reader.skipValue()
            }
        }
        reader.endObject()
        message
    }
    else -> {
        reader.skipValue()
        null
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
