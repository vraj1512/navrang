#!/usr/bin/env python3
"""Diagnostic sweep: how well does card OCR survive real photo conditions?

WHAT IT DOES
Renders the same business card under a matrix of conditions a phone actually
produces — all four rotations, plain / noisy / grey backgrounds, two fonts,
dimming, blur and glare — runs the real OCR pipeline over each, and prints which
of five key fields (firm, person, phone, city, PIN) came back correct.

WHY IT EXISTS
Unit tests check that the pipeline runs and that parsing rules hold. They do not
tell you whether a card photographed sideways on a wooden table is readable.
This does. Writing it found a real bug that the HTTP contract tests missed: the
orientation search was stopping early on upside-down reads (they score ~0.58 on
quality) and never trying the orientation that reads the card perfectly, so
180- and 270-degree cards returned zero correct fields.

USAGE (on the VPS, inside the backend container)
  docker exec -e PYTHONPATH=/app -w /app nj-backend python scripts/sweep_card_ocr.py

Exit code is non-zero if fewer than --min-pass conditions read all five fields
correctly, so it can be used as a regression gate.

READING THE OUTPUT
Some failures are expected and are NOT logic faults: OCR occasionally misreads a
single digit, and a heavily blurred photo is genuinely unreadable. A failure
where the fields are complete nonsense means the wrong way up was chosen, which
IS a fault. The count is a trend to watch, not a score to reach 13/13.
"""

import argparse
import io
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from app.utils.card_ocr import ocr_image, parse_business_card

# The card used for every condition, held constant so only the condition varies.
CARD_LINES = [
    "Satvam Gold",
    "Subhash Mehta",
    "+91 98198 27731",
    "Shop No. 4, 45/47, 2nd Floor, Mirza Street",
    "Mumbai - 400 003. Tel: 23451493",
    "Email: satyamgoldmumbai@gmail.com",
]

# What a perfect read should produce. Compared field by field.
EXPECTED = {
    "firm_name": "Satvam Gold",
    "name": "Subhash Mehta",
    "contact": "9819827731",
    "city": "Mumbai",
    "pin_code": "400003",
}

FONT_CANDIDATES = {
    "sans": (
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ),
    "bold": (
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ),
    "serif": (
        "/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    ),
}

CARD_SIZE = (760, 300)
FRAME_SIZE = (900, 900)


def _load_font(kind: str, size: int):
    for path in FONT_CANDIDATES.get(kind, ()):
        try:
            return ImageFont.truetype(path, size)
        except Exception:  # noqa: BLE001 - try the next candidate
            continue
    try:
        return ImageFont.load_default(size)
    except TypeError:  # older Pillow cannot size the bundled default font
        return ImageFont.load_default()


def build_card_image(font_kind="sans", rotate=0, background="white", degrade="none"):
    """Render the card under one condition and return JPEG bytes."""
    font = _load_font(font_kind, 30)
    card = Image.new("RGB", CARD_SIZE, (245, 238, 190))
    draw = ImageDraw.Draw(card)
    y = 22
    for line in CARD_LINES:
        draw.text((24, y), line, fill=(20, 20, 20), font=font)
        y += 46

    if rotate:
        card = card.rotate(rotate, expand=True)

    if background == "white":
        canvas = Image.new("RGB", FRAME_SIZE, (250, 250, 250))
    elif background == "dark-noise":
        # A card lying on a wooden table or an exhibition stand.
        canvas = Image.effect_noise(FRAME_SIZE, 60).convert("RGB")
        canvas = canvas.point(lambda value: int(value * 0.45))
    else:
        canvas = Image.new("RGB", FRAME_SIZE, (120, 120, 120))

    # Always fully inside the frame: a card hanging over the edge genuinely has
    # the start of every line missing from the photo, which is a different
    # problem from being read badly.
    canvas.paste(card, ((FRAME_SIZE[0] - card.width) // 2, (FRAME_SIZE[1] - card.height) // 2))

    if degrade.startswith("dark:"):
        canvas = canvas.point(lambda value: int(value * float(degrade.split(":")[1])))
    elif degrade.startswith("blur:"):
        canvas = canvas.filter(ImageFilter.GaussianBlur(float(degrade.split(":")[1])))
    elif degrade == "glare":
        shine = Image.new("RGB", FRAME_SIZE, (0, 0, 0))
        ImageDraw.Draw(shine).ellipse(
            [FRAME_SIZE[0] // 2 - 160, FRAME_SIZE[1] // 2 - 120,
             FRAME_SIZE[0] // 2 + 160, FRAME_SIZE[1] // 2 + 120],
            fill=(90, 90, 90),
        )
        canvas = Image.blend(canvas, Image.new("RGB", FRAME_SIZE, (255, 255, 255)), 0.25)

    buffer = io.BytesIO()
    canvas.save(buffer, format="JPEG", quality=80)
    return buffer.getvalue()


def conditions():
    """The matrix, as (label, build kwargs)."""
    cases = []
    for rotate in (0, 90, 180, 270):
        cases.append((f"clean rot{rotate}", dict(font_kind="sans", rotate=rotate)))
    for background in ("dark-noise", "grey"):
        cases.append((f"rot90 {background}", dict(rotate=90, background=background)))
    for font_kind in ("bold", "serif"):
        cases.append((f"{font_kind} rot90 noise", dict(font_kind=font_kind, rotate=90, background="dark-noise")))
    cases.append(("dim 0.55", dict(rotate=90, background="dark-noise", degrade="dark:0.55")))
    cases.append(("dim 0.40", dict(rotate=90, background="dark-noise", degrade="dark:0.40")))
    cases.append(("blur 1.5", dict(rotate=90, background="dark-noise", degrade="blur:1.5")))
    cases.append(("blur 3.0", dict(rotate=90, background="dark-noise", degrade="blur:3.0")))
    cases.append(("glare", dict(rotate=90, background="dark-noise", degrade="glare")))
    return cases


def run_sweep():
    rows = []
    for label, kwargs in conditions():
        image = build_card_image(**kwargs)
        try:
            result = ocr_image(image)
            parsed = parse_business_card(result["text"])
            quality = round(result["quality"], 2)
        except Exception as exc:  # noqa: BLE001 - report, keep sweeping
            rows.append((label, -1.0, 0, f"ERROR {exc}"))
            continue

        correct = sum(
            1 for field, want in EXPECTED.items()
            if (parsed.get(field) or "").strip() == want
        )
        missed = [
            field for field, want in EXPECTED.items()
            if (parsed.get(field) or "").strip() != want
        ]
        rows.append((label, quality, correct, ", ".join(missed) or "all correct"))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--min-pass", type=int, default=10,
        help="Fail if fewer than this many conditions read all five fields (default: 10)",
    )
    args = parser.parse_args()

    rows = run_sweep()

    print(f"{'condition':22} {'quality':>7} {'fields':>7}   missed")
    print("-" * 80)
    for label, quality, correct, missed in rows:
        print(f"{label:22} {quality:>7} {correct}/5    {missed}")

    passing = sum(1 for _, _, correct, _ in rows if correct == len(EXPECTED))
    print(f"\n{passing}/{len(rows)} conditions read all five key fields")

    if passing < args.min_pass:
        print(f"FAIL: expected at least {args.min_pass} fully-correct conditions")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
