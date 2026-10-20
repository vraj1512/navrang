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

try:  # numpy is present in the production image; degrade gracefully without it
    import numpy as np
except ImportError:  # pragma: no cover
    np = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

BASE36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"

GSTIN_PATTERN = re.compile(r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
# Loose finder: allows OCR noise around the real token.
GSTIN_SEARCH = re.compile(r"\b([0-9OQILSB]{2}[A-Z0-9]{13})\b")
EMAIL_PATTERN = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
WEBSITE_PATTERN = re.compile(r"\b(?:https?://|www\.)[^\s,;]+", re.IGNORECASE)
PIN_PATTERN = re.compile(r"(?<!\d)(\d{6})(?!\d)")
MOBILE_PATTERN = re.compile(r"(?<!\d)([6-9]\d{9})(?!\d)")
# Same, but written with an Indian country code: '+91 98198 27731', '91-9819827731'.
MOBILE_WITH_COUNTRY_CODE = re.compile(r"(?<!\d)\+?91[\s\-.]?([6-9]\d{9})(?!\d)")
# Landline: 2-5 digit STD code then 6-8 digit number, usually hyphenated.
LANDLINE_PATTERN = re.compile(r"(?<!\d)(\d{2,5})[-\s](\d{6,8})(?!\d)")


def _join_digit_groups(text: str) -> str:
    r"""Drop separators that sit BETWEEN digits so '98250 41733' reads as one number.

    Letters are left alone, so a GSTIN's digit groups ('24' ... '2459' ... '1')
    are never glued into a fake phone number.

    IMPORTANT: only spaces, tabs, hyphens and dots are joined — NOT newlines.
    ``\s`` also matches ``\n``, which glued the last number on one line to the
    first number on the next, destroying BOTH the phone and the PIN
    ('Mob 9900112233' + '360001' became '9900112233360001').
    """
    return re.sub(r"(?<=\d)[ \t\-.]{1,2}(?=\d)", "", text or "")

SUPPORTED_ENGINES = ("tesseract", "rapidocr", "vlm")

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

def _otsu_threshold(arr) -> int:
    """Otsu's method: the threshold that best separates light from dark."""
    hist = np.bincount(arr.ravel(), minlength=256).astype("float64")
    total = arr.size
    sum_total = float(np.dot(np.arange(256), hist))

    sum_background = 0.0
    weight_background = 0.0
    best_threshold, best_variance = 127, -1.0
    for threshold in range(256):
        weight_background += hist[threshold]
        if weight_background == 0:
            continue
        weight_foreground = total - weight_background
        if weight_foreground == 0:
            break
        sum_background += threshold * hist[threshold]
        mean_background = sum_background / weight_background
        mean_foreground = (sum_total - sum_background) / weight_foreground
        variance = weight_background * weight_foreground * (mean_background - mean_foreground) ** 2
        if variance > best_variance:
            best_variance, best_threshold = variance, threshold
    return best_threshold


def _widest_run(mask) -> tuple[int, int]:
    """First and last index of the longest contiguous True run."""
    best_start, best_end = 0, 0
    start = None
    for index, value in enumerate(mask):
        if value and start is None:
            start = index
        elif not value and start is not None:
            if index - start > best_end - best_start:
                best_start, best_end = start, index
            start = None
    if start is not None and len(mask) - start > best_end - best_start:
        best_start, best_end = start, len(mask)
    return best_start, best_end


def _detect_card_box(gray) -> Optional[tuple[int, int, int, int]]:
    """Find the bright card sitting on a darker background.

    Photographing a card on a wooden table or an exhibition stand puts the card
    in a busy, textured surround. Handing all of that to tesseract produces
    hundreds of lines of noise, so the card is located and cropped out first.
    """
    width, height = gray.size
    # Work small: this only needs to find a rectangle.
    scale = min(1.0, 400.0 / max(width, height or 1))
    probe = gray if scale >= 1.0 else gray.resize(
        (max(1, int(width * scale)), max(1, int(height * scale)))
    )
    arr = np.asarray(probe, dtype="uint8")
    if arr.ndim != 2:
        return None

    bright = arr > _otsu_threshold(arr)
    if not bright.any():
        return None

    row_fraction = bright.mean(axis=1)
    column_fraction = bright.mean(axis=0)
    row_cut = max(0.10, float(row_fraction.max()) * 0.5)
    column_cut = max(0.10, float(column_fraction.max()) * 0.5)

    top, bottom = _widest_run(row_fraction > row_cut)
    left, right = _widest_run(column_fraction > column_cut)
    if bottom <= top or right <= left:
        return None

    # Reject implausible boxes rather than risk cropping away real text.
    if (bottom - top) < 0.15 * arr.shape[0] or (right - left) < 0.15 * arr.shape[1]:
        return None

    inverse = 1.0 / scale
    box = (
        int(left * inverse), int(top * inverse),
        int(right * inverse), int(bottom * inverse),
    )
    # A crop that barely changes anything is not worth the risk.
    if (box[2] - box[0]) > 0.97 * width and (box[3] - box[1]) > 0.97 * height:
        return None
    return box


def _preprocess(image_bytes: bytes) -> bytes:
    """Crop to the card, flatten to grayscale, and binarize.

    Raw camera photos used to be handed to tesseract almost unmodified, which
    on a card lying on a wooden table produced pure noise ('SS RSA EESSESA').
    Cropping the card out of the surround and thresholding removes both
    problems, and gives OCR a clean black-on-white image to read.
    """
    try:
        from PIL import Image, ImageOps
    except ImportError:  # pragma: no cover - Pillow is a hard dependency in prod
        return image_bytes

    try:
        with Image.open(io.BytesIO(image_bytes)) as source:
            image = source.convert("L")

            box = _detect_card_box(image)
            if box:
                # Small margin so edge characters are not shaved off.
                pad = 6
                image = image.crop((
                    max(0, box[0] - pad), max(0, box[1] - pad),
                    min(image.width, box[2] + pad), min(image.height, box[3] + pad),
                ))

            longest = max(image.size)
            if longest and longest < 1600:
                scale = min(3.0, 1600 / longest)
                image = image.resize(
                    (int(image.width * scale), int(image.height * scale)),
                    Image.LANCZOS,
                )

            image = ImageOps.autocontrast(image)

            # Binarize so the card is white and the ink is black. Skip it when
            # the result would be almost entirely one tone (a failed split).
            try:
                arr = np.asarray(image, dtype="uint8")
                threshold = _otsu_threshold(arr)
                binary = arr > threshold
                ink_ratio = float(binary.mean())
                if 0.005 < ink_ratio < 0.95:
                    image = Image.fromarray(((binary * 255).astype("uint8")))
                    image = ImageOps.invert(image)
            except Exception as exc:  # noqa: BLE001
                logger.debug("Card binarization skipped: %s", exc)

            buffer = io.BytesIO()
            image.save(buffer, format="PNG")
            return buffer.getvalue()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Card image preprocess failed, using raw bytes: %s", exc)
        return image_bytes


def _looks_like_word(token: str) -> bool:
    """Is this a plausible word, or OCR gibberish like 'SSS' / 'RRS'?"""
    low = (token or "").lower()
    if len(low) < 3:
        return False
    if not any(vowel in low for vowel in "aeiou"):
        return False
    if len(set(low)) <= 2:
        return False
    if re.search(r"(.)\1\1", low):
        return False
    return True


def _good_token_count(text: str) -> int:
    """How much real content did this read produce?

    Counts believable words and plausible long numbers. Deliberately an absolute
    count, not a ratio — see _orientation_score.
    """
    count = 0
    for token in re.findall(r"[A-Za-z]{2,}|\d{4,}", text or ""):
        if token.isdigit():
            if len(token) >= 6:
                count += 1
        elif _looks_like_word(token):
            count += 1
    return count


def _has_usable_substance(text: str) -> bool:
    """Did this read produce at least one thing that is unambiguously real?

    The quality ratio alone can be cleared by a short dump of gibberish. A real
    read of a script-font logo card produced

        . ¥ iS / = oye _ : / 7 Wey / NERO ROR CR SY TOON MRSS

    where 'oye', 'Wey', 'TOON' and 'REECE' are all word-shaped by accident, so
    it scored 0.40 and sailed past the 0.35 gate. That read then pre-filled the
    supplier record with firm_name '. ¥ iS'.

    So require one anchor that junk cannot fake: a run of four or more digits
    (a phone, PIN or order number) or a single believable word of six or more
    letters. Every real business card has one of those.
    """
    text = text or ""
    if re.search(r"\d{4,}", text):
        return True
    return any(_looks_like_word(token)
               for token in re.findall(r"[A-Za-z]{6,}", text))


def text_read_quality(text: str) -> float:
    """Proportion of the output that looks like real text rather than noise.

    This is the "could we read this card at all?" measure, so a ratio is the
    right shape: a long dump of junk must score low however long it is.
    """
    tokens = re.findall(r"[A-Za-z]{2,}|\d{4,}", text or "")
    if not tokens:
        return 0.0
    return _good_token_count(text) / len(tokens)


def _orientation_score(text: str) -> tuple:
    """Rank a candidate reading by how much real CARD STRUCTURE it contains.

    Orientation must not be chosen on token shape. Upside-down text produces
    letter runs like 'pete', 'betel', 'ION', 'OUI' that pass any "looks like a
    word" test while meaning nothing, so counting good-looking tokens picks the
    wrong way up (measured: a correct read scored 16, its upside-down twin 17).

    What actually distinguishes a right-way-up card is its structure: a phone
    number, a PIN, an address word, an email, a GSTIN. Those are cheap to detect
    because the parser already does it, and they separate the two readings
    decisively (9 points versus 0 on a real blurred card).
    """
    text = text or ""
    lowered = text.lower()

    evidence = 0
    if _extract_phones(text):
        evidence += 3
    if _extract_pin(text):
        evidence += 2
    if "@" in text or EMAIL_PATTERN.search(text):
        evidence += 2
    if any(word in lowered for word in ADDRESS_WORDS):
        evidence += 2
    if find_gstin(text)[0]:
        evidence += 3

    # A small volume bonus, only to break ties between equally structured reads.
    volume = min(3, _good_token_count(text) // 6)
    return (evidence, volume, text_read_quality(text))


def _tesseract_text(prepared: bytes, timeout: int, psm: str = "6") -> str:
    """Run tesseract over already-prepared image bytes."""
    try:
        result = subprocess.run(
            ["tesseract", "stdin", "stdout", "--psm", psm, "-l", "eng"],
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


def _rotate_prepared(prepared: bytes, angle: int) -> Optional[bytes]:
    """Rotate prepared PNG bytes. Returns None if it cannot be done."""
    if not angle:
        return prepared
    try:
        from PIL import Image
        with Image.open(io.BytesIO(prepared)) as image:
            rotated = image.rotate(-angle, expand=True)
            buffer = io.BytesIO()
            rotated.save(buffer, format="PNG")
            return buffer.getvalue()
    except Exception as exc:  # noqa: BLE001
        logger.debug("Card rotation %s failed: %s", angle, exc)
        return None


def _detect_orientation(prepared: bytes, timeout: int) -> tuple[Optional[int], float]:
    """Ask tesseract which way up the card is.

    Tesseract ships an orientation-and-script detector for exactly this. It is
    far more reliable than guessing from the shape of the words: an upside-down
    card produces letter runs like 'pete', 'betel', 'Goyus' that look word-like
    but are nonsense, so heuristics on token shape get this wrong.

    Returns (degrees_to_rotate, confidence), or (None, 0.0) when unknown.
    """
    try:
        result = subprocess.run(
            ["tesseract", "stdin", "stdout", "--psm", "0", "-l", "osd"],
            input=prepared,
            capture_output=True,
            timeout=min(timeout, 12),
        )
    except Exception as exc:  # noqa: BLE001 - osd data or binary may be absent
        logger.debug("Orientation detection unavailable: %s", exc)
        return None, 0.0

    output = (result.stdout or b"").decode("utf-8", "ignore")
    errors = (result.stderr or b"").decode("utf-8", "ignore")
    combined = f"{output}\n{errors}"

    rotate = re.search(r"Rotate:\s*(\d+)", combined)
    if not rotate:
        # Typically "Too few characters" on a very sparse or unreadable image.
        return None, 0.0

    confidence = re.search(r"Orientation confidence:\s*([0-9.]+)", combined)
    return int(rotate.group(1)) % 360, (float(confidence.group(1)) if confidence else 0.0)


# OSD below this is not trusted; the quarter-turn search takes over.
MIN_OSD_CONFIDENCE = 1.0


def _ocr_candidates(prepared: bytes, timeout: int) -> tuple[str, float, int]:
    """Read the card the right way up.

    People photograph cards whichever way the phone is pointing, so the text is
    routinely sideways or upside down, and tesseract will not correct for it.

    The primary path asks tesseract's orientation detector which way up the card
    is and reads it once. If that detector is unsure — or the reading it leads
    to still looks poor — every quarter turn is tried and the most believable
    result wins. The search existed first and is kept as the safety net; it
    alone used to pick an upside-down read over a correct one, because a correct
    reading also picks up a garbled extra line while the wrong one drags in
    fewer, tidier-looking tokens.
    """
    detected, confidence = _detect_orientation(prepared, timeout)
    if detected is not None and confidence >= MIN_OSD_CONFIDENCE:
        rotated = _rotate_prepared(prepared, detected)
        if rotated is not None:
            try:
                text = _tesseract_text(rotated, timeout)
            except RuntimeError:
                text = None
            if text is not None:
                quality = text_read_quality(text)
                if quality >= MIN_USABLE_TEXT_QUALITY:
                    return text, quality, detected

    best_text, best_quality, best_angle = "", -1.0, 0
    best_score = (-1, -1.0)

    for angle in (0, 90, 180, 270):
        rotated = _rotate_prepared(prepared, angle)
        if rotated is None:
            continue
        try:
            text = _tesseract_text(rotated, timeout)
        except RuntimeError:
            if angle == 0:
                raise
            continue
        quality = text_read_quality(text)
        score = _orientation_score(text)
        if score > best_score:
            best_text, best_quality, best_angle = text, quality, angle
            best_score = score

    return best_text, max(best_quality, 0.0), best_angle


def _ocr_tesseract(image_bytes: bytes, timeout: int) -> str:
    prepared = _preprocess(image_bytes)
    text, _quality, _angle = _ocr_candidates(prepared, timeout)
    return text


def _tesseract_with_quality(image_bytes: bytes, timeout: int) -> tuple[str, float]:
    """Read a card and report how trustworthy the read looks."""
    prepared = _preprocess(image_bytes)
    text, quality, _angle = _ocr_candidates(prepared, timeout)
    return text, quality


CARD_VLM_PROMPT = """You read Indian jewellery-trade business cards (visiting cards), photographed \
however the phone was held: any rotation, busy background, stylised or script fonts.

Return ONLY a JSON object with exactly these keys:
{
  "readable": true|false,
  "firm_name": string|null,        // the trading name, e.g. "SHREE NAKODA JEWELLERS"
  "name": string|null,              // the person on the card
  "contact": string|null,           // primary mobile, digits only
  "alternate_contact": string|null,
  "gst_number": string|null,        // 15 characters, exactly as printed
  "address": string|null,
  "city": string|null,
  "state": string|null,
  "pin_code": string|null,          // 6 digits
  "email": string|null,
  "website": string|null,
  "other_text": [string],           // other printed text worth keeping: bank details, tagline, booth
  "transcript": string              // verbatim text readable on the card
}

Rules:
- Transcribe what is printed. Do not invent, complete or tidy anything.
- NEVER correct or guess a GST number. Copy it exactly character for character.
- firm_name is the trading name, not a slogan or a tagline.
- If the arithmetic of a phone number is unreadable, use null rather than guessing.
- readable=false only when the image genuinely cannot be read at all.
"""

# Cheapest capable vision model by default. Callers override with CARD_OCR_MODEL.
DEFAULT_CARD_OCR_MODEL = "gpt-4o-mini"


def _vlm_model() -> str:
    import os
    return (os.getenv("CARD_OCR_MODEL") or DEFAULT_CARD_OCR_MODEL).strip()


def _vlm_client(timeout: int):
    """Build the OpenAI-compatible client the rest of the app uses.

    Must go through ai_config.openai_client_kwargs(): this deployment routes
    OpenAI calls through a configured OPENAI_BASE_URL, and a bare
    OpenAI(api_key=...) would ignore that and send the key to the wrong host.
    Falls back to a plain client when the app config is unavailable.
    """
    import os

    try:
        from openai import OpenAI
    except ImportError as exc:  # pragma: no cover - openai is optional
        raise RuntimeError("The OpenAI package is not installed, so OCR_ENGINE=vlm cannot run") from exc

    kwargs = {}
    try:
        from app.config.ai_config import AIConfig
        kwargs = dict(AIConfig.openai_client_kwargs())
    except Exception as exc:  # noqa: BLE001 - fall back to the environment
        logger.debug("ai_config unavailable for the vlm engine: %s", exc)

    if not kwargs.get("api_key"):
        kwargs["api_key"] = os.getenv("OPENAI_API_KEY")
    if not kwargs.get("api_key"):
        raise RuntimeError("No API key is configured, so OCR_ENGINE=vlm cannot run")

    # Card OCR may run on a different provider than the rest of the app: the
    # cheapest accurate vision model is not always on the same relay the other
    # AI features use. CARD_OCR_BASE_URL / CARD_OCR_API_KEY override just this
    # engine, so switching OCR cannot disturb the order-form scanner, the
    # jewellery detector or AI search.
    ocr_base = (os.getenv("CARD_OCR_BASE_URL") or "").strip()
    ocr_key = (os.getenv("CARD_OCR_API_KEY") or "").strip()
    if ocr_base:
        kwargs["base_url"] = ocr_base
    if ocr_key:
        kwargs["api_key"] = ocr_key

    kwargs["timeout"] = timeout
    return OpenAI(**kwargs)


def _vlm_read_card(image_bytes: bytes, timeout: int) -> Dict[str, Any]:
    """Ask a vision model to read one side of a card and return its JSON."""
    import base64
    import json

    client = _vlm_client(timeout)
    encoded = base64.b64encode(image_bytes).decode("ascii")

    response = client.chat.completions.create(
        model=_vlm_model(),
        response_format={"type": "json_object"},
        temperature=0,
        messages=[
            {"role": "system", "content": CARD_VLM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Read this business card."},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/jpeg;base64,{encoded}", "detail": "high"},
                    },
                ],
            },
        ],
    )

    content = (response.choices[0].message.content or "").strip()
    try:
        return json.loads(content)
    except ValueError as exc:
        raise RuntimeError("The vision model did not return usable JSON") from exc


