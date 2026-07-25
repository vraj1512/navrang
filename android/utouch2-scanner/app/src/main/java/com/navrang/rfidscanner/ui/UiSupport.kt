package com.navrang.rfidscanner.ui

import android.app.Activity
import android.content.Intent
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.KeyEvent
import android.widget.Toast
import com.navrang.rfidscanner.NavrangScannerApp
import com.navrang.rfidscanner.network.userMessage
import com.navrang.rfidscanner.ui.login.LoginActivity
import com.navrang.rfidscanner.ui.home.HomeActivity
import retrofit2.HttpException

val Activity.container get() = (application as NavrangScannerApp).container

fun Activity.showError(error: Throwable, message: String = error.userMessage()) {
    if (error is HttpException && error.code() == 401) {
        container.authRepository.clear()
        startActivity(
            Intent(this, LoginActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        finish()
    }
    Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}
fun Activity.showMessage(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()
fun View.busy(value: Boolean) { isEnabled = !value; alpha = if (value) 0.55f else 1f }

fun Activity.requireScannerSession(): Boolean {
    if (container.authRepository.currentUser != null) return true
    startActivity(
        Intent(this, LoginActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK),
    )
    finish()
    return false
}

fun Activity.returnHome() {
    startActivity(
        Intent(this, HomeActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
    )
    finish()
}

fun KeyEvent.isSeuicTriggerPress(): Boolean =
    action == KeyEvent.ACTION_DOWN && keyCode == 142 && repeatCount == 0

/** Short, best-effort acknowledgement of a real EPC/TID inventory result. */
fun Activity.playRfidReadConfirmation() {
    runCatching {
        val generator = ToneGenerator(AudioManager.STREAM_MUSIC, 80)
        generator.startTone(ToneGenerator.TONE_PROP_ACK, 90)
        Handler(Looper.getMainLooper()).postDelayed({ runCatching { generator.release() } }, 140)
    }
    runCatching {
        val vibrator: Vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSystemService(VibratorManager::class.java).defaultVibrator
        } else {
            @Suppress("DEPRECATION") getSystemService(Activity.VIBRATOR_SERVICE) as Vibrator
        }
        if (vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createOneShot(35, VibrationEffect.DEFAULT_AMPLITUDE))
        }
    }
}
