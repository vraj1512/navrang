"""Meta WhatsApp template management from inside the ERP.

AiSensy offers a template builder. It is not a capability only AiSensy has:
Meta exposes it directly on the WABA.

    POST   /{WABA_ID}/message_templates   create and submit for review
    GET    /{WABA_ID}/message_templates   status, category, rejection reason
    DELETE /{WABA_ID}/message_templates   remove by name

The whole point of this module is that the shop stops needing a second
dashboard to change a sentence in a message.

Two rules from Meta bite hard and are enforced here before a submission is
wasted on them:

1. Every variable needs an example value. A template containing {{1}} without
   `example` is rejected at submission time, not at review time, so the error
   looks like a bug rather than a missing field.
2. Variables must be numbered in order starting at 1. {{1}} and {{3}} with no
   {{2}} is rejected.

Payload builders are pure functions so the request shape can be asserted in
tests instead of discovered in production.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional

import httpx

from app.config import Config

logger = logging.getLogger(__name__)

# Meta: lowercase alphanumerics and underscores, no leading/trailing/double.
NAME_RE = re.compile(r"^[a-z0-9_]{1,512}$")
VAR_RE = re.compile(r"\{\{\s*(\d+)\s*\}\}")

BODY_MAX = 1024
HEADER_TEXT_MAX = 60
FOOTER_MAX = 60
BUTTON_TEXT_MAX = 25
DESCRIPTION_MAX = 1024

CATEGORIES = ("MARKETING", "UTILITY", "AUTHENTICATION")
# Meta language codes. `gu` is Gujarati, which is what this shop actually sends.
LANGUAGES = {
    "en": "English",
    "en_US": "English (US)",
    "gu": "Gujarati",
    "hi": "Hindi",
    "mr": "Marathi",
}
BUTTON_TYPES = ("QUICK_REPLY", "URL", "PHONE_NUMBER", "COPY_CODE")

# Meta caps: 3 quick replies, 2 URL, 1 phone, 10 buttons overall.
MAX_QUICK_REPLY = 3
MAX_URL = 2
MAX_PHONE = 1
MAX_BUTTONS = 10


def meta_templates_configured() -> bool:
    """Creating templates needs a WABA id; sending needs the phone id."""
    return bool(Config.META_ACCESS_TOKEN and Config.META_BUSINESS_ACCOUNT_ID)


def _not_configured() -> str:
    return (
        "Template management needs META_ACCESS_TOKEN and "
        "META_BUSINESS_ACCOUNT_ID. Sending only needs the phone number id, "
        "but templates live on the business account."
    )


def extract_variables(text: str) -> List[int]:
    """Sorted unique variable numbers in `text`, e.g. 'a {{1}} b {{2}}' -> [1, 2]."""
    found = {int(m) for m in VAR_RE.findall(text or "")}
    return sorted(found)


def _variable_gap(numbers: List[int]) -> Optional[str]:
    """Meta requires 1..n with no holes. Returns a message when they are wrong."""
    if not numbers:
        return None
    expected = list(range(1, len(numbers) + 1))
    if numbers != expected:
        return (
            f"Variables must run 1,2,3 with no gaps. Got {numbers}, expected "
            f"{expected}. A missing {{2}} is rejected by Meta."
        )
    return None


def _check_length(errors: List[str], label: str, text: str, limit: int) -> None:
    if len(text or "") > limit:
        errors.append(f"{label} is {len(text)} characters; Meta allows {limit}.")


def validate_spec(spec: Dict[str, Any]) -> List[str]:
    """Everything Meta would reject, caught locally first.

    Returns a list of human sentences. Empty list means safe to submit.
    """
    errors: List[str] = []
    if not isinstance(spec, dict):
        return ["Template definition must be an object."]

    name = (spec.get("name") or "").strip()
    if not name:
        errors.append("Template name is required.")
    elif not NAME_RE.match(name):
        errors.append(
            "Template name may only contain lowercase letters, digits and "
            "underscores."
        )
    elif name.startswith("_") or name.endswith("_") or "__" in name:
        errors.append(
            "Template name cannot start or end with an underscore, or contain "
            "two underscores in a row."
        )

    language = (spec.get("language") or "en").strip()
    if language not in LANGUAGES:
        errors.append(
            f"Language '{language}' is not one this shop uses. "
            f"Choose from {', '.join(sorted(LANGUAGES))}."
        )

    category = (spec.get("category") or "").strip().upper()
    if category not in CATEGORIES:
        errors.append("Category must be MARKETING, UTILITY or AUTHENTICATION.")

    body = (spec.get("body") or "").strip()
    if not body:
        errors.append("Body text is required; WhatsApp has no message without it.")
    _check_length(errors, "Body", body, BODY_MAX)

    header_format = (spec.get("header_format") or "NONE").strip().upper()
    header_text = (spec.get("header_text") or "").strip()
    if header_format not in ("NONE", "TEXT"):
        errors.append(
            "Only text headers are supported here so far. Image and document "
            "headers need a Meta media handle uploaded first."
        )
    elif header_format == "TEXT" and not header_text:
        errors.append("Header format is TEXT but the header text is empty.")
    if header_format == "TEXT":
        _check_length(errors, "Header", header_text, HEADER_TEXT_MAX)

    footer = (spec.get("footer_text") or "").strip()
    _check_length(errors, "Footer", footer, FOOTER_MAX)

    # Variables. Header and body are numbered in separate spaces, so each is
    # checked on its own.
    for label, text in (("Body", body), ("Header", header_text)):
        nums = extract_variables(text)
        gap = _variable_gap(nums)
        if gap:
            errors.append(f"{label}: {gap}")

    examples = spec.get("examples") or []
    if not isinstance(examples, list):
        errors.append("Examples must be a list of strings.")
        examples = []
    examples = [str(x).strip() for x in examples]

    body_vars = extract_variables(body)
    header_vars = extract_variables(header_text)
    need = body_vars if body_vars else header_vars
    if need:
        if not examples or not any(examples):
            errors.append(
                f"This template has {len(need)} variable(s), so Meta requires "
                "example values. Without them the submission is rejected "
                "immediately."
            )
        elif len(examples) != len(need):
            errors.append(
                f"{len(need)} variable(s) but {len(examples)} example(s). "
                "They must match one for one."
            )
        elif any(not e for e in examples):
            errors.append("Every example value must be filled in.")

    # Buttons.
    buttons = spec.get("buttons") or []
    if not isinstance(buttons, list):
        errors.append("Buttons must be a list.")
        buttons = []
    if len(buttons) > MAX_BUTTONS:
        errors.append(f"At most {MAX_BUTTONS} buttons; got {len(buttons)}.")

    slow = {"QUICK_REPLY": 0, "URL": 0, "PHONE_NUMBER": 0, "COPY_CODE": 0}
    for index, button in enumerate(buttons, start=1):
        if not isinstance(button, dict):
            errors.append(f"Button {index} is malformed.")
            continue
        btype = (button.get("type") or "").strip().upper()
        if btype not in BUTTON_TYPES:
            errors.append(f"Button {index}: unknown type '{btype}'.")
            continue
        slow[btype] = slow.get(btype, 0) + 1
        text = (button.get("text") or "").strip()
        if not text:
            errors.append(f"Button {index} needs text.")
        _check_length(errors, f"Button {index} text", text, BUTTON_TEXT_MAX)
        if btype == "URL":
            url = (button.get("url") or "").strip()
            if not url.startswith(("https://", "http://")):
                errors.append(f"Button {index} URL must start with https://.")
        if btype == "PHONE_NUMBER":
            phone = (button.get("phone_number") or "").strip()
            if not phone.startswith("+"):
                errors.append(
                    f"Button {index} phone number must be in +91 format."
                )
        if btype == "COPY_CODE":
            code = (button.get("example") or "").strip()
            if not code:
                errors.append(f"Button {index} copy-code needs an example code.")

    if slow.get("QUICK_REPLY", 0) > MAX_QUICK_REPLY:
        errors.append(
            f"At most {MAX_QUICK_REPLY} quick-reply buttons; "
            f"got {slow['QUICK_REPLY']}."
        )
    if slow.get("URL", 0) > MAX_URL:
        errors.append(f"At most {MAX_URL} URL buttons; got {slow['URL']}.")
    if slow.get("PHONE_NUMBER", 0) > MAX_PHONE:
        errors.append(
            f"At most {MAX_PHONE} phone button; got {slow['PHONE_NUMBER']}."
        )

    return errors


def build_component_buttons(buttons: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Meta's BUTTONS component, or None when there are no buttons."""
    if not buttons:
        return None
    out: List[Dict[str, Any]] = []
    for button in buttons:
        btype = (button.get("type") or "").strip().upper()
        text = (button.get("text") or "").strip()
        if btype == "QUICK_REPLY":
            out.append({"type": "QUICK_REPLY", "text": text})
        elif btype == "URL":
            item = {"type": "URL", "text": text, "url": (button.get("url") or "").strip()}
            sample = (button.get("example") or "").strip()
            # Meta wants example suffixes when the URL carries a variable.
            if sample:
                item["example"] = [sample]
            out.append(item)
        elif btype == "PHONE_NUMBER":
            out.append(
                {
                    "type": "PHONE_NUMBER",
                    "text": text,
                    "phone_number": (button.get("phone_number") or "").strip(),
                }
            )
        elif btype == "COPY_CODE":
            out.append(
                {
                    "type": "COPY_CODE",
                    "text": text,
                    "example": (button.get("example") or "").strip(),
                }
            )
    return {"type": "BUTTONS", "buttons": out}


