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
import retrofit2.HttpException

class RfidRepositoryTest {
    private lateinit var server: MockWebServer
    @Before fun setup() { server = MockWebServer(); server.start() }
    @After fun teardown() { server.shutdown() }

    @Test fun exactCleanScanUsesProofBeforePatch() = runTest {
        val stock = """{"id":"14001","tag_number":14001,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom","rfid_epc":"4E4A00014001","rfid_tid":"E28011"}"""
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"present":[$stock],"missing":[],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{"14001":"abcdefghijklmnopqrstuvwxyz123456"}}"""))
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(stock))
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)
        val outcome = repository.verify(14001, "4e4a00014001", "E28011")
        assertTrue(outcome is VerifyOutcome.Verified)
        assertEquals("/api/stock/rfid/scan", server.takeRequest().path)
        assertEquals("/api/stock/14001/rfid", server.takeRequest().path)
    }

    @Test fun wrongEpcNeverCallsServer() = runTest {
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)
        val outcome = repository.verify(14001, "4E4A00014002", "E28011")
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

    @Test fun conflictReconcilesWhenTheExactChipWasAlreadySaved() = runTest {
        val stock = """{"id":"14001","tag_number":14001,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom","rfid_epc":"4E4A00014001","rfid_tid":"E28011","tag_workflow_required":true,"tag_workflow_state":"attached_tallied"}"""
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"present":[$stock],"missing":[],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{"14001":"abcdefghijklmnopqrstuvwxyz123456"}}"""))
        server.enqueue(MockResponse().setResponseCode(409).setHeader("Content-Type", "application/json").setBody("""{"detail":"Wait for the printer to confirm the tag"}"""))
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(stock))
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)

        val outcome = repository.verify(14001, "4E4A00014001", "E28011")

        assertEquals(
            VerifyOutcome.Verified(
                item = (outcome as VerifyOutcome.Verified).item,
                reconciled = true,
            ),
            outcome,
        )
        assertEquals("/api/stock/rfid/scan", server.takeRequest().path)
        assertEquals("/api/stock/14001/rfid", server.takeRequest().path)
        assertEquals("/api/stock/14001", server.takeRequest().path)
    }

    @Test fun conflictStillFailsWhenADifferentChipWasSaved() = runTest {
        val scanned = """{"id":"14001","tag_number":14001,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom","rfid_epc":"4E4A00014001","rfid_tid":"E28011"}"""
        val saved = """{"id":"14001","tag_number":14001,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom","rfid_epc":"4E4A00014001","rfid_tid":"E28022","tag_workflow_required":true,"tag_workflow_state":"attached_tallied"}"""
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"present":[$scanned],"missing":[],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{"14001":"abcdefghijklmnopqrstuvwxyz123456"}}"""))
        server.enqueue(MockResponse().setResponseCode(409).setHeader("Content-Type", "application/json").setBody("""{"detail":"This product is already linked to a different RFID chip"}"""))
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(saved))
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)

        val failure = runCatching {
            repository.verify(14001, "4E4A00014001", "E28011")
        }.exceptionOrNull()

        assertTrue(failure is HttpException)
        assertEquals(409, (failure as HttpException).code())
    }

    @Test fun numericSearchFallsBackToTextSearchWhenTagNumberIsMissing() = runTest {
        val stock = """{"id":"14001","tag_number":14001,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom"}"""
        server.enqueue(MockResponse().setResponseCode(404).setHeader("Content-Type", "application/json").setBody("""{"detail":"not found"}"""))
        server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"items":[$stock],"total":1,"page":1,"page_size":20,"total_pages":1}"""))
        val repository = RfidRepository(ApiClient(server.url("api/").toString()).api)

        val items = repository.search("14001")

        assertEquals(listOf(14001L), items.map { it.tagNumber })
        assertEquals("/api/stock/14001", server.takeRequest().path)
        assertTrue(server.takeRequest().path!!.startsWith("/api/stock?page=1&page_size=20"))
    }
}
