"""Business-card OCR and parsing — free, self-hosted, engine-agnostic.

Why this exists: at an exhibition you come back with hundreds of cards. Paying
per-card for a cloud vision model is wasteful when the text is plain printed
Latin. Tesseract reads it locally for free.

The engine is swappable (tesseract | rapidocr) because OCR only produces text;
all the structuring and validation below is ours and never changes.

The important safety idea: an OCR'd GSTIN can be silently wrong. GSTINs carry a
check digit, so we verify it and flag (or safely repair) anything suspect rather
than saving a bad GST number.
"""

from __future__ import annotations

import io
import logging
import re
import subprocess
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

BASE36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"

GSTIN_PATTERN = re.compile(r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
# Loose finder: allows OCR noise around the real token.
GSTIN_SEARCH = re.compile(r"\b([0-9OQILSB]{2}[A-Z0-9]{13})\b")
EMAIL_PATTERN = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
WEBSITE_PATTERN = re.compile(r"\b(?:https?://|www\.)[^\s,;]+", re.IGNORECASE)
PIN_PATTERN = re.compile(r"(?<!\d)(\d{6})(?!\d)")
MOBILE_PATTERN = re.compile(r"(?<!\d)([6-9]\d{9})(?!\d)")
# Landline: 2-5 digit STD code then 6-8 digit number, usually hyphenated.
LANDLINE_PATTERN = re.compile(r"(?<!\d)(\d{2,5})[-\s](\d{6,8})(?!\d)")


def _join_digit_groups(text: str) -> str:
    """Drop separators that sit BETWEEN digits so '98250 41733' reads as one number.

    Letters are left alone, so a GSTIN's digit groups ('24' ... '2459' ... '1')
    are never glued into a fake phone number.

    IMPORTANT: only spaces, tabs, hyphens and dots are joined — NOT newlines.
    ``\s`` also matches ``\n``, which glued the last number on one line to the
    first number on the next, destroying BOTH the phone and the PIN
    ('Mob 9900112233' + '360001' became '9900112233360001').
    """
    return re.sub(r"(?<=\d)[ \t\-.]{1,2}(?=\d)", "", text or "")

SUPPORTED_ENGINES = ("tesseract", "rapidocr")

_WEBSITE_NOISE = ("gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "rediffmail.com")

FIRM_KEYWORDS = (
    "jeweller", "jeweler", "jewell", "jewel", "gems", "jewels",
    "gold", "diamond", "ornament", "creation", "exports", "enterprise",
    "traders", "trading", "bullion", "impex", "& sons", "and sons",
)

NAME_PREFIXES = ("mr.", "mrs.", "ms.", "shri", "smt.", "prop", "proprietor", "partner")

# Words that make a line a tagline rather than the firm's legal name.
# ('Gold & Diamond Jewellery' is a slogan; 'SHREE NAKODA JEWELLERS' is the firm.)
GENERIC_FIRM_WORDS = {
    "gold", "silver", "diamond", "diamonds", "jewellery", "jewelry", "jewellers",
    "jewelers", "jewels", "gems", "ornaments", "and", "&", "of", "the", "since",
    "est", "estd", "wholesale", "retail", "manufacturer", "manufacturers",
    "dealers", "dealer", "imitation", "artificial", "fashion", "antique", "new",
}

# Strong suffixes that mark a real trading name.
STRONG_FIRM_SUFFIXES = (
    "jewellers", "jewelers", "jewels", "jewell", "enterprise", "enterprises",
    "traders", "trading", "bullion", "impex", "exports", "imports", "& sons",
    "and sons", "& co", "&co", "company", "corporation", "gems", "creations",
    "creation", "industries", "agency", "agencies",
)

# Words that signal an address / shop line rather than a name.
ADDRESS_WORDS = (
    "road", "street", "market", "shop", "bazar", "bazaar", "complex", "tower",
    "nagar", "society", "floor", "opp", "near", "plot", "gidc", "estate",
    "building", "bldg", "chowk", "cross", "lane", "gali", "block", "sector",
    "industrial", "highway", "station", "centre", "center", "branch", "office",
    "showroom", "mangal", "chambers", "arcade", "plaza", "emporio",
)

# Common Gujarat/Junagadh-area cities; used only as a nudge, never authoritative.
KNOWN_CITIES = (
    "junagadh", "rajkot", "ahmedabad", "surat", "vadodara", "baroda", "bhavnagar",
    "jamnagar", "gondal", "morbi", "porbandar", "amreli", "veraval", "bhuj",
    "gandhinagar", "navsari", "anand", "nadiad", "mehsana", "surendranagar",
    "palitana", "botad", "somnath", "diu", "mumbai", "delhi", "jaipur", "kolkata",
)

KNOWN_STATES = (
    "gujarat", "maharashtra", "rajasthan", "delhi", "karnataka", "tamil nadu",
    "west bengal", "madhya pradesh", "uttar pradesh", "punjab", "haryana",
    "kerala", "telangana", "andhra pradesh", "bihar", "goa",
)

# The first two digits of a GSTIN are the registered state. Authoritative, and
# free information the parser used to throw away.
GSTIN_STATE_CODES = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab",
    "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi",
    "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
    "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
    "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam",
    "19": "West Bengal", "20": "Jharkhand", "21": "Odisha",
    "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
    "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala",
    "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
    "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
}


# ── GSTIN validation ──────────────────────────────────────────────────────────

def gstin_check_digit(first14: str) -> Optional[str]:
    """Compute the GSTIN check character for the first 14 characters."""
    if len(first14) != 14:
        return None
    total = 0
    for index, char in enumerate(first14):
        value = BASE36.find(char)
        if value < 0:
            return None
        factor = 1 if index % 2 == 0 else 2
        product = value * factor
        total += product // 36 + product % 36
    return BASE36[(36 - total % 36) % 36]


def is_valid_gstin(value: str) -> bool:
    token = (value or "").strip().upper()
    if len(token) != 15 or not GSTIN_PATTERN.match(token):
        return False
    return gstin_check_digit(token[:14]) == token[14]


def _gstin_lookalikes(token: str) -> List[str]:
    """Generate candidates by swapping ONE character for a camera-confusable one.

    Bidirectional on purpose: a camera that reads U as O must be able to go
    back from O to U, not only O to 0.
    """
    confusion_groups = (
        {"0", "O", "Q", "D"},
        {"1", "I", "L", "J"},
        {"5", "S"},
        {"8", "B"},
        {"2", "Z"},
        {"6", "G"},
        {"V", "U"},
        {"C", "G"},
        {"E", "F"},
        {"H", "N"},
        {"K", "X"},
        {"M", "W"},
        {"P", "R"},
    )
    index_of = {}
    for group in confusion_groups:
        for ch in group:
            index_of.setdefault(ch, set()).update(group)

    candidates = []
    for i, ch in enumerate(token):
        for alt in index_of.get(ch, ()):  # every lookalike of this character
            if alt != ch:
                candidates.append(token[:i] + alt + token[i + 1:])
    return candidates


def repair_gstin(token: str) -> tuple[Optional[str], Optional[str]]:
    """Deliberately returns None: auto-repair was removed on purpose.

    With a realistic confusion map, one swap can produce multiple valid GSTINs,
    and choosing between them is guessing on a tax ID. Wrong GST number saved
    silently is worse than a flagged one. The UI asks the human instead.

    Kept as a function so call sites and tests document the decision.
    """
    return None, None


def _looks_like_gstin_attempt(token: str) -> bool:
    """Structurally plausible GSTIN, ignoring OCR-confusable characters.

    Used ONLY to decide whether a failed-checksum token deserves a warning.
    Without this filter every card produced a bogus warning, because the old
    finder scanned the whole alphanumeric soup with separators stripped.
    """
    if len(token) != 15:
        return False
    t = token.upper()
    digit_like = set("0123456789OQILSB")
    alpha_like = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    return (
        t[0] in digit_like
        and t[1] in digit_like
        and all(c in alpha_like for c in t[2:7])
        and all(c in digit_like for c in t[7:11])
        and t[11] in alpha_like
        and t[13] == "Z"
    )


def _gstin_candidates(text: str) -> List[str]:
    """Collect GSTIN-sized tokens from real words, not a stripped blob.

    A GSTIN is printed as one word ('24AAKFN2459A1ZK') or occasionally two
    ('24AAKFN 2459A1ZK'), so we consider single tokens of length 15 and
    adjacent pairs that add up to 15. Tokens a character or two off (a camera
    that merged or dropped a glyph) are also sliced into 15-character windows,
    so a slightly mangled read can still be recognised as valid.
    """
    upper = (text or "").upper()
    tokens = re.findall(r"[A-Z0-9]+", upper)
    candidates: List[str] = []
    for index, token in enumerate(tokens):
        if len(token) == 15:
            candidates.append(token)
        elif 14 <= len(token) <= 18:
            for offset in range(len(token) - 14):
                candidates.append(token[offset:offset + 15])
        if index + 1 < len(tokens) and len(token) + len(tokens[index + 1]) == 15:
            candidates.append(token + tokens[index + 1])
    return candidates


# A card that literally says "GSTIN" but yields nothing valid must still warn,
# whatever shape the mangling took.
_GST_LABEL = re.compile(r"\bGST(?:IN|NO|N)?\b", re.IGNORECASE)
_GSTIN_SIZED_TOKEN = re.compile(r"[A-Za-z0-9]{14,18}")


def find_gstin(text: str) -> tuple[Optional[str], List[str]]:
    """Locate a GSTIN in raw OCR text. Returns (gstin, warnings).

    Only a checksum-valid GSTIN is ever returned. Anything that genuinely
    looks like a GSTIN but fails the checksum is reported as a warning for the
    human to fix on the review screen — we never guess.
    """
    warnings: List[str] = []
    candidates = _gstin_candidates(text)

    for candidate in candidates:
        if is_valid_gstin(candidate):
            return candidate, warnings

    # Warn when the token is structurally GSTIN-shaped, OR when the card
    # explicitly claims to carry a GSTIN. The second clause matters: a badly
    # mangled read can lose its 'Z' entirely and no shape test survives it.
    # The label requirement is what keeps this from firing on every card.
    plausible = [c for c in candidates if _looks_like_gstin_attempt(c)]
    if not plausible and _GST_LABEL.search(text or ""):
        plausible = _GSTIN_SIZED_TOKEN.findall((text or "").upper())[:1]

    if plausible:
        warnings.append(
            f"GSTIN-like text '{plausible[0]}' failed its checksum — please verify or clear it"
        )
    return None, warnings


# ── OCR engines ──────────────────────────────────────────────────────────────

def _preprocess(image_bytes: bytes) -> bytes:
    """Upscale small photos and flatten to grayscale — cheap accuracy win."""
    try:
        from PIL import Image, ImageOps
    except ImportError:  # pragma: no cover - Pillow is a hard dependency in prod
        return image_bytes

    try:
        with Image.open(io.BytesIO(image_bytes)) as image:
            image = image.convert("L")
            longest = max(image.size)
            if longest and longest < 1400:
                scale = min(3.0, 1400 / longest)
                image = image.resize(
                    (int(image.width * scale), int(image.height * scale)),
                    Image.LANCZOS,
                )
            image = ImageOps.autocontrast(image)
            buffer = io.BytesIO()
            image.save(buffer, format="PNG")
            return buffer.getvalue()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Card image preprocess failed, using raw bytes: %s", exc)
        return image_bytes


def _ocr_tesseract(image_bytes: bytes, timeout: int) -> str:
    prepared = _preprocess(image_bytes)
    try:
        result = subprocess.run(
            ["tesseract", "stdin", "stdout", "--psm", "6", "-l", "eng"],
            input=prepared,
            capture_output=True,
            timeout=timeout,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("OCR engine (tesseract) is not installed on the server") from exc
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("OCR timed out reading this card") from exc

    if result.returncode != 0:
        detail = (result.stderr or b"").decode("utf-8", "ignore").strip()[:200]
        raise RuntimeError(f"OCR failed: {detail or 'unknown error'}")
    return (result.stdout or b"").decode("utf-8", "ignore")


def _ocr_rapidocr(image_bytes: bytes, timeout: int) -> str:
    """Optional higher-accuracy engine (PaddleOCR models on ONNX).

    Opt-in via OCR_ENGINE=rapidocr. Kept optional so the default install stays
    small; raises a clear error when not installed.
    """
    del timeout
    try:
        from rapidocr_onnxruntime import RapidOCR  # type: ignore
        import numpy as np
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError(
            "RapidOCR is not installed in this image (OCR_ENGINE=rapidocr needs the rapidocr extra)"
        ) from exc

    with Image.open(io.BytesIO(image_bytes)) as image:
        array = np.array(image.convert("RGB"))
    engine = RapidOCR()
    result, _elapsed = engine(array)
    if not result:
        return ""
    return "\n".join(line[1] for line in result if len(line) > 1)


def ocr_image(image_bytes: bytes, engine: Optional[str] = None, timeout: int = 30) -> Dict[str, Any]:
    """Run OCR and return {engine, text, warnings}."""
    if not image_bytes:
        raise ValueError("No image supplied")

    import os

    chosen = (engine or os.getenv("OCR_ENGINE") or "tesseract").strip().lower()
    if chosen not in SUPPORTED_ENGINES:
        chosen = "tesseract"

    warnings: List[str] = []
    try:
        text = _ocr_rapidocr(image_bytes, timeout) if chosen == "rapidocr" else _ocr_tesseract(image_bytes, timeout)
    except RuntimeError:
        if chosen == "rapidocr":
            # Fall back rather than fail the whole capture.
            warnings.append("RapidOCR unavailable — used Tesseract instead")
            chosen = "tesseract"
            text = _ocr_tesseract(image_bytes, timeout)
        else:
            raise

    return {"engine": chosen, "text": text, "warnings": warnings}


# ── Parsing ──────────────────────────────────────────────────────────────────

def _clean_lines(text: str) -> List[str]:
    lines = []
    for raw in (text or "").splitlines():
        line = raw.strip(" \t|•·-—_")
        line = re.sub(r"\s{2,}", " ", line).strip()
        if len(line) >= 2:
            lines.append(line)
    return lines


def _looks_like_firm(line: str) -> bool:
    lowered = line.lower()
    return any(keyword in lowered for keyword in FIRM_KEYWORDS)


def _is_junk_line(line: str) -> bool:
    """A line that carries no name/address value (contacts, email, website)."""
    if EMAIL_PATTERN.search(line) or WEBSITE_PATTERN.search(line):
        return True
    digits = re.sub(r"\D", "", line or "")
    letters = re.sub(r"[^A-Za-z]", "", line or "")
    # A line that is essentially *just* a phone number is junk — but an address
    # line that merely CONTAINS a phone number is still a real address, and the
    # old rule threw those away.
    return len(digits) >= 10 and len(letters) <= 4


def _looks_like_address(line: str) -> bool:
    """Heuristic: does this line describe a location rather than a name?"""
    lowered = (line or "").lower()
    if any(word in lowered for word in ADDRESS_WORDS):
        return True
    if PIN_PATTERN.search(line or ""):
        return True
    if "," in (line or "") and any(ch.isdigit() for ch in line or ""):
        return True
    return False


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def _extract_phones(text: str) -> List[str]:
    joined = _join_digit_groups(text)
    found: List[str] = []
    seen: List[str] = []

    def _add(value: str) -> None:
        digits = _digits(value)
        if not digits:
            return
        # One physical number must not be reported twice. A hyphenated landline
        # whose digits duplicate a mobile found on the joined text used to be
        # emitted as BOTH contact and alternate.
        if any(digits in other or other in digits for other in seen):
            return
        seen.append(digits)
        found.append(value)

    # Mobiles are collected first on purpose: for a supplier the mobile is the
    # reachable number, so it should become the primary contact even when the
    # card prints the landline above it.
    for match in MOBILE_PATTERN.finditer(joined):
        _add(match.group(1))

    # Landlines: keep the STD split for readability, and read them from the RAW
    # text (a hyphen/space is part of the STD formatting).
    for match in LANDLINE_PATTERN.finditer(text):
        area, number = match.group(1), match.group(2)
        if len(area) + len(number) >= 10:
            _add(f"{area}-{number}")

    return found


def _extract_pin(text: str) -> Optional[str]:
    """Find a 6-digit PIN, ignoring digits that belong to phones/GSTIN."""
    scrubbed = _join_digit_groups(text)
    for phone in _extract_phones(text):
        scrubbed = scrubbed.replace(phone.replace("-", ""), " ")
    scrubbed = re.sub(r"[0-9OQILSB]{2}[A-Z0-9]{13}", " ", scrubbed.upper())

    for match in PIN_PATTERN.finditer(scrubbed):
        value = match.group(1)
        if value.startswith(("0", "9")):
            continue  # Indian PINs never start 0 or 9
        return value
    return None


def _guess_city_state(
    lines: List[str], text: str, gstin: Optional[str] = None
) -> tuple[Optional[str], Optional[str]]:
    """Pick the city/state that appears EARLIEST in the text, not by list order.

    The old version returned whichever known city happened to come first in
    KNOWN_CITIES, so a card mentioning Rajkot in the address and Junagadh in a
    tagline could be filed under the wrong town.
    """
    lowered = (text or "").lower()

    def _earliest(candidates) -> Optional[str]:
        best_pos, best_val = None, None
        for value in candidates:
            match = re.search(rf"\b{re.escape(value)}\b", lowered)
            if match and (best_pos is None or match.start() < best_pos):
                best_pos, best_val = match.start(), value
        return best_val

    city = _earliest(KNOWN_CITIES)
    if city:
        city = "Vadodara" if city == "baroda" else city.title()

    state = _earliest(KNOWN_STATES)
    if state:
        state = state.title()

    # The GSTIN's first two digits ARE the state code — free, authoritative
    # state information that the old parser never used.
    if not state and gstin:
        state = GSTIN_STATE_CODES.get(gstin[:2])

    # Last resort: a line containing a PIN, minus any address words.
    if not city:
        for line in lines:
            if not PIN_PATTERN.search(line):
                continue
            chunk = re.split(r"[,|-]", line)[0].strip()
            chunk = re.sub(r"[^A-Za-z\s]", "", chunk).strip()
            words = [w for w in chunk.split() if w.lower() not in ADDRESS_WORDS]
            chunk = " ".join(words).strip()
            # Reject junk like "Shop", "Plot 4" — the old code happily returned them.
            if 2 < len(chunk) <= 40:
                city = chunk.title()
                break

    return city, state


def _looks_like_web_address(line: str) -> bool:
    """A website or domain rather than a firm name.

    OCR often mangles 'www.nakodajewellers.in' into something like
    'ww. nakodajewellersin', which comfortably passes a keyword test because it
    contains 'jewell'. It is a web address, not a trading name.
    """
    stripped = (line or "").strip().lower()
    if not stripped:
        return False
    if re.match(r"^(https?://|www\.)", stripped):
        return True
    squashed = re.sub(r"\s+", "", stripped)
    return bool(re.match(r"^[a-z0-9-]+(\.[a-z0-9-]+)+$", squashed))


def _firm_score(line: str, index: int) -> float:
    """How much does this line look like the firm's trading name?

    A slogan like 'Gold & Diamond Jewellery' used to beat the real name
    'SHREE NAKODA JEWELLERS' because both contained a keyword and the slogan
    came first on the card.
    """
    lowered = line.lower()
    words = [w for w in re.split(r"[^a-z&]+", lowered) if w]
    content = [w for w in words if w not in GENERIC_FIRM_WORDS]

    score = 0.0
    if any(suffix in lowered for suffix in STRONG_FIRM_SUFFIXES):
        score += 3.0
    if _looks_like_firm(line):
        score += 2.0
    if line.isupper() and len(line) > 3:
        score += 1.5
    if _looks_like_address(line):
        score -= 5.0
    if _looks_like_web_address(line):
        score -= 6.0
    if any(ch.isdigit() for ch in line):
        score -= 1.0
    if not content:
        # Every word is generic -> a tagline, not a name.
        score -= 4.0
    if not (2 < len(line) <= 60):
        score -= 5.0
    score += max(0, 8 - index) * 0.15
    return score


def _person_score(line: str, firm: Optional[str], index: int) -> float:
    """How much does this line look like a person's name?"""
    if not line or line == firm:
        return -99.0
    if _is_junk_line(line) or _looks_like_address(line):
        return -99.0
    if any(ch.isdigit() for ch in line):
        return -99.0
    if not (2 < len(line) <= 40):
        return -99.0

    lowered = line.lower()
    words = line.split()
    if len(words) > 4:
        return -99.0
    if any(keyword in lowered for keyword in FIRM_KEYWORDS):
        return -99.0

    prefixed = any(lowered.startswith(prefix) for prefix in NAME_PREFIXES)
    # A lone alphabetic word is far more likely a city, a surname or a stray
    # label than a person's full name, so it is not accepted on its own. This is
    # what let the old parser invent a name from a tagline.
    if not prefixed and len(words) < 2:
        return -99.0

    score = 0.0
    if prefixed:
        score += 5.0
    if len(words) in (2, 3):
        score += 1.0
    if line.isupper():
        score += 0.3
    score += max(0, 8 - index) * 0.1
    return score


def parse_business_card(text: str) -> Dict[str, Any]:
    """Turn raw OCR text into editable supplier fields plus warnings.

    Also returns ``unmatched_lines`` — text the OCR read but that did not belong
    to any field — so the review screen can ask the human what to do with it
    instead of throwing it away.
    """
    warnings: List[str] = []
    lines = _clean_lines(text)

    gst_number, gst_warnings = find_gstin(text)
    warnings.extend(gst_warnings)

    emails = EMAIL_PATTERN.findall(text or "")
    email = emails[0] if emails else None

    websites = [w.rstrip(".,;") for w in WEBSITE_PATTERN.findall(text or "")]
    websites = [w for w in websites if not any(noise in w.lower() for noise in _WEBSITE_NOISE)]
    website = websites[0] if websites else None

    phones = _extract_phones(text)
    contact = phones[0] if phones else None
    alternate = phones[1] if len(phones) > 1 else None
    if not phones:
        warnings.append("No phone number found — check the card photo")

    pin_code = _extract_pin(text)
    city, state = _guess_city_state(lines, text or "", gst_number)

    # Firm: highest scoring early line wins.
    firm, firm_index = None, None
    best_firm_score = 0.0
    for index, line in enumerate(lines[:8]):
        score = _firm_score(line, index)
        if score > best_firm_score:
            best_firm_score, firm, firm_index = score, line, index
    if not firm:
        warnings.append("Could not tell the firm name — please type it")

    # Person: highest scoring line that plausibly is a person.
    name, name_index = None, None
    best_person_score = 0.0
    for index, line in enumerate(lines[:8]):
        score = _person_score(line, firm, index)
        if score > best_person_score:
            best_person_score, name, name_index = score, line, index
    if name:
        cleaned_name = re.sub(
            r"^(mr\.|mrs\.|ms\.|shri|smt\.|prop(?:rietor)?|partner)\s*[:\-]?\s*",
            "",
            name,
            flags=re.IGNORECASE,
        ).strip()
        name = cleaned_name.title() if cleaned_name else None

    # Address lines: every line that describes a location.
    address_indices = [
        index
        for index, line in enumerate(lines)
        if not _is_junk_line(line)
        and line not in {firm, name}
        and _looks_like_address(line)
    ]
    address_parts = [lines[index] for index in address_indices]
    address = ", ".join(dict.fromkeys(address_parts))[:500] or None

    used_indices = {firm_index, name_index} | set(address_indices)
    used_indices.discard(None)

    unmatched: List[str] = []
    for index, line in enumerate(lines):
        if index in used_indices:
            continue
        if _is_junk_line(line):
            continue
        if _line_already_understood(line, gst_number, phones, emails, websites):
            continue
        if line not in unmatched:
            unmatched.append(line)

    return {
        "name": name,
        "firm_name": firm,
        "contact": contact,
        "alternate_contact": alternate,
        "email": email,
        "emails": emails,
        "gst_number": gst_number,
        "address": address,
        "city": city,
        "state": state,
        "pin_code": pin_code,
        "website": website,
        "websites": websites,
        "unmatched_lines": unmatched,
        "warnings": warnings,
        "raw_text": (text or "").strip()[:6000],
    }


def _line_already_understood(
    line: str,
    gst_number: Optional[str],
    phones: List[str],
    emails: List[str],
    websites: List[str],
) -> bool:
    """Has this line's content already been extracted into a field?

    Without this, a line like 'GSTIN: 24AAKFN2459A1ZK' is offered to the human
    as unidentified text even though the GSTIN was read perfectly and put in
    the GST field.
    """
    lowered = (line or "").lower()
    squashed = re.sub(r"[^a-z0-9]", "", lowered)

    if gst_number and gst_number.lower() in squashed:
        return True

    line_digits = re.sub(r"\D", "", line or "")
    for phone in phones or []:
        digits = re.sub(r"\D", "", phone)
        if digits and len(digits) >= 10 and digits in line_digits:
            return True

    for email in emails or []:
        if email and email.lower() in lowered:
            return True

    for site in websites or []:
        if site and re.sub(r"[^a-z0-9]", "", site.lower()) in squashed:
            return True

    return False


# ── Front + back merge ────────────────────────────────────────────────────────

def merge_card_sides(front: Optional[Dict[str, Any]], back: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Merge the OCR parses of a card's two sides into one record.

    Visiting cards carry the firm and the person on one side, and the address,
    GSTIN and bank details on the other. Rules, in order of importance:

    1. A confident value is NEVER overwritten by a weaker one.
    2. GSTIN is only ever a checksum-valid value. Two different valid GSTINs is
       a genuine ambiguity, so we keep the front and ask the human — we do not
       fuse or repair tax IDs.
    3. Phone numbers are combined, not chosen between: many cards legitimately
       carry two.
    4. Where the sides genuinely disagree on an identity field (firm, person,
       city, state, PIN) we keep one and raise a warning instead of guessing.
    5. The GSTIN's state code outranks any state printed on the card.

    Every conflict is surfaced in ``warnings``; nothing is silently resolved.
    """
    if not front:
        return dict(back or {})
    if not back:
        return dict(front)

    warnings: List[str] = list(front.get("warnings") or [])

    def _txt(value: Any) -> str:
        return (value or "").strip() if isinstance(value, str) else ""

    merged: Dict[str, Any] = {}

    # --- GSTIN -------------------------------------------------------------
    front_gst = _txt(front.get("gst_number"))
    back_gst = _txt(back.get("gst_number"))
    if front_gst and back_gst and front_gst != back_gst:
        merged["gst_number"] = front_gst
        warnings.append(
            f"Front and back show different GSTINs ({front_gst} vs {back_gst}) — "
            "kept the front one. Please verify before saving."
        )
    else:
        merged["gst_number"] = front_gst or back_gst
    if not merged["gst_number"]:
        # Carry the back's checksum complaint forward, otherwise it is lost.
        warnings.extend(w for w in (back.get("warnings") or []) if "GSTIN-like" in w)

    # --- Phone numbers: union, front side first ----------------------------
    phones: List[str] = []
    for value in (
        front.get("contact"), back.get("contact"),
        front.get("alternate_contact"), back.get("alternate_contact"),
    ):
        if not value:
            continue
        digits = _digits(value)
        if any(digits in _digits(p) or _digits(p) in digits for p in phones):
            continue
        phones.append(value)
    merged["contact"] = phones[0] if phones else None
    merged["alternate_contact"] = phones[1] if len(phones) > 1 else None
    if len(phones) > 1:
        warnings.append("This card has more than one number: " + ", ".join(phones[:3]))

    # --- Firm name: the stronger trading name wins -------------------------
    front_firm, back_firm = _txt(front.get("firm_name")), _txt(back.get("firm_name"))
    if front_firm and back_firm and front_firm.lower() != back_firm.lower():
        front_score, back_score = _firm_score(front_firm, 0), _firm_score(back_firm, 0)
        merged["firm_name"] = front_firm if front_score >= back_score else back_firm
        # Only ask the human when BOTH sides genuinely look like a firm name. If
        # the back is just a misread website fragment, warning about a
        # "conflict" is noise, not information.
        if min(front_score, back_score) >= 2.0:
            warnings.append(
                f"Front read '{front_firm}', back read '{back_firm}' — "
                f"kept '{merged['firm_name']}'. Please verify."
            )
    else:
        merged["firm_name"] = front_firm or back_firm

    # --- Person ------------------------------------------------------------
    front_name, back_name = _txt(front.get("name")), _txt(back.get("name"))
    if front_name and back_name and front_name.lower() != back_name.lower():
        firm_for_score = merged.get("firm_name")
        front_score = _person_score(front_name, firm_for_score, 0)
        back_score = _person_score(back_name, firm_for_score, 0)
        merged["name"] = front_name if front_score >= back_score else back_name
        if min(front_score, back_score) > 0:
            warnings.append(
                f"Front read the person as '{front_name}', back read '{back_name}' — "
                f"kept '{merged['name']}'. Please verify."
            )
    else:
        merged["name"] = front_name or back_name

    # --- Address: combine complementary text, never duplicate it -----------
    front_addr, back_addr = _txt(front.get("address")), _txt(back.get("address"))
    if front_addr and back_addr:
        normalised_front = re.sub(r"[^a-z0-9]", "", front_addr.lower())
        normalised_back = re.sub(r"[^a-z0-9]", "", back_addr.lower())
        if normalised_back and normalised_back in normalised_front:
            merged["address"] = front_addr
        elif normalised_front and normalised_front in normalised_back:
            merged["address"] = back_addr
        elif SequenceMatcher(None, normalised_front, normalised_back).ratio() >= 0.85:
            # The same address read slightly differently (a stray space or
            # comma). Keep the fuller rendering instead of printing it twice.
            merged["address"] = front_addr if len(front_addr) >= len(back_addr) else back_addr
        else:
            merged["address"] = f"{front_addr}, {back_addr}"[:500]
    else:
        merged["address"] = front_addr or back_addr

    # --- City / state / PIN: front wins a conflict, and is never invented ---
    for field in ("city", "state", "pin_code"):
        front_value, back_value = _txt(front.get(field)), _txt(back.get(field))
        if front_value and back_value and front_value.lower() != back_value.lower():
            merged[field] = front_value
            warnings.append(
                f"Front and back disagree on {field.replace('_', ' ')} "
                f"('{front_value}' vs '{back_value}') — kept the front. Please verify."
            )
        else:
            merged[field] = front_value or back_value

    # The GSTIN's state code is authoritative.
    gst = merged.get("gst_number")
    if gst:
        authoritative_state = GSTIN_STATE_CODES.get(gst[:2])
        current_state = merged.get("state") or ""
        if authoritative_state and current_state.lower() != authoritative_state.lower():
            if current_state:
                warnings.append(
                    f"State '{current_state}' does not match the GSTIN's state "
                    f"'{authoritative_state}' — using the GSTIN."
                )
            merged["state"] = authoritative_state

    # --- Everything else: union, so no OCR text is lost --------------------
    merged["email"] = _txt(front.get("email")) or _txt(back.get("email"))
    merged["website"] = _txt(front.get("website")) or _txt(back.get("website"))
    merged["emails"] = list(dict.fromkeys((front.get("emails") or []) + (back.get("emails") or [])))
    merged["websites"] = list(dict.fromkeys((front.get("websites") or []) + (back.get("websites") or [])))
    merged["unmatched_lines"] = list(dict.fromkeys(
        (front.get("unmatched_lines") or []) + (back.get("unmatched_lines") or [])
    ))

    for warning in (back.get("warnings") or []):
        if warning not in warnings:
            warnings.append(warning)

    # A side that read nothing useful still contributes its "couldn't find X"
    # complaint, which turns into a false alarm once the other side supplies the
    # value. Drop warnings the merged record has already answered.
    resolved: List[str] = []
    for warning in warnings:
        lowered = warning.lower()
        if "no phone number found" in lowered and merged.get("contact"):
            continue
        if "could not tell the firm name" in lowered and merged.get("firm_name"):
            continue
        if "failed its checksum" in lowered and merged.get("gst_number"):
            continue
        if warning not in resolved:
            resolved.append(warning)
    merged["warnings"] = resolved

    merged["raw_text"] = front.get("raw_text") or ""
    merged["raw_text_back"] = back.get("raw_text") or ""
    return merged