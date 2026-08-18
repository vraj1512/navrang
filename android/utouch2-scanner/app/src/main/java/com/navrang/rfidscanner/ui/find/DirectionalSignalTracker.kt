package com.navrang.rfidscanner.ui.find

import kotlin.math.abs
import kotlin.math.roundToInt

internal data class DirectionEstimate(
    val bearingDegrees: Float,
    val turnDegrees: Float,
    val strongestRssi: Int,
    val confidence: Float,
)

/** Builds a short-lived bearing estimate from RSSI samples collected while the reader turns. */
internal class DirectionalSignalTracker(
    private val binSizeDegrees: Int = 15,
    private val staleAfterMillis: Long = 8_000L,
    private val minimumBins: Int = 3,
    private val minimumSweepDegrees: Float = 30f,
) {
    private data class HeadingBin(
        var filteredRssi: Double,
        var sampleCount: Int,
        var lastObservedAtMillis: Long,
    )

    init {
        require(binSizeDegrees in 1..90 && 360 % binSizeDegrees == 0) {
            "Heading bin size must divide 360 degrees"
        }
        require(staleAfterMillis > 0) { "Direction samples must have a positive lifetime" }
        require(minimumBins >= 2) { "At least two heading bins are required" }
        require(minimumSweepDegrees in 0f..180f) { "Minimum sweep must be between 0 and 180 degrees" }
    }

    private val binCount = 360 / binSizeDegrees
    private val bins = arrayOfNulls<HeadingBin>(binCount)

    fun clear() {
        bins.fill(null)
    }

    fun observe(headingDegrees: Float, rssi: Int, observedAtMillis: Long) {
        val normalizedHeading = normalizeDegrees(headingDegrees)
        val index = (normalizedHeading / binSizeDegrees).toInt().coerceAtMost(binCount - 1)
        val existing = bins[index]
        if (existing == null || observedAtMillis - existing.lastObservedAtMillis > staleAfterMillis) {
            bins[index] = HeadingBin(rssi.toDouble(), 1, observedAtMillis)
            return
        }
        existing.filteredRssi = RSSI_ALPHA * rssi + (1.0 - RSSI_ALPHA) * existing.filteredRssi
        existing.sampleCount += 1
        existing.lastObservedAtMillis = observedAtMillis
    }

    fun estimate(currentHeadingDegrees: Float, nowMillis: Long): DirectionEstimate? {
        val active = bins.mapIndexedNotNull { index, bin ->
            bin?.takeIf { nowMillis - it.lastObservedAtMillis in 0..staleAfterMillis }
                ?.let { index to it }
        }
        if (active.size < minimumBins) return null

        val headings = active.map { (index, _) -> binCenter(index) }
        val sweep = headings.maxOf { first ->
            headings.maxOf { second -> abs(shortestTurn(first, second)) }
        }
        if (sweep < minimumSweepDegrees) return null

        val ranked = active.sortedByDescending { (_, bin) -> bin.filteredRssi }
        val (bestIndex, bestBin) = ranked.first()
        val secondRssi = ranked.getOrNull(1)?.second?.filteredRssi ?: bestBin.filteredRssi
        val separation = (bestBin.filteredRssi - secondRssi).coerceAtLeast(0.0)
        val coverageConfidence = (sweep / 120f).coerceIn(0f, 1f)
        val separationConfidence = (separation / 12.0).toFloat().coerceIn(0f, 1f)
        val sampleConfidence = (bestBin.sampleCount / 4f).coerceIn(0f, 1f)
        val confidence = (
            0.30f * coverageConfidence +
                0.50f * separationConfidence +
                0.20f * sampleConfidence
            ).coerceIn(0f, 1f)
        val bearing = binCenter(bestIndex)

        return DirectionEstimate(
            bearingDegrees = bearing,
            turnDegrees = shortestTurn(currentHeadingDegrees, bearing),
            strongestRssi = bestBin.filteredRssi.roundToInt(),
            confidence = confidence,
        )
    }

    private fun binCenter(index: Int): Float = normalizeDegrees(
        index * binSizeDegrees + binSizeDegrees / 2f,
    )

    companion object {
        private const val RSSI_ALPHA = 0.35

        fun normalizeDegrees(degrees: Float): Float = ((degrees % 360f) + 360f) % 360f

        fun shortestTurn(fromDegrees: Float, toDegrees: Float): Float {
            val delta = normalizeDegrees(toDegrees) - normalizeDegrees(fromDegrees)
            return when {
                delta > 180f -> delta - 360f
                delta <= -180f -> delta + 360f
                else -> delta
            }
        }
    }
}
