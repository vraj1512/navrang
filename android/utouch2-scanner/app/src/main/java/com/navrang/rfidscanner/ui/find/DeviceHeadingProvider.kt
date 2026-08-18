package com.navrang.rfidscanner.ui.find

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.atan2
import kotlin.math.hypot

/** Reports the horizontal bearing faced by the reader's forward antenna surface. */
internal class DeviceHeadingProvider(
    context: Context,
    private val onHeadingChanged: (Float) -> Unit,
) : SensorEventListener {
    private val sensorManager = context.getSystemService(SensorManager::class.java)
    private val rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        ?: sensorManager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
        ?: sensorManager.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR)
    private val accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val magneticField = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)
    private val rotationMatrix = FloatArray(9)
    private var gravityValues: FloatArray? = null
    private var magneticValues: FloatArray? = null
    private var smoothedHeading: Float? = null
    private var running = false

    fun start(): Boolean {
        if (running) return true
        smoothedHeading = null
        running = if (rotationSensor != null) {
            sensorManager.registerListener(this, rotationSensor, SensorManager.SENSOR_DELAY_GAME)
        } else if (accelerometer != null && magneticField != null) {
            val accelerometerRegistered = sensorManager.registerListener(
                this,
                accelerometer,
                SensorManager.SENSOR_DELAY_GAME,
            )
            val magneticRegistered = sensorManager.registerListener(
                this,
                magneticField,
                SensorManager.SENSOR_DELAY_GAME,
            )
            accelerometerRegistered && magneticRegistered
        } else {
            false
        }
        if (!running) sensorManager.unregisterListener(this)
        return running
    }

    fun stop() {
        sensorManager.unregisterListener(this)
        gravityValues = null
        magneticValues = null
        smoothedHeading = null
        running = false
    }

    override fun onSensorChanged(event: SensorEvent) {
        when (event.sensor.type) {
            Sensor.TYPE_ROTATION_VECTOR,
            Sensor.TYPE_GAME_ROTATION_VECTOR,
            Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR,
            -> SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)

            Sensor.TYPE_ACCELEROMETER -> {
                gravityValues = event.values.clone()
                if (!updateFallbackMatrix()) return
            }

            Sensor.TYPE_MAGNETIC_FIELD -> {
                magneticValues = event.values.clone()
                if (!updateFallbackMatrix()) return
            }

            else -> return
        }
        emitHeading(rotationMatrix)
    }

    private fun updateFallbackMatrix(): Boolean {
        val gravity = gravityValues ?: return false
        val magnetic = magneticValues ?: return false
        return SensorManager.getRotationMatrix(rotationMatrix, null, gravity, magnetic)
    }

    private fun emitHeading(matrix: FloatArray) {
        // Android's +Z axis points out of the screen toward the operator. The antenna faces -Z.
        var east = -matrix[2]
        var north = -matrix[5]
        if (hypot(east, north) < MIN_HORIZONTAL_COMPONENT) {
            // Near-horizontal use keeps a usable bearing when the screen faces upward.
            east = matrix[1]
            north = matrix[4]
        }
        if (hypot(east, north) < MIN_HORIZONTAL_COMPONENT) return

        val rawHeading = DirectionalSignalTracker.normalizeDegrees(
            Math.toDegrees(atan2(east.toDouble(), north.toDouble())).toFloat(),
        )
        val previous = smoothedHeading
        val next = if (previous == null) {
            rawHeading
        } else {
            DirectionalSignalTracker.normalizeDegrees(
                previous + HEADING_ALPHA * DirectionalSignalTracker.shortestTurn(previous, rawHeading),
            )
        }
        smoothedHeading = next
        onHeadingChanged(next)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private companion object {
        const val HEADING_ALPHA = 0.20f
        const val MIN_HORIZONTAL_COMPONENT = 0.15f
    }
}
