package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.ApiClient
import com.navrang.rfidscanner.scanner.RfidTagRead
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class TallyRepositoryTest {
    private lateinit var server: MockWebServer

    @Before
    fun setup() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun teardown() {
        server.shutdown()
    }

    @Test
    fun allBlankTidsFailsLocallyWithoutSubmittingTheBatch() = runTest {
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)

        val error = try {
            repository.saveBatch(
                id = "tally-1",
                reads = listOf(RfidTagRead("0000000000000000000036B1", "   ")),
                batchId = "batch-1",
            )
            null
        } catch (failure: IllegalArgumentException) {
            failure
        }

        assertNotNull(error)
        assertEquals("No RFID tags returned a readable TID.", error?.message)
        assertEquals(0, server.requestCount)
    }

    @Test
    fun mixedTidBatchSubmitsOnlyTagsWithValidTid() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"session":{"id":"tally-1","status":"active"}}"""),
        )
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val goodEpc = "4E4A00014001"
        val goodTid = "E2801160600002051C248198"
        val badEpc = "4E4A00014002"

        val tally = repository.saveBatch(
            id = "tally-1",
            reads = listOf(
                RfidTagRead(goodEpc, goodTid),
                RfidTagRead(badEpc, ""),
            ),
            batchId = "batch-2",
        )

        val request = server.takeRequest()
        val body = request.body.readUtf8()
        assertTrue(body.contains("\"$goodEpc\""))
        assertTrue(!body.contains("\"$badEpc\""))
        assertEquals("tally-1", tally.id)
    }

    @Test
    fun tidBearingBatchIsSubmittedWithoutChangingItsIdentityData() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"session":{"id":"tally-1","status":"active"}}"""),
        )
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val epc = "0000000000000000000036B1"
        val tid = "E2801160600002051C248198"

        val tally = repository.saveBatch(
            id = "tally-1",
            reads = listOf(RfidTagRead(epc, tid)),
            batchId = "batch-1",
        )

        val request = server.takeRequest()
        assertEquals("/api/stock-tallies/tally-1/scans", request.path)
        val body = request.body.readUtf8()
        assertTrue(body.contains("\"batch_id\":\"batch-1\""))
        assertTrue(body.contains("\"epcs\":[\"$epc\"]"))
        assertTrue(body.contains("\"$epc\":\"$tid\""))
        assertEquals("tally-1", tally.id)
    }
}
