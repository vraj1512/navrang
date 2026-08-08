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
        assertEquals(
            "1 of 1 RFID tags did not return a readable TID. Scan a smaller area closer to the items.",
            error?.message,
        )
        assertEquals(0, server.requestCount)
    }

    @Test
    fun mixedTidBatchFailsLocallyInsteadOfSilentlyDroppingTags() = runTest {
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val goodEpc = "4E4A00014001"
        val goodTid = "E2801160600002051C248198"
        val badEpc = "4E4A00014002"

        val error = try {
            repository.saveBatch(
                id = "tally-1",
                reads = listOf(
                    RfidTagRead(goodEpc, goodTid),
                    RfidTagRead(badEpc, ""),
                ),
                batchId = "batch-2",
            )
            null
        } catch (failure: IllegalArgumentException) {
            failure
        }

        assertEquals(
            "1 of 2 RFID tags did not return a readable TID. Scan a smaller area closer to the items.",
            error?.message,
        )
        assertEquals(0, server.requestCount)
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
        assertTrue(body.contains("\"tids_by_epc\":{\"$epc\":[\"$tid\"]}"))
        assertEquals("tally-1", tally.id)
    }

    @Test
    fun duplicateEpcPreservesEveryObservedTidForBackendCloneDetection() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"session":{"id":"tally-1","status":"active"}}"""),
        )
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val epc = "4E4A00014001"
        val cloneTid = "E2801160600002051C248100"
        val expectedTid = "E2801160600002051C248198"

        repository.saveBatch(
            id = "tally-1",
            reads = listOf(RfidTagRead(epc, cloneTid), RfidTagRead(epc, expectedTid)),
            batchId = "batch-clone",
        )

        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains("\"epcs\":[\"$epc\",\"$epc\"]"))
        assertTrue(body.contains("\"tids_by_epc\":{\"$epc\":[\"$cloneTid\",\"$expectedTid\"]}"))
    }
}
