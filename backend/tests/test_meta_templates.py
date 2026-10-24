"""Template payloads asserted against Meta's documented request shape.

The two failures worth guarding are the ones that look like bugs rather than
missing fields: a variable without an example, and variables numbered with a
gap. Both are rejected at submission time, so the error arrives before review
and reads like our bug.
"""

import os

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.meta_templates_service import (
    build_template_payload,
    extract_variables,
    shape_template,
    template_name_from_label,
    validate_spec,
)


def base_spec(**over):
    spec = {
        "name": "order_ready",
        "language": "en",
        "category": "UTILITY",
        "header_format": "NONE",
        "header_text": "",
        "body": "Your order is ready.",
        "footer_text": "",
        "examples": [],
        "buttons": [],
    }
    spec.update(over)
    return spec


# ── variables ─────────────────────────────────────────────────────────────────

def test_extract_variables_sorted_and_unique():
    assert extract_variables("Hi {{2}}, order {{1}} and again {{2}}") == [1, 2]


def test_extract_variables_tolerates_spaces():
    assert extract_variables("Hi {{ 1 }}") == [1]


def test_no_variables_is_valid():
    assert validate_spec(base_spec()) == []


def test_variable_gap_is_rejected():
    """{{1}} and {{3}} with no {{2}} is rejected by Meta at submit time."""
    errors = validate_spec(base_spec(body="Hi {{1}}, order {{3}}", examples=["A", "B"]))
    assert any("no gaps" in e for e in errors)


# ── examples: the gotcha that looks like a bug ───────────────────────────────

def test_variable_without_example_is_rejected():
    errors = validate_spec(base_spec(body="Hi {{1}}, your order is ready."))
    assert any("example values" in e for e in errors)


def test_example_count_must_match_variable_count():
    errors = validate_spec(
        base_spec(body="Hi {{1}}, order {{2}} ready", examples=["Ramesh"])
    )
    assert any("1 example" in e or "must match" in e for e in errors)


def test_matching_examples_pass():
    assert validate_spec(
        base_spec(body="Hi {{1}}, order {{2}} ready", examples=["Ramesh", "A-19"])
    ) == []


def test_blank_example_is_rejected():
    errors = validate_spec(
        base_spec(body="Hi {{1}}, order {{2}} ready", examples=["Ramesh", "  "])
    )
    assert any("filled in" in e for e in errors)


# ── name rules ───────────────────────────────────────────────────────────────

def test_name_must_be_lowercase_underscores():
    errors = validate_spec(base_spec(name="Order Ready!"))
    assert any("lowercase" in e for e in errors)


def test_name_rejects_leading_underscore():
    errors = validate_spec(base_spec(name="_order"))
    assert any("underscore" in e for e in errors)


def test_name_rejects_double_underscore():
    errors = validate_spec(base_spec(name="order__ready"))
    assert any("underscore" in e for e in errors)


def test_label_is_slugged_into_a_valid_name():
    assert template_name_from_label("Google Review - Gujarati") == "google_review_gujarati"


# ── length limits ────────────────────────────────────────────────────────────

def test_body_over_1024_is_rejected():
    errors = validate_spec(base_spec(body="x" * 1025))
    assert any("1024" in e for e in errors)


def test_footer_over_60_is_rejected():
    errors = validate_spec(base_spec(footer_text="x" * 61))
    assert any("60" in e for e in errors)


def test_header_over_60_is_rejected():
    errors = validate_spec(
        base_spec(header_format="TEXT", header_text="x" * 61)
    )
    assert any("60" in e for e in errors)


# ── buttons ──────────────────────────────────────────────────────────────────

def test_four_quick_replies_rejected_meta_allows_three():
    buttons = [{"type": "QUICK_REPLY", "text": f"B{i}"} for i in range(4)]
    errors = validate_spec(base_spec(buttons=buttons))
    assert any("quick-reply" in e for e in errors)


def test_three_quick_replies_pass():
    buttons = [{"type": "QUICK_REPLY", "text": f"B{i}"} for i in range(3)]
    assert validate_spec(base_spec(buttons=buttons)) == []


def test_url_button_without_https_rejected():
    errors = validate_spec(
        base_spec(buttons=[{"type": "URL", "text": "View", "url": "www.x.com"}])
    )
    assert any("https" in e for e in errors)


def test_button_text_over_25_rejected():
    errors = validate_spec(
        base_spec(buttons=[{"type": "QUICK_REPLY", "text": "x" * 26}])
    )
    assert any("25" in e for e in errors)


def test_two_url_buttons_pass_three_fail():
    two = [
        {"type": "URL", "text": "A", "url": "https://a.com"},
        {"type": "URL", "text": "B", "url": "https://b.com"},
    ]
    assert validate_spec(base_spec(buttons=two)) == []
    three = two + [{"type": "URL", "text": "C", "url": "https://c.com"}]
    assert any("URL buttons" in e for e in validate_spec(base_spec(buttons=three)))


# ── payload shape: exactly what Meta expects ─────────────────────────────────

def test_minimal_payload_has_one_body_component():
    payload = build_template_payload(base_spec())
    assert payload["name"] == "order_ready"
    assert payload["language"] == "en"
    assert payload["category"] == "UTILITY"
    assert payload["parameter_format"] == "POSITIONAL"
    assert payload["components"] == [{"type": "BODY", "text": "Your order is ready."}]


