package com.navrang.rfidscanner.ui.tally

import com.navrang.rfidscanner.network.StockTallyDto
import com.navrang.rfidscanner.network.TallyBreakdownRow

/** One progress row per category (or metal), with a 0..100 completion fraction. */
data class TallyProgressRow(
    val label: String,
    val scanned: Int,
    val expected: Int,
    val missing: Int,
) {
    val percent: Int
        get() = if (expected <= 0) 0 else ((scanned * 100.0) / expected).toInt().coerceIn(0, 100)
}

internal fun tallyProgressRows(
    value: StockTallyDto,
    byMetal: Boolean = false,
): List<TallyProgressRow> {
    val selector: (com.navrang.rfidscanner.network.TallyItemDto) -> String =
        if (byMetal) ({ it.metal }) else ({ it.category })
    val rows = (if (byMetal) value.breakdown.metal else value.breakdown.category).ifEmpty {
        val expected = value.expectedSnapshot.groupingBy(selector).eachCount()
        val scanned = value.scannedItems.groupingBy(selector).eachCount()
        expected.keys.sorted().map { key ->
            val expectedCount = expected[key] ?: 0
            val scannedCount = scanned[key] ?: 0
            TallyBreakdownRow(key, expectedCount, scannedCount, (expectedCount - scannedCount).coerceAtLeast(0))
        }
    }
    return rows.map { TallyProgressRow(it.value, it.scanned, it.expected, it.missing) }
}

/** Counts shown in the header card. Sold/foreign tags are informational, not exceptions. */
data class TallyHeaderCounts(val expected: Int, val counted: Int, val missing: Int, val attention: Int, val noted: Int)

internal fun tallyHeaderCounts(value: StockTallyDto): TallyHeaderCounts {
    val noted = value.unexpectedReads.count { tallyReasonIsInformational(it.reason) }
    return TallyHeaderCounts(
        expected = value.expectedCount,
        counted = value.scannedCount,
        missing = value.missingCount,
        attention = (value.unexpectedCount - noted).coerceAtLeast(0),
        noted = noted,
    )
}