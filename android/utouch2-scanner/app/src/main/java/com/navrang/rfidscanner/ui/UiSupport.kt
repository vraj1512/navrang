package com.navrang.rfidscanner.ui

import android.app.Activity
import android.content.Intent
import android.view.View
import android.view.KeyEvent
import android.widget.Toast
import com.navrang.rfidscanner.NavrangScannerApp
import com.navrang.rfidscanner.network.userMessage
import com.navrang.rfidscanner.ui.login.LoginActivity
import com.navrang.rfidscanner.ui.home.HomeActivity
import retrofit2.HttpException

val Activity.container get() = (application as NavrangScannerApp).container

fun Activity.showError(error: Throwable) {
    if (error is HttpException && error.code() == 401) {
        container.authRepository.clear()
        startActivity(
            Intent(this, LoginActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        finish()
    }
    Toast.makeText(this, error.userMessage(), Toast.LENGTH_LONG).show()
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
