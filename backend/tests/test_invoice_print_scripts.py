"""The iOS home-screen print path must never dead-end on a JS typo.

The first version of the share fallback called `URL.createObjectURL(blob)`
where no `blob` existed. Every iPhone that could not hand a PDF straight to the
share sheet got "Could not prepare the PDF" instead of a saved file. These
checks keep the working fallback in all four invoice designs.
"""

from pathlib import Path

import pytest

TEMPLATES = Path(__file__).resolve().parents[1] / "app" / "templates" / "invoices"
DESIGNS = ["v1_editorial.html", "v1_einvoice.html", "v1_quotation.html", "v1_ie1.html", "v2_invoice.html"]


@pytest.mark.parametrize("name", DESIGNS)
def test_share_fallback_uses_the_file_it_fetched(name):
    text = (TEMPLATES / name).read_text(encoding="utf-8")
    assert "function shareOrSave(file)" in text
    assert "URL.createObjectURL(file)" in text
    assert "createObjectURL(blob)" not in text
    assert "Open this page in Safari" not in text


@pytest.mark.parametrize("name", DESIGNS)
def test_share_is_not_started_after_an_await(name):
    """Web Share needs the live tap; a slow PDF asks for a second tap instead."""
    text = (TEMPLATES / name).read_text(encoding="utf-8")
    assert "var IOS_PRINT = PDF_URL && isIOS();" in text
    assert "IOS_PWA" not in text
    assert "var preparingPdf = false;" in text
    assert "PDF ready. Tap Print / Share PDF again." in text
    assert "sharePdf" not in text
