package com.navrang.rfidscanner.ui.tally

import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.TallyBreakdown
import com.navrang.rfidscanner.network.TallyBreakdownRow
import com.navrang.rfidscanner.network.TallyCounts
import com.navrang.rfidscanner.network.TallyItemDto
import com.navrang.rfidscanner.network.TallyUnexpectedDto
import org.junit.Assert.assertEquals
import org.junit.Test

class TallyPresentationTest {
    private fun item(tag: Long, category: String, metal: String) = TallyItemDto(
        tagNumber = tag,
        expectedEpc = "EPC$tag",
        itemName = "Item $tag",
        category = category,
        purity = "22KT",
        location = "Showroom",
        status = "in_stock",
        metal = metal,
    )

    @Test
    fun `category rows come from the backend breakdown when present`() {
        val tally = StockTallyDto(
            id = "t1",
            status = "active",
            categories = listOf("CHAIN"),
            counts = TallyCounts(expected = 79, scanned = 6, missing = 73),
            breakdown = TallyBreakdown(
                category = listOf(TallyBreakdownRow("CHAIN", expected = 79, scanned = 6, missing = 73)),
            ),
        )
        val rows = tallyProgressRows(tally)
        assertEquals(1, rows.size)
        assertEquals("CHAIN", rows[0].label)
        assertEquals(79, rows[0].expected)
        assertEquals(6, rows[0].scanned)
        assertEquals(73, rows[0].missing)
        assertEquals(7, rows[0].percent)
    }

    @Test
    fun `category rows fall back to snapshot counts when breakdown is empty`() {
        val tally = StockTallyDto(
            id = "t1",
            status = "active",
            expectedSnapshot = listOf(item(1, "RING", "Gold"), item(2, "RING", "Gold"), item(3, "CHAIN", "Silver")),
            scannedItems = listOf(item(1, "RING", "Gold")),
        )
        val rows = tallyProgressRows(tally)
        assertEquals(listOf("CHAIN", "RING"), rows.map { it.label })
        assertEquals(0, rows[0].scanned)
        assertEquals(1, rows[0].missing)
        assertEquals(1, rows[1].scanned)
        assertEquals(2, rows[1].expected)
        assertEquals(50, rows[1].percent)
    }

    @Test
    fun `metal rows group by metal`() {
        val tally = StockTallyDto(
            id = "t1",
            status = "active",
            expectedSnapshot = listOf(item(1, "RING", "Gold"), item(2, "CHAIN", "Silver")),
            scannedItems = listOf(item(1, "RING", "Gold")),
        )
        val rows = tallyProgressRows(tally, byMetal = true)
        assertEquals(listOf("Gold", "Silver"), rows.map { it.label })
        assertEquals(100, rows[0].percent)
        assertEquals(0, rows[1].percent)
    }

    @Test
    fun `percent is clamped and safe when expected is zero`() {
        assertEquals(0, TallyProgressRow("X", scanned = 5, expected = 0, missing = 0).percent)
        assertEquals(100, TallyProgressRow("X", scanned = 9, expected = 5, missing = 0).percent)
    }

    @Test
    fun `sold and foreign-category reads count as noted not attention`() {
        val tally = StockTallyDto(
            id = "t1",
            status = "active",
            categories = listOf("CHAIN"),
            counts = TallyCounts(expected = 79, scanned = 6, missing = 73, unexpected = 4),
            unexpectedReads = listOf(
                TallyUnexpectedDto("E1", 14475, "stock_item_invoiced", "sold"),
                TallyUnexpectedDto("E2", 14699, "stock_item_invoiced", "sold"),
                TallyUnexpectedDto("E3", 15076, "wrong_category"),
                TallyUnexpectedDto("E4", null, "tid_mismatch"),
            ),
        )
        val counts = tallyHeaderCounts(tally)
        assertEquals(79, counts.expected)
        assertEquals(6, counts.counted)
        assertEquals(73, counts.missing)
        assertEquals(3, counts.noted)
        assertEquals(1, counts.attention)
    }

    @Test
    fun `header counts never go negative`() {
        val tally = StockTallyDto(
            id = "t1",
            status = "active",
            counts = TallyCounts(unexpected = 0),
            unexpectedReads = listOf(TallyUnexpectedDto("E1", 1, "stock_item_invoiced", "sold")),
        )
        assertEquals(0, tallyHeaderCounts(tally).attention)
        assertEquals(1, tallyHeaderCounts(tally).noted)
    }
}