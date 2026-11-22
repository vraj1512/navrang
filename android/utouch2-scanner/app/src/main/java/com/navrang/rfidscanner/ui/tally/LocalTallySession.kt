package com.navrang.rfidscanner.ui.tally

import com.navrang.rfidscanner.domain.EpcCodec
import com.navrang.rfidscanner.network.TallyItemDto

/**
 * On-device tally counting. The frozen expected snapshot is already on the gun, so every
 * tag the radio sees is matched locally the instant it arrives - no server round trip.
 * Found tags accumulate across sweeps: scanning again to hunt the last few missing items
 * never resets the count.
 */
class LocalTallySession(
    val tallyId: String,
    expected: List<TallyItemDto>,
) {
    enum class Match { NEW, KNOWN, OUTSIDE }

    private val expectedItems: List<TallyItemDto> = expected
    private val expectedByEpc: Map<String, TallyItemDto> = expected.mapNotNull { item ->
        normalizeEpc(item.expectedEpc)?.let { it to item }
    }.toMap()
    private val found = linkedSetOf<String>()

    val expectedCount: Int get() = expectedByEpc.size
    val foundCount: Int get() = found.size
    val missingCount: Int get() = (expectedCount - foundCount).coerceAtLeast(0)
    val foundEpcs: Set<String> get() = found

    /** Adds already-known reads (server report or persisted local state). Returns new matches. */
    fun seed(epcs: Collection<String>): Int {
        var added = 0
        epcs.forEach { if (observe(it) == Match.NEW) added++ }
        return added
    }

    fun observe(rawEpc: String): Match {
        val epc = normalizeEpc(rawEpc) ?: return Match.OUTSIDE
        if (epc !in expectedByEpc) return Match.OUTSIDE
        return if (found.add(epc)) Match.NEW else Match.KNOWN
    }

    fun missingItems(): List<TallyItemDto> =
        expectedItems.filter { normalizeEpc(it.expectedEpc)?.let { epc -> epc !in found } == true }

    /** Live per-group progress computed from the local found set, not the server report. */
    fun progressRows(byMetal: Boolean): List<TallyProgressRow> {
        val selector: (TallyItemDto) -> String = if (byMetal) ({ it.metal }) else ({ it.category })
        val expected = linkedMapOf<String, Int>()
        val scanned = linkedMapOf<String, Int>()
        expectedByEpc.values.forEach { item ->
            val key = selector(item).ifBlank { "Unknown" }
            expected[key] = (expected[key] ?: 0) + 1
            if (item.expectedEpc.let(::normalizeEpc) in found) {
                scanned[key] = (scanned[key] ?: 0) + 1
            }
        }
        return expected.keys.sorted().map { key ->
            val e = expected[key] ?: 0
            val s = scanned[key] ?: 0
            TallyProgressRow(key, s, e, (e - s).coerceAtLeast(0))
        }
    }

    companion object {
        fun normalizeEpc(raw: String): String? = runCatching { EpcCodec.normalize(raw) }.getOrNull()
    }
}