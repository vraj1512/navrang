package com.navrang.rfidscanner.ui.find

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DirectionalSignalTrackerTest {
    @Test
    fun waitsForARealSweepBeforePointing() {
        val tracker = DirectionalSignalTracker()

        tracker.observe(0f, -70, 1_000L)
        tracker.observe(15f, -50, 1_100L)

        assertNull(tracker.estimate(currentHeadingDegrees = 0f, nowMillis = 1_200L))
    }

    @Test
    fun pointsTowardTheStrongestObservedHeading() {
        val tracker = DirectionalSignalTracker()
        tracker.observe(0f, -74, 1_000L)
        tracker.observe(30f, -61, 1_100L)
        tracker.observe(60f, -42, 1_200L)
        tracker.observe(60f, -39, 1_300L)

        val estimate = tracker.estimate(currentHeadingDegrees = 20f, nowMillis = 1_400L)

        assertEquals(67.5f, estimate?.bearingDegrees)
        assertEquals(47.5f, estimate?.turnDegrees)
        assertTrue(estimate?.strongestRssi ?: -100 > -45)
    }

    @Test
    fun choosesTheShortestTurnAcrossNorth() {
        assertEquals(20f, DirectionalSignalTracker.shortestTurn(350f, 10f))
        assertEquals(-20f, DirectionalSignalTracker.shortestTurn(10f, 350f))
    }

    @Test
    fun discardsOldBearingsAfterTheOperatorMoves() {
        val tracker = DirectionalSignalTracker(staleAfterMillis = 1_000L)
        tracker.observe(0f, -70, 1_000L)
        tracker.observe(45f, -50, 1_100L)
        tracker.observe(90f, -40, 1_200L)

        assertNull(tracker.estimate(currentHeadingDegrees = 0f, nowMillis = 2_201L))
    }
}
