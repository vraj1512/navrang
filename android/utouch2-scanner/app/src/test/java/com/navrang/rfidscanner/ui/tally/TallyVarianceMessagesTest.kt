package com.navrang.rfidscanner.ui.tally

import org.junit.Assert.assertEquals
import org.junit.Test

class TallyVarianceMessagesTest {
    @Test
    fun `unattached printed tag directs staff to attach and verify`() {
        assertEquals(
            "Printed tag not attached. Use Attach & Verify.",
            tallyUnexpectedReasonMessage("rfid_not_attached"),
        )
    }

    @Test
    fun `replacement tag after snapshot directs staff to restart tally`() {
        assertEquals(
            "RFID changed after tally started. Start a fresh tally.",
            tallyUnexpectedReasonMessage("rfid_changed_after_snapshot"),
        )
    }

    @Test
    fun `unknown chip mismatch still directs staff to verification`() {
        assertEquals(
            "RFID chip does not match ERP. Use Attach & Verify.",
            tallyUnexpectedReasonMessage("tid_mismatch"),
        )
    }

    @Test
    fun `unknown backend reason remains readable`() {
        assertEquals(
            "wrong location",
            tallyUnexpectedReasonMessage("wrong_location"),
        )
    }
}