def test_example_is_nested_as_list_of_samples():
    """Meta wants example.body_text = [[...]]: a list of samples, each sample
    being the list of values. A flat list is rejected."""
    payload = build_template_payload(
        base_spec(body="Hi {{1}}, order {{2}} ready", examples=["Ramesh", "A-19"])
    )
    body = next(c for c in payload["components"] if c["type"] == "BODY")
    assert body["example"] == {"body_text": [["Ramesh", "A-19"]]}


def test_header_body_footer_order_preserved():
    payload = build_template_payload(
        base_spec(header_format="TEXT", header_text="Navrang", footer_text="Thank you")
    )
    types = [c["type"] for c in payload["components"]]
    assert types == ["HEADER", "BODY", "FOOTER"]


def test_buttons_component_is_last():
    payload = build_template_payload(
        base_spec(
            header_format="TEXT",
            header_text="Hi",
            buttons=[{"type": "QUICK_REPLY", "text": "Yes"}],
        )
    )
    assert payload["components"][-1]["type"] == "BUTTONS"
    assert payload["components"][-1]["buttons"] == [
        {"type": "QUICK_REPLY", "text": "Yes"}
    ]


def test_url_button_carries_example_suffix():
    payload = build_template_payload(
        base_spec(
            buttons=[
                {"type": "URL", "text": "View", "url": "https://x.com/{{1}}", "example": "A-19"}
            ]
        )
    )
    button = payload["components"][-1]["buttons"][0]
    assert button["example"] == ["A-19"]


def test_no_footer_means_no_footer_component():
    payload = build_template_payload(base_spec())
    assert all(c["type"] != "FOOTER" for c in payload["components"])


# ── read side ────────────────────────────────────────────────────────────────

def test_shape_template_reads_components_and_status():
    raw = {
        "id": "123",
        "name": "googlereview_gujarati",
        "language": "gu",
        "status": "APPROVED",
        "category": "UTILITY",
        "components": [
            {"type": "HEADER", "format": "TEXT", "text": "નમસ્તે"},
            {"type": "BODY", "text": "નમસ્તે {{1}}, અમને રિવ્યૂ આપો"},
            {"type": "FOOTER", "text": "નવરંગ જ્વેલર્સ"},
        ],
    }
    shaped = shape_template(raw)
    assert shaped["approved"] is True
    assert shaped["language_label"] == "Gujarati"
    assert shaped["variable_count"] == 1
    assert "નવરંગ" in shaped["footer_text"]


def test_shape_template_marks_a_rejection_with_meaning():
    shaped = shape_template(
        {
            "name": "promo",
            "status": "REJECTED",
            "rejected_reason": "INCORRECT_CATEGORY",
            "components": [{"type": "BODY", "text": "Sale!"}],
        }
    )
    assert shaped["approved"] is False
    assert "Wrong category" in shaped["rejection_meaning"]


# ── router: no live calls in tests ───────────────────────────────────────────

def test_preview_never_calls_meta(monkeypatch):
    """Preview exists so a rejection is not the first feedback someone gets."""
    import asyncio
    from app.routers import whatsapp_templates

    called = {"n": 0}

    async def boom(*a, **k):
        called["n"] += 1
        raise AssertionError("preview must not reach Meta")

    monkeypatch.setattr(whatsapp_templates, "submit_template", boom)
    spec = whatsapp_templates.TemplateSpec(
        name="order_ready", body="Hi {{1}}", examples=[]
    )
    result = asyncio.run(whatsapp_templates.preview_template(spec, {"username": "t"}))
    assert called["n"] == 0
    assert result["valid"] is False
    assert any("example values" in e for e in result["errors"])


def test_create_rejects_invalid_before_calling_meta(monkeypatch):
    import asyncio
    from fastapi import HTTPException
    from app.config import Config
    from app.routers import whatsapp_templates

    monkeypatch.setattr(Config, "META_ACCESS_TOKEN", "token")
    monkeypatch.setattr(Config, "META_BUSINESS_ACCOUNT_ID", "4749047022007824")

    called = {"n": 0}

    async def boom(*a, **k):
        called["n"] += 1
        return {"id": "1", "status": "PENDING"}

    monkeypatch.setattr(whatsapp_templates, "submit_template", boom)
    spec = whatsapp_templates.TemplateSpec(name="Bad Name", body="hello")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(whatsapp_templates.create_template(spec, {"username": "t"}))
    assert exc.value.status_code == 400
    assert called["n"] == 0


def test_templates_endpoint_is_503_without_waba_id(monkeypatch):
    import asyncio
    from fastapi import HTTPException
    from app.config import Config
    from app.routers import whatsapp_templates

    monkeypatch.setattr(Config, "META_BUSINESS_ACCOUNT_ID", "")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(whatsapp_templates.get_templates(current_user={"username": "t"}))
    assert exc.value.status_code == 503


def test_meta_error_becomes_readable_502(monkeypatch):
    """Meta's error envelope must surface as a sentence, never a raw blob."""
    import asyncio
    from fastapi import HTTPException
    from app.config import Config
    from app.routers import whatsapp_templates

    monkeypatch.setattr(Config, "META_ACCESS_TOKEN", "token")
    monkeypatch.setattr(Config, "META_BUSINESS_ACCOUNT_ID", "4749047022007824")

    async def reject(*a, **k):
        raise ValueError("Meta rejected the template submission: Invalid parameter [code 100]")

    monkeypatch.setattr(whatsapp_templates, "submit_template", reject)
    spec = whatsapp_templates.TemplateSpec(name="order_ready", body="hello")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(whatsapp_templates.create_template(spec, {"username": "t"}))
    assert exc.value.status_code == 502
    assert "Invalid parameter" in str(exc.value.detail)
