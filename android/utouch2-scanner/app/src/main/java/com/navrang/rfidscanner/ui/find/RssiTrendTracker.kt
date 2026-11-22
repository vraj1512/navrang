package com.navrang.rfidscanner.ui.find

/**
 * Honest "Find my" arrow: UHF RSSI has no direction (omnidirectional antenna), so a
 * spatial left/right arrow would be fabricated. What IS measurable is the trend:
 * rising signal = walking toward the tag, falling = walking away. Compares the
 * smoothed RSSI now against ~1s ago with a deadband so jitter shows no arrow.
 */
internal class RssiTrendTracker(
    private val windowMillis: Long = 2_500L,
    private val compareAgeMillis: Long = 1_000L,
    private val deadbandDb: Double = 2.0,
) {
    enum class Trend { CLOSER, FARTHER, STEADY }

    private val samples = ArrayDeque<Pair<Long, Double>>()

    fun reset() = samples.clear()

    fun observe(nowMillis: Long, smoothedRssi: Double): Trend {
        samples.addLast(nowMillis to smoothedRssi)
        while (samples.isNotEmpty() && nowMillis - samples.first().first > windowMillis) {
            samples.removeFirst()
        }
        // Baseline: oldest sample that is at least compareAge old; without enough
        // history we cannot claim a direction yet.
        val baseline = samples.firstOrNull { nowMillis - it.first >= compareAgeMillis } ?: return Trend.STEADY
        val delta = smoothedRssi - baseline.second
        return when {
            delta >= deadbandDb -> Trend.CLOSER
            delta <= -deadbandDb -> Trend.FARTHER
            else -> Trend.STEADY
        }
    }
}
