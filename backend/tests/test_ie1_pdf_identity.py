"""IE1 bills must not print Aadhaar or PAN at all.

The user's rule is absolute: not on the PDF, whether or not the customer has
the number on file. NJ keeps printing them.
"""
from app.utils.invoice_pii import identity_numbers_for_pdf


def test_ie1_pdf_drops_identity_numbers():
    aadhar, pan = identity_numbers_for_pdf(
        {"firm_id": "IE1"}, "123456789012", "ABCDE1234F"
    )

    assert aadhar == ""
    assert pan == ""


def test_nj_pdf_keeps_identity_numbers():
    aadhar, pan = identity_numbers_for_pdf(
        {"firm_id": "NJ"}, "123456789012", "ABCDE1234F"
    )

    assert aadhar == "123456789012"
    assert pan == "ABCDE1234F"


def test_invoice_without_firm_is_treated_as_nj():
    aadhar, pan = identity_numbers_for_pdf({}, "123456789012", "ABCDE1234F")

    assert aadhar == "123456789012"
    assert pan == "ABCDE1234F"
