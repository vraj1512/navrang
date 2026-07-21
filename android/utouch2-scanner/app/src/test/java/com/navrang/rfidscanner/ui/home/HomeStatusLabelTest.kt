package com.navrang.rfidscanner.ui.home

import com.navrang.rfidscanner.scanner.ScannerDiagnostics
import org.junit.Assert.assertEquals
import org.junit.Test

class HomeStatusLabelTest {
    @Test
    fun `closed detected scanner is not presented as a fault`() {
        val diagnostics = ScannerDiagnostics(
            available = true,
            ready = false,
            sharedLibraryPresent = true,
            firmwareVersion = "5.25.11.082",
            region = "ETSI",
            tidReadSupported = true,
            message = "SEUIC hardware detected; scanner session is closed",
        )

        assertEquals("Detected · ETSI", diagnostics.homeStatusLabel())
    }

    @Test
    fun `unconfirmed scanner still directs operator to diagnostics`() {
        val diagnostics = ScannerDiagnostics(
            available = true,
            ready = false,
            sharedLibraryPresent = true,
            tidReadSupported = true,
            message = "SEUIC UHF system service is unavailable",
        )

        assertEquals("Tap diagnostics", diagnostics.homeStatusLabel())
    }
}
