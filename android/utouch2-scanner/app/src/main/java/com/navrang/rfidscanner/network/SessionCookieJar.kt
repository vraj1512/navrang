package com.navrang.rfidscanner.network

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec

class SessionCookieJar(context: Context? = null) : CookieJar {
    private val prefs = context?.getSharedPreferences("navrang_session", Context.MODE_PRIVATE)
    private val cookies = mutableListOf<Cookie>()

    init {
        val stored = prefs?.getString(KEY_COOKIES, null)
        val raw = decrypt(stored)
        if (!stored.isNullOrBlank() && raw == null) {
            Log.w(TAG, "Encrypted session cookie could not be decrypted; clearing persisted session")
            prefs?.edit()?.remove(KEY_COOKIES)?.commit()
        }
        if (!raw.isNullOrBlank()) runCatching {
            val array = JSONArray(raw)
            repeat(array.length()) { index ->
                val row = array.getJSONObject(index)
                val value = row.optString("value")
                val domain = row.optString("domain")
                if (value.isNotBlank() && domain.isNotBlank()) {
                    cookies += Cookie.Builder()
                        .name(row.optString("name"))
                        .value(value)
                        .domain(domain)
                        .path(row.optString("path", "/"))
                        .expiresAt(row.optLong("expiresAt", Long.MAX_VALUE))
                        .apply { if (row.optBoolean("secure")) secure(); if (row.optBoolean("httpOnly")) httpOnly() }
                        .build()
                }
            }
        }.onFailure { prefs?.edit()?.remove(KEY_COOKIES)?.apply() }
    }

    @Synchronized
    override fun saveFromResponse(url: HttpUrl, incoming: List<Cookie>) {
        incoming.forEach { cookie ->
            cookies.removeAll { it.name == cookie.name && it.domain == cookie.domain && it.path == cookie.path }
            if (cookie.expiresAt > System.currentTimeMillis()) cookies += cookie
        }
        persist()
    }

    @Synchronized
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        cookies.removeAll { it.expiresAt <= System.currentTimeMillis() }
        return cookies.filter { it.matches(url) }
    }

    @Synchronized fun clear() {
        cookies.clear()
        prefs?.edit()?.remove(KEY_COOKIES)?.commit()
    }
    @Synchronized fun hasSession(): Boolean = cookies.any { it.name == "access_token" }

    private fun persist() {
        prefs ?: return
        val array = JSONArray()
        cookies.forEach { cookie ->
            array.put(JSONObject().apply {
                put("name", cookie.name)
                put("value", cookie.value)
                put("domain", cookie.domain)
                put("path", cookie.path)
                put("expiresAt", cookie.expiresAt)
                put("secure", cookie.secure)
                put("httpOnly", cookie.httpOnly)
            })
        }
        val encrypted = encrypt(array.toString())
        if (encrypted == null) {
            Log.w(TAG, "Encrypted session cookie persistence unavailable")
        } else if (!prefs.edit().putString(KEY_COOKIES, encrypted).commit()) {
            Log.w(TAG, "Encrypted session cookie commit failed")
        }
    }

    private fun encrypt(value: String): String? = try {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        val iv = ByteArray(IV_LENGTH).also(SecureRandom()::nextBytes)
        cipher.init(Cipher.ENCRYPT_MODE, key(), GCMParameterSpec(TAG_LENGTH_BITS, iv))
        val ciphertext = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        "${Base64.encodeToString(iv, Base64.NO_WRAP)}.${Base64.encodeToString(ciphertext, Base64.NO_WRAP)}"
    } catch (error: Exception) {
        Log.w(TAG, "Encrypted session cookie encryption failed (${error.javaClass.simpleName})")
        null
    }

    private fun decrypt(value: String?): String? = runCatching {
        if (value.isNullOrBlank()) return null
        val parts = value.split('.', limit = 2)
        if (parts.size != 2) return null
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_LENGTH_BITS, iv))
        String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }.getOrNull()

    private fun key(): java.security.Key {
        val store = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (!store.containsAlias(KEY_ALIAS)) {
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE).apply {
                init(
                    KeyGenParameterSpec.Builder(
                        KEY_ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                    )
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .build(),
                )
            }.generateKey()
        }
        return store.getKey(KEY_ALIAS, null) ?: error("Android Keystore returned no session key")
    }

    companion object {
        private const val KEY_COOKIES = "encrypted_cookies"
        private const val KEY_ALIAS = "navrang_session_cookie_key"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_LENGTH = 12
        private const val TAG_LENGTH_BITS = 128
        private const val TAG = "SessionCookieJar"
    }
}
