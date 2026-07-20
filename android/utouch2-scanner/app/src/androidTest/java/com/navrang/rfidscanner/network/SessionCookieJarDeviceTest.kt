package com.navrang.rfidscanner.network

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.Cookie
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith

/** Exercises the real Android Keystore path without emitting the cookie value. */
@RunWith(AndroidJUnit4::class)
class SessionCookieJarDeviceTest {
    @Test
    fun encryptedCookieSurvivesJarRecreation() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.deleteSharedPreferences("navrang_session")
        val url = "https://api.example.test/api/auth/login".toHttpUrl()
        val first = SessionCookieJar(context)
        first.saveFromResponse(
            url,
            listOf(
                Cookie.Builder()
                    .name("access_token")
                    .value("device-test-token")
                    .httpOnly()
                    .secure()
                    .path("/")
                    .domain(url.host)
                    .build(),
            ),
        )

        val stored = context.getSharedPreferences("navrang_session", 0)
            .getString("encrypted_cookies", null)
        assertNotNull(stored)
        assertFalse(stored.orEmpty().contains("device-test-token"))

        val restored = SessionCookieJar(context).loadForRequest(url)
        assertEquals("device-test-token", restored.single().value)
        context.deleteSharedPreferences("navrang_session")
    }
}
