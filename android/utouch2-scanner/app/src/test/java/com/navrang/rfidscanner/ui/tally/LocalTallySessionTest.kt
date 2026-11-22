package com.navrang.rfidscanner.ui.tally

import com.navrang.rfidscanner.network.TallyItemDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalTallySessionTest {
    private fun item(tag: Long, epc: String, category: String = "CHAIN") = TallyItemDto(
        tagNumber = tag, expectedEpc = epc, itemName = "Item $tag",
        category = category, purity = "22K", location = "showroom", status = "in_stock",
    )

    private fun session() = LocalTallySession(
        "tally-1",
        listOf(item(15001, "4E4A00015001"), item(15002, "4E4A00015002"), item(15003, "4E4A00015003")),
    )

    @Test
    fun newTagCountsImmediatelyAndRepeatIsKnown() {
        val s = session()
        assertEquals(LocalTallySession.Match.NEW, s.observe("4E4A00015001"))
        assertEquals(1, s.foundCount)
        assertEquals(2, s.missingCount)
        assertEquals(LocalTallySession.Match.KNOWN, s.observe("4E4A00015001"))
        assertEquals(1, s.foundCount)
    }

    @Test
    fun outsideSnapshotTagNeverCounts() {
        val s = session()
        assertEquals(LocalTallySession.Match.OUTSIDE, s.observe("4E4A00019999"))
        assertEquals(LocalTallySession.Match.OUTSIDE, s.observe("not-an-epc"))
        assertEquals(0, s.foundCount)
    }

    @Test
    fun foundSetAccumulatesAcrossSweeps() {
        val s = session()
        s.seed(listOf("4E4A00015001", "4E4A00015002"))
        // Second sweep re-reads old tags and finds one new: count only grows.
        s.seed(listOf("4E4A00015001", "4E4A00015002", "4E4A00015003"))
        assertEquals(3, s.foundCount)
        assertEquals(0, s.missingCount)
        assertTrue(s.missingItems().isEmpty())
    }

    @Test
    fun paddedTwentyFourCharEpcMatchesTwelveCharSnapshot() {
        val s = session()
        assertEquals(LocalTallySession.Match.NEW, s.observe("4E4A00015001000000000000"))
        assertEquals(LocalTallySession.Match.KNOWN, s.observe("4E4A00015001"))
        assertEquals(1, s.foundCount)
    }

    @Test
    fun missingItemsShrinkAsTagsAreFound() {
        val s = session()
        assertEquals(listOf(15001L, 15002L, 15003L), s.missingItems().map { it.tagNumber })
        s.observe("4E4A00015002")
        assertEquals(listOf(15001L, 15003L), s.missingItems().map { it.tagNumber })
    }

    @Test
    fun seedReturnsOnlyNewMatches() {
        val s = session()
        assertEquals(2, s.seed(listOf("4E4A00015001", "4E4A00015002")))
        assertEquals(0, s.seed(listOf("4E4A00015001", "4E4A00015002", "4E4A00019999")))
        assertEquals(1, s.seed(listOf("4E4A00015003")))
    }

    @Test
    fun progressRowsTickPerCategoryFromLocalFoundSet() {
        val s = LocalTallySession(
            "tally-2",
            listOf(
                item(1, "4E4A00000001", "CHAIN"),
                item(2, "4E4A00000002", "CHAIN"),
                item(3, "4E4A00000003", "RING"),
            ),
        )
        s.observe("4E4A00000001")
        val rows = s.progressRows(byMetal = false)
        assertEquals(listOf("CHAIN", "RING"), rows.map { it.label })
        assertEquals(TallyProgressRow("CHAIN", 1, 2, 1), rows[0])
        assertEquals(TallyProgressRow("RING", 0, 1, 1), rows[1])
        s.observe("4E4A00000002")
        assertEquals(TallyProgressRow("CHAIN", 2, 2, 0), s.progressRows(byMetal = false)[0])
        assertEquals(100, s.progressRows(byMetal = false)[0].percent)
    }
}