def build_template_payload(spec: Dict[str, Any]) -> Dict[str, Any]:
    """The exact JSON body Meta expects on POST /message_templates.

    Assumes validate_spec already passed; this does not re-raise on every rule
    because a half-valid template is better debugged from the returned errors.
    """
    components: List[Dict[str, Any]] = []

    header_format = (spec.get("header_format") or "NONE").strip().upper()
    header_text = (spec.get("header_text") or "").strip()
    if header_format == "TEXT" and header_text:
        header: Dict[str, Any] = {
            "type": "HEADER",
            "format": "TEXT",
            "text": header_text,
        }
        header_vars = extract_variables(header_text)
        if header_vars:
            examples = [str(x).strip() for x in (spec.get("examples") or [])]
            header["example"] = {
                "header_text": examples[: len(header_vars)] or ["Sample"]
            }
        components.append(header)

    body: Dict[str, Any] = {
        "type": "BODY",
        "text": (spec.get("body") or "").strip(),
    }
    body_vars = extract_variables(body["text"])
    if body_vars:
        examples = [str(x).strip() for x in (spec.get("examples") or [])]
        # Meta nests: example.body_text is a list of samples, each sample being
        # the list of variable values.
        body["example"] = {"body_text": [examples[: len(body_vars)]]}
    components.append(body)

    footer_text = (spec.get("footer_text") or "").strip()
    if footer_text:
        components.append({"type": "FOOTER", "text": footer_text})

    buttons = build_component_buttons(spec.get("buttons") or [])
    if buttons:
        components.append(buttons)

    payload: Dict[str, Any] = {
        "name": (spec.get("name") or "").strip(),
        "language": (spec.get("language") or "en").strip(),
        "category": (spec.get("category") or "UTILITY").strip().upper(),
        "components": components,
    }
    # Positional keeps {{1}} meaning "first example" regardless of name choice.
    payload["parameter_format"] = "POSITIONAL"
    return payload


