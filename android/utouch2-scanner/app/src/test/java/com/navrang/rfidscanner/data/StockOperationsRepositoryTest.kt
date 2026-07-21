package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.ApiClient
import com.navrang.rfidscanner.scanner.RfidTagRead
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class StockOperationsRepositoryTest {
    private lateinit var server: MockWebServer

    @Before fun setup() {
        server = MockWebServer()
        server.start()
    }

    @After fun teardown() = server.shutdown()

    @Test fun loadBatchUsesBatchFilterAndReturnsProducts() = runTest {
        server.enqueue(json("""{"items":[${stock(14001)}],"total":1,"page":1,"page_size":100,"total_pages":1}"""))
        val repository = repository()

        val items = repository.loadBatch(" MIX-JUL-21 ")

        assertEquals(listOf(14001L), items.map { it.tagNumber })
        val request = server.takeRequest()
        assertEquals("/api/stock?page=1&page_size=100&batch_id=MIX-JUL-21", request.path)
    }

    @Test fun verifyBatchScansThenBulkPatchesOnlyCertifiedTags() = runTest {
        val proof = "abcdefghijklmnopqrstuvwxyz123456"
        server.enqueue(json("""{"present":[${stock(14001)}],"missing":[{"tag_number":14002,"expected_epc":"0000000000000000000036B2"}],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{"14001":"$proof"}}"""))
        server.enqueue(json("""{"verified":[${stock(14001, verified = true)}],"failed":[]}"""))
        val repository = repository()

        val result = repository.verifyPrintedBatch(
            listOf(14001, 14002),
            listOf(RfidTagRead("0000000000000000000036B1", "E2801105200074523D189ABC")),
        )

        assertEquals(listOf(14001L), result.verified.map { it.tagNumber })
        assertEquals(listOf(14002L), result.remainingTagNumbers)
        assertEquals("/api/stock/rfid/scan", server.takeRequest().path)
        val patch = server.takeRequest()
        assertEquals("PATCH", patch.method)
        assertEquals("/api/stock/rfid/bulk", patch.path)
        assertTrue(patch.body.readUtf8().contains("\"verification_token\":\"$proof\""))
    }

    @Test fun verifyBatchSavesGoodTidAndLeavesMissingTidForRescan() = runTest {
        val proof = "abcdefghijklmnopqrstuvwxyz123456"
        server.enqueue(json("""{"present":[${stock(14001)}],"missing":[{"tag_number":14002,"expected_epc":"0000000000000000000036B2"}],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{"14001":"$proof"}}"""))
        server.enqueue(json("""{"verified":[${stock(14001, verified = true)}],"failed":[]}"""))
        val repository = repository()

        val result = repository.verifyPrintedBatch(
            listOf(14001, 14002),
            listOf(
                RfidTagRead("0000000000000000000036B1", "E2801105200074523D189ABC"),
                RfidTagRead("0000000000000000000036B2", ""),
            ),
        )

        assertEquals(listOf(14001L), result.verified.map { it.tagNumber })
        assertEquals(listOf(14002L), result.remainingTagNumbers)
        assertTrue(result.wrongDetails.single().contains("TID was not read"))
        val scanRequest = server.takeRequest()
        val scanBody = scanRequest.body.readUtf8()
        assertTrue(scanBody.contains("0000000000000000000036B1"))
        assertTrue(!scanBody.contains("0000000000000000000036B2"))
        assertEquals("/api/stock/rfid/bulk", server.takeRequest().path)
    }

    @Test fun locationAssignmentSendsNormalizedEpcAndTid() = runTest {
        server.enqueue(json("""{"location_name":"Display Tray 1","assigned":[${stock(14001)}],"rejected":[]}"""))
        val repository = repository()

        val result = repository.assignLocation(
            "  Display   Tray 1  ",
            listOf(RfidTagRead("0000 0000 0000 0000 0000 36b1", "e280 1105")),
        )

        assertEquals("Display Tray 1", result.locationName)
        assertEquals(1, result.assigned.size)
        val request = server.takeRequest()
        assertEquals("PATCH", request.method)
        assertEquals("/api/stock/location/bulk", request.path)
        val body = request.body.readUtf8()
        assertTrue(body.contains("\"location_name\":\"Display Tray 1\""))
        assertTrue(body.contains("\"0000000000000000000036B1\":\"E2801105\""))
    }

    @Test fun locationPreviewKeepsGoodReadsAndReportsMissingTidWithoutSaving() = runTest {
        server.enqueue(json("""{"present":[${stock(14001, verified = true)}],"missing":[],"unexpected":[],"invalid":[],"duplicate_epcs":[],"verification_tokens":{}}"""))
        val repository = repository()

        val preview = repository.previewLocation(
            "  Display   Tray 1 ",
            listOf(
                RfidTagRead("0000000000000000000036B1", "E2801105200074523D189ABC"),
                RfidTagRead("0000000000000000000036B2", ""),
            ),
        )

        assertEquals("Display Tray 1", preview.locationName)
        assertEquals(listOf(14001L), preview.items.map { it.tagNumber })
        assertEquals(listOf("0000000000000000000036B1"), preview.reads.map { it.epc })
        assertTrue(preview.rejectedDetails.single().contains("TID was not read"))
        val request = server.takeRequest()
        assertEquals("/api/stock/rfid/scan", request.path)
        assertTrue(request.body.readUtf8().contains("0000000000000000000036B1"))
        assertEquals(1, server.requestCount)
    }

    @Test fun locationPreviewRejectsDuplicateEpcChipsWithoutCallingErp() = runTest {
        val repository = repository()
        val epc = "0000000000000000000036B1"

        val preview = repository.previewLocation(
            "Ring Box 4",
            listOf(
                RfidTagRead(epc, "E2801105200074523D189ABC"),
                RfidTagRead(epc, "E2801105200074523D189ABD"),
            ),
        )

        assertTrue(preview.items.isEmpty())
        assertTrue(preview.reads.isEmpty())
        assertTrue(preview.rejectedDetails.single().contains("duplicate EPC"))
        assertEquals(0, server.requestCount)
    }

    @Test fun batchVerificationPreservesDuplicateEpcAsMissingWithoutCallingErp() = runTest {
        val repository = repository()
        val epc = "0000000000000000000036B1"

        val result = repository.verifyPrintedBatch(
            listOf(14001),
            listOf(
                RfidTagRead(epc, "E2801105200074523D189ABC"),
                RfidTagRead(epc, "E2801105200074523D189ABD"),
            ),
        )

        assertTrue(result.verified.isEmpty())
        assertEquals(listOf(14001L), result.remainingTagNumbers)
        assertTrue(result.wrongDetails.single().contains("Duplicate EPC"))
        assertEquals(0, server.requestCount)
    }

    @Test fun locationAssignmentRejectsMissingTidBeforeNetwork() = runTest {
        val repository = repository()

        val error = runCatching {
            repository.assignLocation("Ring Box 4", listOf(RfidTagRead("0000000000000000000036B1", "")))
        }.exceptionOrNull()

        assertTrue(error is IllegalArgumentException)
        assertEquals(0, server.requestCount)
    }

    private fun repository() = StockOperationsRepository(ApiClient(server.url("api/").toString()).api)

    private fun json(body: String) = MockResponse().setHeader("Content-Type", "application/json").setBody(body)

    private fun stock(tag: Long, verified: Boolean = false): String = """
        {"id":"$tag","tag_number":$tag,"item_name":"Test Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":2.0,"net_weight_grams":2.0,"making_code":"A","status":"in_stock","location":"showroom","rfid_epc":"0000000000000000000036B1","rfid_tid":${if (verified) "\"E2801105200074523D189ABC\"" else "null"},"tag_verified_at":${if (verified) "\"2026-07-21T10:00:00\"" else "null"},"tag_workflow_state":${if (verified) "\"attached_tallied\"" else "\"tag_printed\""}}
    """.trimIndent()
}
