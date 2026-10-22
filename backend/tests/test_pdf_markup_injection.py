"""User text must not reach ReportLab as markup.

A Paragraph() parses tags, so an item name like
<img src="http://127.0.0.1:1/x.png"> makes the server fetch that URL while
building the PDF. These fields are free text from the ERP, so they go through
sanitize_pdf_text first.
"""
import inspect

from app.services import hallmark_dispatch_export, pdf_generator


def test_hallmark_dispatch_escapes_every_free_text_paragraph():
    source = inspect.getsource(hallmark_dispatch_export.generate_hallmark_dispatch_pdf)

    assert 'Paragraph(str(row["item"])' not in source
    assert 'Paragraph(str(row["category"])' not in source
    assert 'Paragraph(f"Notes: {dispatch[' not in source
    assert 'Paragraph(centre_summary' not in source
    assert 'Paragraph(address_summary' not in source


def test_invoice_escapes_the_hsn_code():
    source = inspect.getsource(pdf_generator)

    assert "Paragraph(str(item.get('hsn'" not in source


def test_sanitizer_neutralises_the_attack_payload():
    payload = '<img src="http://127.0.0.1:1/x.png"/>'
    escaped = pdf_generator.sanitize_pdf_text(payload)

    assert "<img" not in escaped
    assert "&lt;img" in escaped