# ── live API ──────────────────────────────────────────────────────────────────

def _waba_url(path: str = "") -> str:
    if not meta_templates_configured():
        raise ValueError(_not_configured())
    base = (
        f"{Config.META_GRAPH_URL}/{Config.META_API_VERSION}/"
        f"{Config.META_BUSINESS_ACCOUNT_ID}"
    )
    return f"{base}/{path}" if path else base


def _headers() -> Dict[str, str]:
    return {
        "Authorization": f"Bearer {Config.META_ACCESS_TOKEN}",
        "Content-Type": "application/json",
    }


def _raise_for_meta(response: "httpx.Response", action: str) -> Dict[str, Any]:
    """Turn Meta's error envelope into one readable sentence."""
    text = (response.text or "").strip()
    if 200 <= response.status_code < 300:
        try:
            import json as _json

            return _json.loads(text) if text else {}
        except ValueError:
            return {"raw": text}

    detail = text[:400]
    try:
        import json as _json

        parsed = _json.loads(text)
        err = parsed.get("error") or {}
        if err.get("message"):
            detail = err["message"]
            if err.get("error_user_msg"):
                detail = f"{detail} ({err['error_user_msg']})"
            if err.get("code"):
                detail = f"{detail} [code {err['code']}]"
    except ValueError:
        parsed = None

    logger.warning("Meta template %s failed status=%s body=%s", action, response.status_code, text[:300])
    raise ValueError(f"Meta rejected the template {action}: {detail}")


