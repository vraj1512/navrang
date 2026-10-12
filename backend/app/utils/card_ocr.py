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
    """
    return re.sub(r"(?<=\d)[\s\-.]{1,2}(?=\d)", "", text or "")

SUPPORTED_ENGINES = ("tesseract", "rapidocr")

_WEBSITE_NOISE = ("gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "rediffmail.com")

FIRM_KEYWORDS = (
    "jeweller", "jeweler", "jewell", "jewel", "gems", "jewels",
    "gold", "diamond", "ornament", "creation", "exports", "enterprise",
    "traders", "trading", "bullion", "impex", "& sons", "and sons",
)

NAME_PREFIXES = ("mr.", "mrs.", "ms.", "shri", "smt.", "prop", "proprietor", "partner", "shah")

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


# ── GSTIN validation ─────────────────────────────────────────────────────────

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


def find_gstin(text: str) -> tuple[Optional[str], List[str]]:
    """Locate a GSTIN in raw OCR text. Returns (gstin, warnings).

    Only a checksum-valid GSTIN is ever returned. Anything that looks like a
    GSTIN but fails the checksum is reported as a warning for the human to fix
    on the review screen — we never guess.
    """
    warnings: List[str] = []
    compact = re.sub(r"[^A-Za-z0-9]", "", (text or "").upper())

    candidates: List[str] = []
    for match in re.finditer(r"[0-9OQILSB]{2}[A-Z0-9]{13}", compact):
        candidates.append(match.group(0))

    for candidate in candidates:
        if is_valid_gstin(candidate):
            return candidate, warnings

    if candidates:
        warnings.append(
            f"GSTIN-like text '{candidates[0]}' failed its checksum — please verify or clear it"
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
    lowered = line.lower()
    if EMAIL_PATTERN.search(line) or WEBSITE_PATTERN.search(line):
        return True
    if MOBILE_PATTERN.search(re.sub(r"[^0-9]", "", line)) and len(re.sub(r"\D", "", line)) >= 10:
        return True
    return False


def _extract_phones(text: str) -> List[str]:
    joined = _join_digit_groups(text)
    found: List[str] = []

    for match in MOBILE_PATTERN.finditer(joined):
        value = match.group(1)
        if value not in found:
            found.append(value)

    # Landlines: keep the STD split for readability.
    for match in LANDLINE_PATTERN.finditer(text):
        area, number = match.group(1), match.group(2)
        if len(area) + len(number) >= 10:
            combined = f"{area}-{number}"
            if combined not in found:
                found.append(combined)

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


def _guess_city_state(lines: List[str], text: str) -> tuple[Optional[str], Optional[str]]:
    lowered = text.lower()
    match = next((c for c in KNOWN_CITIES if re.search(rf"\b{re.escape(c)}\b", lowered)), None)
    city = match.title() if match else None
    state = next((s.title() for s in KNOWN_STATES if re.search(rf"\b{re.escape(s)}\b", lowered)), None)

    if not city:
        for line in lines:
            if PIN_PATTERN.search(line):
                chunk = re.split(r"[,|-]", line)[0].strip()
                chunk = re.sub(r"[^A-Za-z\s]", "", chunk).strip()
                if 2 < len(chunk) <= 40:
                    city = chunk.title()
                    break
    return city, state


def parse_business_card(text: str) -> Dict[str, Any]:
    """Turn raw OCR text into editable supplier fields plus warnings."""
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
    city, state = _guess_city_state(lines, text or "")

    # Firm: keyword match first, else the longest early line that isn't junk.
    firm = None
    for line in lines[:5]:
        if _looks_like_firm(line) and not _is_junk_line(line):
            firm = line
            break

    # Person: a line with a name prefix, else first non-junk line that has no digits.
    name = None
    for line in lines[:6]:
        lowered = line.lower()
        if any(lowered.startswith(prefix) for prefix in NAME_PREFIXES):
            cleaned = re.sub(r"^(mr\.|mrs\.|ms\.|shri|smt\.|prop(?:rietor)?|partner)\s*[:\-]?\s*", "", line, flags=re.IGNORECASE)
            if cleaned:
                name = cleaned.title()
                break
    if not name:
        for line in lines[:6]:
            if _is_junk_line(line) or any(ch.isdigit() for ch in line):
                continue
            if line == firm:
                continue
            if 2 < len(line) <= 40:
                name = line.title()
                break

    if not firm:
        for line in lines[:3]:
            if not _is_junk_line(line):
                firm = line
                break
    if not firm:
        warnings.append("Could not tell the firm name — please type it")

    # Everything that looks like an address-ish line.
    address_parts = [
        line for line in lines
        if not _is_junk_line(line)
        and line not in {firm, name}
        and (PIN_PATTERN.search(line) or re.search(r"road|street|market|shop|bazar|bazaar|complex|tower|nagar|society|floor|opp|near", line, re.IGNORECASE))
    ]
    address = ", ".join(dict.fromkeys(address_parts))[:500] or None

    return {
        "name": name,
        "firm_name": firm,
        "contact": contact,
        "alternate_contact": alternate,
        "email": email,
        "gst_number": gst_number,
        "address": address,
        "city": city,
        "state": state,
        "pin_code": pin_code,
        "website": website,
        "warnings": warnings,
        "raw_text": (text or "").strip()[:4000],
    }