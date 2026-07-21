package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.ApiClient
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class RfidRepositoryTest {
    private lateinit var server: MockWebServer
    @Before fun setup() { server = MockWebServer(); server.start() }
    @After fun teardown() { server.shutdown() }

    @Test fun exactCleanScanUsesProofBeforePatch() = runTest {
        val stock = """{"id":"14001","tag_number":14001,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom","rfid_epc":"0000000000000000000036B1","rfid_tid":"E28011"}"""
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"present":[$stock],"missing":[],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{"14001":"abcdefghijklmnopqrstuvwxyz123456"}}"""))
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(stock))
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)
        val outcome = repository.verify(14001, "0000000000000000000036b1", "E28011")
        assertTrue(outcome is VerifyOutcome.Verified)
        assertEquals("/api/stock/rfid/scan", server.takeRequest().path)
        assertEquals("/api/stock/14001/rfid", server.takeRequest().path)
    }

    @Test fun wrongEpcNeverCallsServer() = runTest {
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)
        val outcome = repository.verify(14001, "0000000000000000000036B2", "E28011")
        assertTrue(outcome is VerifyOutcome.Rejected)
        assertEquals(0, server.requestCount)
    }

    @Test fun freshHiggs10FactoryEpcExplainsThatPrintingMustHappenFirst() = runTest {
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)

        val outcome = repository.verify(
            14001,
            "00000000000000000000000000000000",
            "E2801105200074523D189ABC",
        )

        assertEquals(
            VerifyOutcome.Rejected(
                "This label still has its 128-bit factory EPC. Print and encode it first, then scan it again.",
            ),
            outcome,
        )
        assertEquals(0, server.requestCount)
    }
}
