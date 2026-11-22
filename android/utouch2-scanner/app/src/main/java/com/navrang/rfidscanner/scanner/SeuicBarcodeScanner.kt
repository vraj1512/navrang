package com.navrang.rfidscanner.scanner

import android.os.Binder
import android.os.IBinder
import android.os.Parcel

/**
 * SEUIC 2D barcode engine (`barcodescanner` binder), spoken with raw parcels so we
 * need no vendor jar and no OEM Scan-tool output-mode configuration.
 *
 * Protocol verified against the device's decompiled com.seuic.scanservice AIDL:
 * startScan=1, stopScan=2, close=3, open=4, setParams=8, getScannerName=26,
 * registDecodeCallback=20, unregistDecodeCallback=21. Decode callbacks arrive as
 * one-way Binder transactions carrying the decoded string.
 *
 * Jewellery use: when an RFID tag is dead or shielded by metal, staff can read the
 * HUID barcode/QR on the same tag with the same gun. The engine here is a full 2D
 * imager (d128 / X3-class), not a laser.
 */
class SeuicBarcodeScanner {
    fun interface DecodeListener {
        /** Called on a binder thread with the decoded barcode text. */
        fun onDecode(barcode: String)
    }

    private var listener: DecodeListener? = null

    private val callbackBinder = object : Binder() {
        override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
            if (code != 1) return super.onTransact(code, data, reply, flags)
            data.enforceInterface(CALLBACK_DESCRIPTOR)
            val barcode = data.readString()
            reply?.writeNoException()
            if (!barcode.isNullOrBlank()) listener?.onDecode(barcode.trim())
            return true
        }
    }

    private val service: IBinder? by lazy {
        runCatching {
            @Suppress("PrivateApi")
            val sm = Class.forName("android.os.ServiceManager")
            sm.getMethod("getService", String::class.java).invoke(null, "barcodescanner") as? IBinder
        }.getOrNull()
    }

    val available: Boolean get() = service != null

    /** Engine name, e.g. "d128", or null off-device. */
    fun engineName(): String? {
        val remote = service ?: return null
        return transact(remote, 26) { it.readString() }
    }

    /** Opens the imager and starts delivering decodes to [decodeListener]. Idempotent. */
    fun start(decodeListener: DecodeListener): Boolean {
        val remote = service ?: return false
        listener = decodeListener
        val opened = transact(remote, 4) { it.readInt() == 1 } ?: false
        if (!opened) return false
        // Register the callback binder: interface token + strong binder, per AIDL marshalling.
        val data = Parcel.obtain()
        val reply = Parcel.obtain()
        return try {
            data.writeInterfaceToken(DESCRIPTOR)
            data.writeStrongBinder(callbackBinder)
            remote.transact(20, data, reply, 0) && runCatching { reply.readException() }.isSuccess
        } catch (_: Exception) {
            false
        } finally {
            reply.recycle()
            data.recycle()
        }
    }

    /** Fires one decode attempt; the engine stops itself after a decode or timeout. */
    fun triggerScan(): Boolean {
        val remote = service ?: return false
        return transact(remote, 1) { Unit } != null
    }

    fun stop() {
        val remote = service ?: return
        transact(remote, 2) { Unit }
        runCatching {
            val data = Parcel.obtain()
            val reply = Parcel.obtain()
            try {
                data.writeInterfaceToken(DESCRIPTOR)
                data.writeStrongBinder(callbackBinder)
                remote.transact(21, data, reply, 0)
            } finally {
                reply.recycle()
                data.recycle()
            }
        }
        transact(remote, 3) { Unit }
        listener = null
    }

    private fun <T> transact(remote: IBinder, code: Int, read: (Parcel) -> T): T? {
        val data = Parcel.obtain()
        val reply = Parcel.obtain()
        return try {
            data.writeInterfaceToken(DESCRIPTOR)
            if (!remote.transact(code, data, reply, 0)) return null
            reply.readException()
            read(reply)
        } catch (_: Exception) {
            null
        } finally {
            reply.recycle()
            data.recycle()
        }
    }

    companion object {
        private const val DESCRIPTOR = "com.seuic.scanservice.IScanAidlInterface"
        private const val CALLBACK_DESCRIPTOR = "com.seuic.scanservice.IDecodeCBackAidlInterface"
    }
}