async def submit_template(spec: Dict[str, Any]) -> Dict[str, Any]:
    """Create the template on the WABA and submit it for review."""
    payload = build_template_payload(spec)
    url = _waba_url("message_templates")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=10.0)) as client:
            response = await client.post(url, json=payload, headers=_headers())
    except httpx.HTTPError as exc:
        raise ValueError(f"Could not reach Meta: {exc}") from exc
    return _raise_for_meta(response, "submission")


async def list_templates(limit: int = 200) -> List[Dict[str, Any]]:
    """Everything on the WABA with its current review state."""
    url = _waba_url("message_templates")
    params = {
        "limit": limit,
        "fields": "id,name,status,category,language,rejected_reason,quality_score,components",
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=10.0)) as client:
            response = await client.get(url, params=params, headers=_headers())
    except httpx.HTTPError as exc:
        raise ValueError(f"Could not reach Meta: {exc}") from exc
    data = _raise_for_meta(response, "list")
    return data.get("data") or []


async def delete_template(name: str) -> Dict[str, Any]:
    """Delete by name. Meta removes every language variant sharing that name."""
    if not (name or "").strip():
        raise ValueError("Template name is required.")
    url = _waba_url("message_templates")
    params = {"name": name.strip()}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=10.0)) as client:
            response = await client.delete(url, params=params, headers=_headers())
    except httpx.HTTPError as exc:
        raise ValueError(f"Could not reach Meta: {exc}") from exc
    return _raise_for_meta(response, "deletion")


# ── read-side shaping ─────────────────────────────────────────────────────────

STATUS_MEANING = {
    "APPROVED": "Approved. Safe to send.",
    "PENDING": "With Meta for review. Usually minutes, sometimes a day.",
    "REJECTED": "Rejected. Read the reason, fix the text, submit again.",
    "PAUSED": "Paused after poor feedback. Sending is blocked.",
    "DISABLED": "Disabled by Meta. Sending is blocked.",
    "IN_APPEAL": "Under appeal.",
    "PENDING_DELETION": "Being deleted.",
}

REJECTION_MEANING = {
    "NONE": "",
    "ABUSIVE_CONTENT": "Content read as abusive or promotional in a utility template.",
    "INVALID_FORMAT": "Structure or variable numbering is wrong.",
    "PROMOTIONAL": "Utility template whose wording reads as marketing.",
    "TAG_CONTENT_MISMATCH": "Content does not match the chosen category.",
    "INCORRECT_CATEGORY": "Wrong category. Marketing copy in a utility template.",
    "SCAM": "Content flagged as a scam pattern.",
}


def shape_template(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Flatten one Meta template record into something the UI can render."""
    components = raw.get("components") or []
    body_text = ""
    footer_text = ""
    header_text = ""
    buttons: List[Dict[str, Any]] = []
    for comp in components:
        ctype = (comp.get("type") or "").upper()
        if ctype == "BODY":
            body_text = comp.get("text") or ""
        elif ctype == "HEADER":
            header_text = comp.get("text") or ""
        elif ctype == "FOOTER":
            footer_text = comp.get("text") or ""
        elif ctype == "BUTTONS":
            buttons = comp.get("buttons") or []

    rejected = (raw.get("rejected_reason") or "NONE").upper()
    status = (raw.get("status") or "").upper()
    return {
        "id": raw.get("id"),
        "name": raw.get("name"),
        "language": raw.get("language"),
        "language_label": LANGUAGES.get(raw.get("language"), raw.get("language")),
        "category": raw.get("category"),
        "status": status,
        "status_meaning": STATUS_MEANING.get(status, ""),
        "rejected_reason": rejected,
        "rejection_meaning": REJECTION_MEANING.get(rejected, ""),
        "quality_score": (raw.get("quality_score") or {}).get("score"),
        "header_text": header_text,
        "body_text": body_text,
        "footer_text": footer_text,
        "buttons": buttons,
        "variable_count": len(extract_variables(body_text)) or len(extract_variables(header_text)),
        "approved": status == "APPROVED",
    }


def template_name_from_label(label: str) -> str:
    """Turn 'Google Review Gujarati' into 'google_review_gujarati'.

    Meta only accepts the second form, and people type the first.
    """
    slug = re.sub(r"[^a-z0-9]+", "_", (label or "").strip().lower())
    slug = re.sub(r"_+", "_", slug).strip("_")
    return slug[:512]
