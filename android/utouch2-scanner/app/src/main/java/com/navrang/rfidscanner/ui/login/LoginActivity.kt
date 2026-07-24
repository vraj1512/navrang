package com.navrang.rfidscanner.ui.login

import android.content.Intent
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.navrang.rfidscanner.databinding.ActivityLoginBinding
import com.navrang.rfidscanner.ui.busy
import com.navrang.rfidscanner.ui.container
import com.navrang.rfidscanner.ui.home.HomeActivity
import com.navrang.rfidscanner.ui.showError
import kotlinx.coroutines.launch

class LoginActivity : AppCompatActivity() {
    private lateinit var binding: ActivityLoginBinding

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityLoginBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.loginButton.setOnClickListener { login() }
        lifecycleScope.launch {
            runCatching { container.authRepository.restore() }
                .onSuccess { user ->
                    if (user != null) {
                        startActivity(Intent(this@LoginActivity, HomeActivity::class.java))
                        finish()
                        return@launch
                    }
                }
            // No active session: auto-fill saved credentials if within the 30-day window
            container.authRepository.getRememberedCredentials()?.let { (savedUser, savedPass) ->
                binding.username.setText(savedUser)
                binding.password.setText(savedPass)
                binding.rememberMe.isChecked = true
            }
        }
    }

    private fun login() {
        val username = binding.username.text?.toString().orEmpty().trim()
        val password = binding.password.text?.toString().orEmpty()
        if (username.isBlank() || password.isBlank()) {
            binding.error.text = "Enter username and password."
            return
        }
        val rememberMe = binding.rememberMe.isChecked
        binding.loginButton.busy(true)
        binding.error.text = ""
        lifecycleScope.launch {
            runCatching { container.authRepository.login(username, password, rememberMe) }
                .onSuccess {
                    binding.password.text?.clear()
                    startActivity(Intent(this@LoginActivity, HomeActivity::class.java))
                    finish()
                }
                .onFailure { binding.error.text = it.message ?: "Sign in failed."; showError(it) }
            binding.loginButton.busy(false)
        }
    }
}
