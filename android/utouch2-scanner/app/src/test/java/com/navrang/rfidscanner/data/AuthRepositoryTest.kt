package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.UserDto
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthRepositoryTest {
    @Test fun adminAlwaysHasScannerAccess() {
        assertTrue(AuthRepository.hasScannerPermissions(user("admin", emptyList())))
    }

    @Test fun staffNeedsBothExactInventoryPermissions() {
        assertTrue(AuthRepository.hasScannerPermissions(user("staff", listOf("inventory_read", "inventory_write"))))
        assertFalse(AuthRepository.hasScannerPermissions(user("staff", listOf("inventory"))))
        assertFalse(AuthRepository.hasScannerPermissions(user("staff", listOf("inventory_read"))))
    }

    private fun user(role: String, modules: List<String>) = UserDto("1", "scanner", "Scanner", role, modules)
}
