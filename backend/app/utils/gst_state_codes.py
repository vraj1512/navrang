"""
GST State Codes — first 2 digits of every GSTIN are the state code.
Used for: place-of-supply detection, IGST vs CGST+SGST routing, e-invoice JSON.
"""

# Numeric state code → State name (per GST act schedule)
STATE_CODES = {
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "25": "Daman and Diu",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "28": "Andhra Pradesh (Old)",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
    "99": "Centre Jurisdiction",
}

# Reverse map: state name → code
NAME_TO_CODE = {v.lower(): k for k, v in STATE_CODES.items()}


def code_for_state(state_name: str) -> str:
    """Get numeric state code for a state name. Defaults to '24' (Gujarat) if not found."""
    if not state_name:
        return "24"
    return NAME_TO_CODE.get(state_name.lower().strip(), "24")


def state_for_code(code: str) -> str:
    """Get state name for a numeric code. Returns empty string if not found."""
    return STATE_CODES.get(str(code).zfill(2), "")


def state_code_from_gstin(gstin: str) -> str:
    """Extract state code from GSTIN (first 2 chars). Returns empty if invalid."""
    if not gstin or len(gstin) < 2:
        return ""
    return gstin[:2]