def parse_business_card_vlm(image_bytes: bytes, timeout: int = 60) -> Dict[str, Any]:
    """Read a card with a vision model, then validate it like any other read.

    The model is treated as a witness, not an authority. Anything it returns is
    passed through the same guards the text parser uses — in particular a GST
    number is only accepted if its own check digit agrees, because a plausible
    looking but wrong tax id is worse than a blank one.

    Returns the same shape as parse_business_card so the merge, the review
    screen and the quality gate need no special case.
    """
    raw = _vlm_read_card(image_bytes, timeout)
    warnings: List[str] = []

    def _text(key: str) -> Optional[str]:
        value = raw.get(key)
        if not isinstance(value, str):
            return None
        value = value.strip()
        return value or None

    readable = raw.get("readable")
    if readable is False:
        warnings.append(UNREADABLE_MESSAGE)

    firm = _text("firm_name")
    name = _text("name")

    contact = _text("contact")
    if contact:
        digits = re.sub(r"\D", "", contact)
        # Tolerate a written +91 prefix, otherwise keep the digits the model read.
        if len(digits) == 12 and digits.startswith("91"):
            digits = digits[2:]
        contact = digits or None
        if contact and len(contact) != 10:
            warnings.append(f"The phone number '{contact}' is not a 10-digit mobile — please check it")

    alternate = _text("alternate_contact")
    if alternate:
        # A card often prints two landlines: "Tel: 23451493, 61834028". Stripping
        # every non-digit first fused them into '2345149361834028', a 16-digit
        # number that looks like a real but wrong phone and was saved with no
        # warning at all. Split on the separators BEFORE normalising digits.
        pieces = [re.sub(r"\D", "", part)
                  for part in re.split(r"[,;/|]|\band\b|\bor\b", alternate)]
        pieces = [piece for piece in pieces if piece]
        if len(pieces) > 1:
            warnings.append(
                "The card prints more than one phone number "
                f"({', '.join(pieces)}) — only the first was filled in, "
                "please add the others yourself"
            )
        alternate = pieces[0] if pieces else None
        if alternate and not 6 <= len(alternate) <= 13:
            warnings.append(
                f"The alternate phone '{alternate}' did not look like a phone "
                "number — please check it"
            )
            alternate = None

    gst_number = _text("gst_number")
    if gst_number:
        candidate = gst_number.upper().replace(" ", "")
        if is_valid_gstin(candidate):
            gst_number = candidate
        else:
            # Same rule as the text parser: never save an unverified tax id.
            warnings.append(
                f"GSTIN-like text '{candidate}' failed its checksum — please verify or clear it"
            )
            gst_number = None

    pin_code = _text("pin_code")
    if pin_code:
        digits = re.sub(r"\D", "", pin_code)
        pin_code = digits if len(digits) == 6 else None
        if pin_code is None:
            warnings.append("The PIN code did not look like 6 digits — please check it")

    other = raw.get("other_text") or []
    unmatched = [str(item).strip() for item in other if str(item).strip()] if isinstance(other, list) else []
    transcript = _text("transcript") or ""

    # Readability: the model said so AND it actually produced something usable.
    produced_something = bool(firm or name or contact or gst_number)
    quality = 0.9 if (readable is not False and produced_something) else 0.0
    if quality == 0.0 and not warnings:
        warnings.append(UNREADABLE_MESSAGE)

    email = _text("email")
    if email:
        # A vision model drops and swaps letters inside long runs far more
        # readily than it does in ordinary words. On one real card
        # satyamgoldmumbai@gmail.com came back as 'satyamkolumbai',
        # 'satyamgoldumbai' and correctly across three reads of the SAME photo.
        # Nothing can validate a local part, so it is flagged rather than
        # trusted: a wrong address fails silently forever, unlike a blank one.
        warnings.append(
            f"Please check the email '{email}' character by character — "
            "a vision model can drop a letter"
        )

    return {
        "name": name,
        "firm_name": firm,
        "contact": contact,
        "alternate_contact": alternate,
        "email": email,
        "emails": [email] if email else [],
        "gst_number": gst_number,
        "address": _text("address"),
        "city": _text("city"),
        "state": _text("state"),
        "pin_code": pin_code,
        "website": _text("website"),
        "websites": [_text("website")] if _text("website") else [],
        "unmatched_lines": unmatched[:MAX_UNMATCHED_LINES],
        "warnings": warnings,
        "quality": quality,
        "raw_text": transcript[:6000],
    }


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
    """Run OCR and return {engine, text, warnings, quality, fields}.

    ``quality`` is a rough 0..1 measure of how much of the output looks like
    real text rather than noise. Callers use it to refuse to fill a supplier
    record from an unreadable photo.

    ``fields`` is populated only by an engine that returns structured values
    directly (the vlm engine). When it is present the caller should use it
    instead of parsing ``text``.
    """
    if not image_bytes:
        raise ValueError("No image supplied")

    import os

    chosen = (engine or os.getenv("OCR_ENGINE") or "tesseract").strip().lower()
    if chosen not in SUPPORTED_ENGINES:
        chosen = "tesseract"

    warnings: List[str] = []
    quality: Optional[float] = None
    fields: Optional[Dict[str, Any]] = None
    try:
        if chosen == "vlm":
            # A vision model returns structured fields directly rather than text
            # for the parser to untangle.
            #
            # Vision providers are far slower than local Tesseract: a single card
            # took 33s here, and the same provider answered a plain completion in
            # 43s. ocr_image's default timeout is 30s because that is generous
            # for Tesseract, so leaving it in place made every VLM read time out
            # and silently fall back to Tesseract — the feature appeared to be
            # "on" while never actually running. The floor is configurable
            # because provider latency varies a lot.
            vlm_floor = int(os.getenv("CARD_OCR_VLM_TIMEOUT") or 90)
            fields = parse_business_card_vlm(image_bytes, max(timeout, vlm_floor))
            text = fields.get("raw_text") or ""
            quality = float(fields.get("quality") or 0.0)
        elif chosen == "rapidocr":
            text = _ocr_rapidocr(image_bytes, timeout)
        else:
            text, quality = _tesseract_with_quality(image_bytes, timeout)
    except Exception as exc:  # noqa: BLE001
        # An OPT-IN engine that cannot run must never break card capture: a dead
        # provider, an expired key or a missing package all land here. This must
        # catch broadly, because the OpenAI SDK raises APIError subclasses (e.g.
        # InternalServerError for a provider with no working channel) and NOT
        # RuntimeError. Built-in engines are still allowed to raise, so a real
        # tesseract fault is not silently masked.
        if chosen in ("rapidocr", "vlm"):
            logger.warning("Card OCR engine %s unavailable, using tesseract: %s", chosen, exc)
            warnings.append(f"{chosen} engine unavailable — used Tesseract instead")
            chosen = "tesseract"
            fields = None
            text, quality = _tesseract_with_quality(image_bytes, timeout)
        else:
            raise

    if quality is None:
        quality = text_read_quality(text)

    return {
        "engine": chosen,
        "text": text,
        "warnings": warnings,
        "quality": quality,
        # Present only when an engine returned fields directly (vlm).
        "fields": fields,
    }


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
    # OCR often mangles an email address just enough that the email pattern no
    # longer matches ('satyamgoldmumbai@gmailcom'). A stray '@' is still a
    # decisive signal that this line is not a firm name or an address.
    if "@" in (line or ""):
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

    # '+91 98198 27731' has to be recognised too, otherwise a card that writes
    # the country code loses its only mobile number.
    for match in MOBILE_WITH_COUNTRY_CODE.finditer(joined):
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
    if "@" in line:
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


