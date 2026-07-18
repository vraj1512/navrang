package com.navrang.rfidscanner.network

import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test

class ApiClientTest {
    private lateinit var server: MockWebServer
    @Before fun setup() { server = MockWebServer(); server.start() }
    @After fun teardown() { server.shutdown() }

    @Test fun loginStoresCookieAndMutationSendsCsrfHeader() = runTest {
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json")
            .setHeader("Set-Cookie", "access_token=secret; Path=/; HttpOnly")
            .setBody("""{"message":"Login successful","user":{"id":"1","username":"scan","full_name":"Scanner","role":"admin","allowed_modules":[]}}"""))
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"message":"ok"}"""))
        val client = ApiClient(server.url("api/").toString())
        client.api.login(LoginRequest("scan", "password"))
        client.api.logout()
        server.takeRequest()
        val logout = server.takeRequest()
        assertNotNull(logout.getHeader("Cookie"))
        assertEquals("XMLHttpRequest", logout.getHeader("X-Requested-With"))
    }
}
