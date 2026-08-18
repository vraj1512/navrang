package com.navrang.rfidscanner.network

import com.squareup.moshi.Moshi
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ApiModelsTest {
    private val adapter = Moshi.Builder()
        .add(KotlinJsonAdapterFactory())
        .build()
        .adapter(TallyUnexpectedDto::class.java)

    @Test
    fun `unexpected tally row decodes backend status when present`() {
        val row = adapter.fromJson(
            """{"epc":"4E4A00014450","decoded_tag_number":14450,"reason":"wrong_status","status":"sent_for_hallmarking"}""",
        )!!

        assertEquals(14450L, row.decodedTagNumber)
        assertEquals("sent_for_hallmarking", row.status)
    }

    @Test
    fun `legacy unexpected tally row decodes without status`() {
        val row = adapter.fromJson(
            """{"epc":"4E4A00014450","decoded_tag_number":14450,"reason":"wrong_status"}""",
        )!!

        assertEquals("wrong_status", row.reason)
        assertNull(row.status)
    }
}
