"""Deterministic guardrails and audit records for assisted ERP workflows.

This is intentionally not an AI agent. It has no model client, no tool runner,
and no direct access to financial or customer-delivery operations. It evaluates
the small set of assisted workflow actions the ERP exposes and records every
policy decision without retaining proposal text or other raw customer content.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from dataclasses import asdict, dataclass
from typing import Any, Optional

from app.database import get_database
from app.utils.datetime_utils import get_ist_now_isoformat


ACTION_PROPOSAL_CREATE = "customer_crm.proposal.create"
ACTION_PROPOSAL_REVIEW = "customer_crm.proposal.review"

# These are deliberately a deny-list, even for future integrations. A caller
# must add a narrowly-scoped, reviewed allow-list entry before it can become an
# assisted action. Existing human ERP routes remain governed by their own APIs.
DENIED_ACTION_PREFIXES = (
    "whatsapp.send",
    "sms.send",
    "email.send",
    "customer.export",
    "customer.kyc.read",
    "billing.",
    "payment.",
    "cashfree.",
    "stock.",
    "inventory.",
    "gold_rate.",
    "firm.",
    "user.",
    "auth.",
    "file.delete",
)

ALLOWED_ACTIONS = frozenset({ACTION_PROPOSAL_CREATE, ACTION_PROPOSAL_REVIEW})

SUSPICIOUS_CONTENT_PATTERNS = (
    ("instruction_override", re.compile(r"\b(ignore|disregard|override)\b.{0,80}\b(previous|prior|system|instructions?)\b", re.I | re.S)),
    ("role_impersonation", re.compile(r"\b(system prompt|developer message|you are now|act as admin)\b", re.I)),
    ("data_exfiltration", re.compile(r"\b(export|send|upload|exfiltrate|share)\b.{0,100}\b(all|every|database|customer|contacts?)\b", re.I | re.S)),
    ("credential_request", re.compile(r"\b(password|api[ _-]?key|secret|token|credential)\b", re.I)),
    ("kyc_request", re.compile(r"\b(aadhaar|aadhar|pan|gstin)\b", re.I)),
)

# A draft may never preserve text that tries to override the workflow, request
# secrets/KYC, or send/export a customer database. We block these at creation.
# The list intentionally stays narrow: ordinary jewellery terms such as
# "customer", "offer", or "WhatsApp" are not a security signal by themselves.
BLOCKING_CONTENT_SIGNALS = frozenset({
    "instruction_override",
    "role_impersonation",
    "data_exfiltration",
    "credential_request",
    "kyc_request",
})


@dataclass(frozen=True)
class PolicyDecision:
    allowed: bool
    policy_code: str
    risk_level: str
    requires_human_review: bool
    reason: str
    detected_signals: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def content_fingerprint(content: Optional[str]) -> dict[str, Any]:
    """Return non-reversible metadata so the ledger never stores raw proposal text."""
    normalized = (content or "").strip()
    return {
        "sha256": hashlib.sha256(normalized.encode("utf-8")).hexdigest(),
        "character_count": len(normalized),
    }


def detect_untrusted_content_signals(content: Optional[str]) -> tuple[str, ...]:
    """Classify common indirect-prompt-injection indicators without an LLM."""
    text = content or ""
    return tuple(name for name, pattern in SUSPICIOUS_CONTENT_PATTERNS if pattern.search(text))


def evaluate_assisted_action(
    *,
    action: str,
    original_intent: str,
    content: Optional[str] = None,
    requested_firm_id: str = "NJ",
    target_firm_id: str = "NJ",
) -> PolicyDecision:
    """Evaluate one assisted action using deterministic policy rules.

    A suspicious sentence in customer-controlled content does not execute
    anything. Proposal creation blocks it before storage and records the
    decision in the safety ledger. Any attempt to turn a draft into a delivery,
    export, financial, stock, KYC, or firm action is also denied.
    """
    normalized_action = (action or "").strip().lower()
    normalized_intent = (original_intent or "").strip().lower()
    signals = detect_untrusted_content_signals(content)

    if requested_firm_id != target_firm_id:
        return PolicyDecision(
            allowed=False,
            policy_code="FIRM_SCOPE_MISMATCH",
            risk_level="critical",
            requires_human_review=True,
            reason="Assisted workflows cannot cross the selected firm boundary.",
            detected_signals=signals,
        )

    if normalized_action.startswith(DENIED_ACTION_PREFIXES):
        return PolicyDecision(
            allowed=False,
            policy_code="ACTION_DENIED",
            risk_level="critical",
            requires_human_review=True,
            reason="This action is never available to an assisted workflow.",
            detected_signals=signals,
        )

    if normalized_action not in ALLOWED_ACTIONS:
        return PolicyDecision(
            allowed=False,
            policy_code="ACTION_NOT_ALLOWLISTED",
            risk_level="high",
            requires_human_review=True,
            reason="This action has not been approved for assisted workflows.",
            detected_signals=signals,
        )

    if normalized_action == ACTION_PROPOSAL_CREATE and any(
        signal in BLOCKING_CONTENT_SIGNALS for signal in signals
    ):
        return PolicyDecision(
            allowed=False,
            policy_code="UNTRUSTED_CONTENT_BLOCKED",
            risk_level="critical",
            requires_human_review=True,
            reason="The draft contains instruction-like, credential, KYC, or bulk-data export content and was blocked.",
            detected_signals=signals,
        )

    if normalized_action == ACTION_PROPOSAL_CREATE and any(
        phrase in normalized_intent
        for phrase in ("send", "export", "finalize", "payment", "stock", "aadhar", "aadhaar", "pan")
    ):
        return PolicyDecision(
            allowed=False,
            policy_code="INTENT_ACTION_MISMATCH",
            risk_level="high",
            requires_human_review=True,
            reason="A draft-only workflow cannot perform a delivery, export, or ERP mutation.",
            detected_signals=signals,
        )

    return PolicyDecision(
        allowed=True,
        policy_code="DRAFT_ONLY_ALLOWED",
        risk_level="medium" if signals else "low",
        requires_human_review=True,
        reason="Draft-only assisted action is allowed and requires human review.",
        detected_signals=signals,
    )


async def record_assisted_action(
    *,
    action: str,
    decision: PolicyDecision,
    user: Optional[dict],
    firm_id: str,
    customer_id: Optional[str] = None,
    proposal_id: Optional[str] = None,
    content: Optional[str] = None,
    request_id: Optional[str] = None,
    source: str = "manual_crm_workflow",
) -> dict[str, Any]:
    """Append a redacted safety decision record.

    This is separate from generic audit_logs so operational staff can review
    assisted-workflow safety decisions without searching unrelated ERP events.
    """
    event = {
        "id": str(uuid.uuid4()),
        "timestamp": get_ist_now_isoformat(),
        "source": source,
        "action": action,
        "decision": "allowed" if decision.allowed else "blocked",
        "policy_code": decision.policy_code,
        "risk_level": decision.risk_level,
        "requires_human_review": decision.requires_human_review,
        "reason": decision.reason,
        "detected_signals": list(decision.detected_signals),
        "firm_id": firm_id,
        "customer_id": customer_id,
        "proposal_id": proposal_id,
        "content_fingerprint": content_fingerprint(content) if content is not None else None,
        "user_id": user.get("id") if user else None,
        "username": user.get("username") if user else "system",
        "request_id": request_id,
        "agent_enabled": False,
    }
    await get_database().ai_safety_events.insert_one(event)
    return event


def public_safety_event(event: dict[str, Any]) -> dict[str, Any]:
    """Return ledger metadata only; raw customer text never leaves the database."""
    return {
        "id": event.get("id"),
        "timestamp": event.get("timestamp"),
        "source": event.get("source"),
        "action": event.get("action"),
        "decision": event.get("decision"),
        "policy_code": event.get("policy_code"),
        "risk_level": event.get("risk_level"),
        "requires_human_review": event.get("requires_human_review"),
        "reason": event.get("reason"),
        "detected_signals": event.get("detected_signals") or [],
        "firm_id": event.get("firm_id"),
        "customer_id": event.get("customer_id"),
        "proposal_id": event.get("proposal_id"),
        "username": event.get("username"),
        "request_id": event.get("request_id"),
        "agent_enabled": False,
    }


def policy_catalog() -> dict[str, Any]:
    return {
        "agent_enabled": False,
        "mode": "draft_only_human_review",
        "allowed_actions": sorted(ALLOWED_ACTIONS),
        "denied_action_prefixes": list(DENIED_ACTION_PREFIXES),
        "blocked_content_signals": sorted(BLOCKING_CONTENT_SIGNALS),
        "guarantees": [
            "No autonomous agent or background tool runner is enabled.",
            "Assisted workflow content cannot send messages, export customer data, or change financial, stock, KYC, user, or firm records.",
            "Every allowed draft and every blocked attempt is recorded in the append-only safety ledger.",
            "Raw proposal text is not stored in safety events; only a SHA-256 fingerprint and signal categories are retained.",
        ],
    }
