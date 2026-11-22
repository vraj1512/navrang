package com.navrang.rfidscanner.ui.find

import org.junit.Assert.assertEquals
import org.junit.Test

class RssiTrendTrackerTest {
    @Test
    fun noArrowWithoutEnoughHistory() {
        val tracker = RssiTrendTracker()
        assertEquals(RssiTrendTracker.Trend.STEADY, tracker.observe(0, -70.0))
        assertEquals(RssiTrendTracker.Trend.STEADY, tracker.observe(400, -60.0))
        assertEquals(RssiTrendTracker.Trend.STEADY, tracker.observe(900, -55.0))
    }

    @Test
    fun risingSignalMeansCloser() {
        val tracker = RssiTrendTracker()
        tracker.observe(0, -70.0)
        tracker.observe(500, -68.0)
        assertEquals(RssiTrendTracker.Trend.CLOSER, tracker.observe(1_100, -65.0))
    }

    @Test
    fun fallingSignalMeansFarther() {
        val tracker = RssiTrendTracker()
        tracker.observe(0, -50.0)
        tracker.observe(500, -52.0)
        assertEquals(RssiTrendTracker.Trend.FARTHER, tracker.observe(1_100, -56.0))
    }

    @Test
    fun jitterInsideDeadbandStaysSteady() {
        val tracker = RssiTrendTracker()
        tracker.observe(0, -60.0)
        tracker.observe(500, -61.0)
        assertEquals(RssiTrendTracker.Trend.STEADY, tracker.observe(1_100, -59.0))
    }

    @Test
    fun oldSamplesFallOutOfWindow() {
        val tracker = RssiTrendTracker()
        tracker.observe(0, -80.0)
        tracker.observe(1_500, -60.0)
        // The -80 sample is gone; baseline is now -60, delta +1 stays inside deadband.
        assertEquals(RssiTrendTracker.Trend.STEADY, tracker.observe(3_000, -59.0))
    }

    @Test
    fun resetForgetsHistory() {
        val tracker = RssiTrendTracker()
        tracker.observe(0, -70.0)
        tracker.reset()
        tracker.observe(10_000, -70.0)
        assertEquals(RssiTrendTracker.Trend.STEADY, tracker.observe(10_500, -50.0))
    }
}
