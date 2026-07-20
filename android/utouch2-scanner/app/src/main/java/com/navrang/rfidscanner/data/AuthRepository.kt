package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.LoginRequest
import com.navrang.rfidscanner.network.NavrangApi
import com.navrang.rfidscanner.network.SessionCookieJar
import com.navrang.rfidscanner.network.UserDto

class AuthRepository(private val api: NavrangApi, private val cookies: SessionCookieJar) {
    var currentUser: UserDto? = null
        private set

    suspend fun login(username: String, password: String): UserDto {
        cookies.clear()
        val response = api.login(LoginRequest(username.trim(), password, rememberMe = true))
        check(cookies.hasSession()) { "Login did not establish a secure cookie session." }
        requireScannerPermissions(response.user)
        currentUser = response.user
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

    companion object {
        fun hasScannerPermissions(user: UserDto): Boolean = user.role == "admin" ||
            ("inventory_read" in user.allowedModules && "inventory_write" in user.allowedModules)

        fun requireScannerPermissions(user: UserDto) {
            require(hasScannerPermissions(user)) {
                "This account needs both Inventory Read and Inventory Write permissions."
            }
        }
    }
}
