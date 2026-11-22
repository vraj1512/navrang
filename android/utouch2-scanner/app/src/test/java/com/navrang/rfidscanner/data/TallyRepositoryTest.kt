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
    fun allBlankTidsAreSubmittedForBackendTidMissingClassification() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"session":{"id":"tally-1","status":"active"}}"""),
        )
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val epc = "0000000000000000000036B1"

        repository.saveBatch(
            id = "tally-1",
            reads = listOf(RfidTagRead(epc, "")),
            batchId = "batch-1",
        )

        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains("\"epcs\":[\"$epc\"]"))
        assertTrue(body.contains("\"tid_by_epc\":{\"$epc\":\"\"}"))
        assertTrue(body.contains("\"tids_by_epc\":{\"$epc\":[\"\"]}"))
    }

    @Test
    fun mixedTidBatchSubmitsValidAndEpcOnlyReadsTogether() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"session":{"id":"tally-1","status":"active"}}"""),
        )
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val goodEpc = "4E4A00014001"
        val goodTid = "E2801160600002051C248198"
        val badEpc = "4E4A00014002"

        repository.saveBatch(
            id = "tally-1",
            reads = listOf(
                RfidTagRead(goodEpc, goodTid),
                RfidTagRead(badEpc, ""),
            ),
            batchId = "batch-2",
        )

        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains("\"epcs\":[\"$goodEpc\",\"$badEpc\"]"))
        assertTrue(body.contains("\"$goodEpc\":\"$goodTid\""))
        assertTrue(body.contains("\"$badEpc\":\"\""))
        assertTrue(body.contains("\"$goodEpc\":[\"$goodTid\"]"))
        assertTrue(body.contains("\"$badEpc\":[\"\"]"))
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
    fun oversizedBatchIsSplitIntoFiveHundredEpcSubBatches() = runTest {
        repeat(2) {
            server.enqueue(
                MockResponse()
                    .setHeader("Content-Type", "application/json")
                    .setBody("""{"session":{"id":"tally-1","status":"active"}}"""),
            )
        }
        val repository = TallyRepository(ApiClient(server.url("api/").toString()).api)
        val reads = (1..627).map { RfidTagRead("4E4A0001" + it.toString(16).padStart(4, '0').uppercase(), "") }
        val progress = mutableListOf<Pair<Int, Int>>()

        val tally = repository.saveBatch(
            id = "tally-1",
            reads = reads,
            batchId = "batch-big",
            onProgress = { sent, total -> progress.add(sent to total) },
        )

        val first = server.takeRequest().body.readUtf8()
        val second = server.takeRequest().body.readUtf8()
        assertTrue(first.contains("\"batch_id\":\"batch-big-1\""))
        assertTrue(second.contains("\"batch_id\":\"batch-big-2\""))
        assertEquals(500, first.split("\"epcs\":[")[1].split("]")[0].split(",").size)
        assertEquals(127, second.split("\"epcs\":[")[1].split("]")[0].split(",").size)
        assertEquals(listOf(0 to 627, 500 to 627), progress)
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
