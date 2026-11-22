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
    fun `missing chip tid directs staff to rescan closer`() {
        assertEquals(
            "Chip TID was not read. Scan this item again closer.",
            tallyUnexpectedReasonMessage("tid_missing"),
        )
    }

    @Test
    fun `unbound RFID directs staff to attach and verify`() {
        assertEquals(
            "ERP has no verified RFID binding. Use Attach & Verify.",
            tallyUnexpectedReasonMessage("rfid_not_bound"),
        )
    }

    @Test
    fun `unknown backend reason remains readable`() {
        assertEquals(
            "Item belongs to another location in ERP. Update its location or count it there.",
            tallyUnexpectedReasonMessage("wrong_location"),
        )
        assertEquals(
            "some new reason",
            tallyUnexpectedReasonMessage("some_new_reason"),
        )
    }

    @Test
    fun `wrong status includes the ERP lifecycle state`() {
        assertEquals(
            "ERP status is sent for hallmarking. Verify the item or update ERP.",
            tallyUnexpectedReasonMessage("wrong_status", "sent_for_hallmarking"),
        )
    }

    @Test
    fun `wrong category reads are explained as expected scope variance`() {
        assertEquals(
            "Different category (outside this tally). Not an error - count it in its own tally.",
            tallyUnexpectedReasonMessage("wrong_category"),
        )
    }

    @Test
    fun `stale and unverifiable RFID reasons block tally completion`() {
        assertEquals(true, tallyReasonBlocksCompletion("rfid_changed_after_snapshot"))
        assertEquals(true, tallyReasonBlocksCompletion("tid_mismatch"))
        assertEquals(true, tallyReasonBlocksCompletion("rfid_not_attached"))
        assertEquals(true, tallyReasonBlocksCompletion("tid_missing"))
        assertEquals(true, tallyReasonBlocksCompletion("rfid_not_bound"))
    }

    @Test
    fun `non RFID inventory variance does not use the stale RFID completion block`() {
        assertEquals(false, tallyReasonBlocksCompletion("wrong_location"))
        assertEquals(false, tallyReasonBlocksCompletion("wrong_category"))
        assertEquals(false, tallyReasonBlocksCompletion("stock_item_not_found"))
    }

    @Test
    fun `sold item reads are informational not errors`() {
        assertEquals(true, tallyReasonIsInformational("stock_item_invoiced"))
        assertEquals(true, tallyReasonIsInformational("wrong_category"))
        assertEquals(false, tallyReasonIsInformational("tid_mismatch"))
        assertEquals(false, tallyReasonIsInformational("stock_item_not_found"))
        assertEquals(false, tallyReasonIsInformational("wrong_location"))
    }

    @Test
    fun `sold item message explains the nearby tag plainly`() {
        assertEquals(
            "Sold item - already invoiced in ERP. Its tag is still nearby. Not an error; remove the tag when the piece leaves the shop.",
            tallyUnexpectedReasonMessage("stock_item_invoiced"),
        )
    }

    @Test
    fun `informational reasons never block completion`() {
        assertEquals(false, tallyReasonBlocksCompletion("stock_item_invoiced"))
        assertEquals(false, tallyReasonBlocksCompletion("wrong_category"))
    }
}
