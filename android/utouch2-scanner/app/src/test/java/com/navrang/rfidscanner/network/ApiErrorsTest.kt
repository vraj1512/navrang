package com.navrang.rfidscanner.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ApiErrorsTest {
    @Test
    fun `string FastAPI detail is shown as-is`() {
        assertEquals("RFID chip already bound", fastapiDetail("""{"detail":"RFID chip already bound"}"""))
    }

    @Test
    fun `array FastAPI detail uses the first message instead of crashing`() {
        assertEquals(
            "Value error, Net weight must be greater than zero after deductions",
            fastapiDetail(
                """{"detail":[{"loc":["body"],"msg":"Value error, Net weight must be greater than zero after deductions","type":"value_error"}]}""",
            ),
        )
    }

    @Test
    fun `blank FastAPI detail is ignored`() {
        assertNull(fastapiDetail("""{"detail":""}"""))
    }
}
