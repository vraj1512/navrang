"""Identity numbers that may appear on a printed bill.

IE1 bills must never print Aadhaar or PAN, whether or not the customer has the
number on file. NJ keeps printing them.
"""


def identity_numbers_for_pdf(invoice: dict, aadhar: str, pan: str) -> tuple[str, str]:
    if (invoice.get("firm_id") or "NJ") == "IE1":
        return "", ""
    return aadhar, pan
