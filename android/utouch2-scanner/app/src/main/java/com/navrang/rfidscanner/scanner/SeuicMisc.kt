package com.navrang.rfidscanner.scanner

import android.os.IBinder
import android.os.Parcel

/**
 * SEUIC `miscservice` binder, spoken with raw parcels so we need no vendor jar.
 * Protocol verified against the device's decompiled com.seuic.misc.IMiscManager:
 * getSN = transaction 1, getFile = transaction 5 (both: interface token, then args).
 *
 * Why this exists: the CRUISE2 is dual-battery. ACTION_BATTERY_CHANGED reports the
 * main pack (often 0-1% while docked), but the UHF grip pack (`battery2`) is what
 * keeps a tally alive. Its sysfs nodes are shell/app-denied; miscservice runs
 * privileged and reads them for us. Verified on-device via `service call`.
 */
object SeuicMisc {
    private const val DESCRIPTOR = "com.seuic.misc.IMiscManager"
    private const val TX_GET_SN = 1
    private const val TX_GET_FILE = 5

    private val binder: IBinder? by lazy {
        runCatching {
            @Suppress("PrivateApi")
            val sm = Class.forName("android.os.ServiceManager")
            sm.getMethod("getService", String::class.java).invoke(null, "miscservice") as? IBinder
        }.getOrNull()
    }

    /** Grip pack charge, 0..100, or null when unavailable (non-SEUIC device, no grip). */
    fun gripBatteryPercent(): Int? =
        readFile("/sys/class/power_supply/battery2/capacity")?.trim()?.toIntOrNull()?.takeIf { it in 0..100 }

    /** Gun serial number for audit attribution, or null off-device. */
    fun serialNumber(): String? = transact(TX_GET_SN, writePath = null)?.trim()?.takeIf { it.isNotEmpty() }

    fun readFile(path: String): String? = transact(TX_GET_FILE, writePath = path)

    private fun transact(code: Int, writePath: String?): String? {
        val remote = binder ?: return null
        val data = Parcel.obtain()
        val reply = Parcel.obtain()
        return try {
            data.writeInterfaceToken(DESCRIPTOR)
            if (writePath != null) data.writeString(writePath)
            if (!remote.transact(code, data, reply, 0)) return null
            reply.readException()
            reply.readString()
        } catch (_: Exception) {
            null
        } finally {
            reply.recycle()
            data.recycle()
        }
    }
}
