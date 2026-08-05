import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

from app.models.customer_crm import CustomerInteractionCreate
from app.routers import customer_crm


def run(coroutine):
    return asyncio.run(coroutine)


def test_follow_up_interaction_requires_a_due_date():
    with pytest.raises(ValidationError, match="follow-up date"):
        CustomerInteractionCreate(
            interaction_type="phone_call",
            summary="Customer asked us to call later.",
            outcome="follow_up",
        )


def test_non_follow_up_interaction_accepts_no_due_date():
    interaction = CustomerInteractionCreate(
        interaction_type="showroom_visit",
        summary="Customer viewed bridal necklace options.",
        outcome="open",
    )

    assert interaction.follow_up_at is None


def test_create_ai_proposal_is_storage_only(monkeypatch):
    customer = {"id": "customer-1", "name": "Asha Shah", "deleted_at": None}
    proposals = SimpleNamespace(insert_one=AsyncMock())
    fake_db = SimpleNamespace(
        customers=SimpleNamespace(find_one=AsyncMock(return_value=customer)),
        customer_ai_proposals=proposals,
    )
    monkeypatch.setattr(customer_crm.database, "db", fake_db)
    monkeypatch.setattr(customer_crm, "create_audit_log", AsyncMock())

    result = run(customer_crm.create_customer_ai_proposal(
        request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
        customer_id="customer-1",
        payload=customer_crm.CustomerAIProposalCreate(
            kind="whatsapp_draft",
            proposed_text="Dear Asha ji, your order is ready for collection.",
        ),
        firm_id="NJ",
        current_user={"id": "staff-1", "username": "staff", "full_name": "Sales Staff"},
    ))

    stored = proposals.insert_one.await_args.args[0]
    assert result.status == "pending_review"
    assert stored["status"] == "pending_review"
    assert stored["proposed_text"].startswith("Dear Asha ji")
    assert not any(key in stored for key in ("sent_at", "message_id", "invoice_id", "payment_id", "stock_item_id"))


def test_complete_interaction_only_updates_the_interaction(monkeypatch):
    interaction = {
        "id": "interaction-1",
        "customer_id": "customer-1",
        "firm_id": "NJ",
        "status": "open",
        "summary": "Call about bridal set.",
    }
    interactions = SimpleNamespace(
        find_one=AsyncMock(return_value=interaction),
        update_one=AsyncMock(),
    )
    fake_db = SimpleNamespace(customer_interactions=interactions)
    monkeypatch.setattr(customer_crm.database, "db", fake_db)
    monkeypatch.setattr(customer_crm, "create_audit_log", AsyncMock())

    result = run(customer_crm.complete_customer_interaction(
        interaction_id="interaction-1",
        payload=customer_crm.CustomerInteractionComplete(completion_note="Customer will visit Saturday."),
        request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
        firm_id="NJ",
        current_user={"id": "staff-1", "username": "staff", "full_name": "Sales Staff"},
    ))

    assert result["interaction"]["status"] == "completed"
    assert interactions.update_one.await_args.args[0] == {"id": "interaction-1"}
    update = interactions.update_one.await_args.args[1]["$set"]
    assert update["status"] == "completed"
    assert update["completion_note"] == "Customer will visit Saturday."