MAX_UNMATCHED_LINES = 12

# Measured on real cards: an unreadable photo scores about 0.20, while every
# genuinely readable card scores 0.75 or more. The gap is wide, so this
# threshold cannot reject a real card.
MIN_USABLE_TEXT_QUALITY = 0.35

UNREADABLE_MESSAGE = (
    "Could not read this card — the photo was too dark, blurred or at an "
    "awkward angle. Please retake it flat, straight and well lit."
)


def parse_business_card(text: str) -> Dict[str, Any]:
    """Turn raw OCR text into editable supplier fields plus warnings.

    Also returns ``unmatched_lines`` — text the OCR read but that did not belong
    to any field — so the review screen can ask the human what to do with it
    instead of throwing it away.

    If the text is too noisy to be a card, no field is filled in at all: a form
    pre-filled with 'SS RSA EESSESA' is worse than an empty one, because it
    hides the fact that nothing was actually read.
    """
    warnings: List[str] = []
    quality = text_read_quality(text)

    def _all_empty() -> Dict[str, Any]:
        return {
            "name": None, "firm_name": None, "contact": None,
            "alternate_contact": None, "email": None, "emails": [],
            "gst_number": None, "address": None, "city": None,
            "state": None, "pin_code": None, "website": None,
            "websites": [], "unmatched_lines": [], "warnings": warnings,
            "quality": quality, "raw_text": (text or "").strip()[:6000],
        }

    if quality < MIN_USABLE_TEXT_QUALITY or not _has_usable_substance(text):
        # Covers both the noisy read and the photo that produced no text at all.
        # "No phone number found" would imply the card WAS read and simply had
        # no phone on it, which is misleading when nothing could be read.
        warnings.append(UNREADABLE_MESSAGE)
        return _all_empty()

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

    firm_consumed = {firm_index} if firm_index is not None else set()
    if firm and firm_index is not None and len(lines[firm_index].split()) == 1:
        # Cards often set the first word of the name in one text run and the
        # second in another, so OCR returns 'Satvam' and 'Gold' as two lines.
        # A single-word result followed by a short, purely generic line is that
        # split name — join it. The guards matter: joining
        # 'SHREE NAKODA JEWELLERS' to its tagline would be wrong.
        following_index = firm_index + 1
        if following_index < len(lines):
            following = lines[following_index]
            following_words = [w for w in re.split(r"[^a-z&]+", following.lower()) if w]
            if (
                following_words
                and all(word in GENERIC_FIRM_WORDS for word in following_words)
                and len(following) <= 20
                and len(following.split()) <= 2
            ):
                firm = f"{firm} {following}"
                firm_consumed.add(following_index)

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

    used_indices = set(firm_consumed) | set(address_indices)
    if name_index is not None:
        used_indices.add(name_index)
    used_indices.discard(None)

    unmatched: List[str] = []
    for index, line in enumerate(lines):
        if index in used_indices:
            continue
        if _is_junk_line(line):
            continue
        if _line_already_understood(line, gst_number, phones, emails, websites):
            continue
        if not _is_meaningful_text(line):
            continue
        if line not in unmatched:
            unmatched.append(line)

    truncated = len(unmatched) > MAX_UNMATCHED_LINES
    unmatched = unmatched[:MAX_UNMATCHED_LINES]
    if truncated:
        warnings.append(
            "This card produced a lot of unreadable text — please check the photo "
            "is sharp and well lit"
        )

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
        "quality": quality,
        "raw_text": (text or "").strip()[:6000],
    }


def _is_meaningful_text(line: str) -> bool:
    """Does this line look like real card text, not OCR noise?

    A badly lit photo makes tesseract emit hundreds of lines like
    'SS RSA EESSESA SG SSS SSS SSS'. Offering those to the human as "text we
    could not identify" is worse than useless.
    """
    tokens = re.findall(r"[A-Za-z]{2,}", line or "")
    if not tokens:
        # No letters at all: could legitimately be an account or order number.
        return True
    good = sum(1 for token in tokens if _looks_like_word(token))
    return good >= max(1, int(len(tokens) * 0.5))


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

    # Never emit an empty string where the absence of a value is meant: '' and
    # None behave differently in Mongo queries and in the strict validators.
    for field in (
        "name", "firm_name", "contact", "alternate_contact", "gst_number",
        "address", "city", "state", "pin_code", "email", "website",
    ):
        if not (merged.get(field) or "").strip():
            merged[field] = None

    merged["raw_text"] = front.get("raw_text") or ""
    merged["raw_text_back"] = back.get("raw_text") or ""
    return merged