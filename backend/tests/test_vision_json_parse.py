"""The vision JSON parser must survive Claude-proxy code fences.

Live probe of /api/wacrm-media/vision showed the configured OpenAI-
compatible proxy fronts Claude, which wraps JSON in ```json fences even
in json_object mode. Bare json.loads threw away perfectly good
descriptions; _parse_json_content strips the fence first.
"""

import pytest

from app.services.ai_vision_service import _parse_json_content


def test_bare_json():
    assert _parse_json_content('{"item_type": "bangle"}') == {"item_type": "bangle"}


def test_json_fence():
    raw = '```json\n{"item_type": "ring", "confidence": 0.9}\n```'
    assert _parse_json_content(raw) == {"item_type": "ring", "confidence": 0.9}


def test_plain_fence_and_whitespace():
    raw = '  ```\n{"a": 1}\n```  '
    assert _parse_json_content(raw) == {"a": 1}


def test_empty_and_none_raise():
    for bad in ("", None, "   "):
        with pytest.raises(Exception):
            _parse_json_content(bad)


def test_garbage_raises():
    with pytest.raises(Exception):
        _parse_json_content("not json at all")
