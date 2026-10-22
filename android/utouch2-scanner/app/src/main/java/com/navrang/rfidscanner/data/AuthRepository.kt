package com.navrang.rfidscanner.data

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.navrang.rfidscanner.network.LoginRequest
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.SessionCookieJar
import com.navrang.rfidscanner.network.UserDto

class AuthRepository(
    private val api: NavrangApi,
    private val cookies: SessionCookieJar,
    context: Context
) {
    var currentUser: UserDto? = null
        private set

    private val rememberPrefs: SharedPreferences = runCatching {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "navrang_remember_me",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }.getOrElse {
        Log.w(TAG, "Encrypted remember-me unavailable, fallback to plain SharedPrefs", it)
        context.getSharedPreferences("navrang_remember_me_plain", Context.MODE_PRIVATE)
    }

    suspend fun login(username: String, password: String, rememberMe: Boolean): UserDto {
        cookies.clear()
        val response = api.login(LoginRequest(username.trim(), password, rememberMe = rememberMe))
        check(cookies.hasSession()) { "Login did not establish a secure cookie session." }
        requireScannerPermissions(response.user)
        currentUser = response.user
        if (rememberMe) saveRememberMe(username, password) else clearRememberMe()
        return response.user
    }

    suspend fun restore(): UserDto? {
        if (!cookies.hasSession()) return null
        return runCatching { api.me().also(::requireScannerPermissions) }
            .onSuccess { currentUser = it }
            .onFailure { clear() }
            .getOrNull()
    }

    suspend fun probe(): UserDto = api.me().also { currentUser = it }

    suspend fun logout() {
        runCatching { api.logout() }
        clear()
    }

    fun clear() {
        currentUser = null
        cookies.clear()
    }

    fun getRememberedCredentials(): Pair<String, String>? {
        val savedAt = rememberPrefs.getLong(KEY_SAVED_AT, 0L)
        if (savedAt == 0L || System.currentTimeMillis() - savedAt > REMEMBER_DURATION_MS) {
            clearRememberMe()
            return null
        }
        val username = rememberPrefs.getString(KEY_USERNAME, null)
        val password = rememberPrefs.getString(KEY_PASSWORD, null)
        return if (!username.isNullOrBlank() && !password.isNullOrBlank()) username to password else null
    }

    private fun saveRememberMe(username: String, password: String) {
        rememberPrefs.edit()
            .putString(KEY_USERNAME, username)
            .putString(KEY_PASSWORD, password)
            .putLong(KEY_SAVED_AT, System.currentTimeMillis())
            .apply()
    }

    fun clearRememberMe() {
        rememberPrefs.edit().clear().apply()
    }

    companion object {
        fun hasScannerPermissions(user: UserDto): Boolean = user.role == "admin" ||
            ("inventory_read" in user.allowedModules && "inventory_write" in user.allowedModules)

        fun requireScannerPermissions(user: UserDto) {
            require(hasScannerPermissions(user)) {
                "This account needs both Inventory Read and Inventory Write permissions."
            }
        }

        private const val KEY_USERNAME = "username"
        private const val KEY_PASSWORD = "password"
        private const val KEY_SAVED_AT = "saved_at"
        private const val REMEMBER_DURATION_MS = 30L * 24 * 60 * 60 * 1000 // 30 days
        private const val TAG = "AuthRepository"
    }
}
