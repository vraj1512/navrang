#!/usr/bin/env python3
"""Local TH340 label calibration tool — NO deploy, NO git push, NO chip burned.

WAY B calendar fold: FRONT is the top half (upright), BACK is the bottom half
(rotated 180) so when you flip the bottom up behind the top, BOTH faces read
upright. Everything stays on the LEFT body of the tag; the tail pokes out right.

Usage (from print_bridge/):
    python3 test_label.py --paper        # continuous mode -> print on PLAIN PAPER, zero tag waste
    python3 test_label.py                # print on a loaded tag, RFID OFF (no chip burned)
    python3 test_label.py --dump         # just show the TSPL, send nothing
    python3 test_label.py --direction 1  # flip whole feed if it exits upside down
    python3 test_label.py --rfid         # ONLY after layout is confirmed: real chip encode

Tune the geometry with the constants below, reprint, refold. Cheap on paper.
"""

import argparse
import subprocess
import sys
import time

QUEUE = "TSC_TH340_Series"

# ---- geometry (300 dpi). Body sits at the LEFT of the 103mm liner. ----
LABEL_H_DOTS = 429     # 36mm feed direction (top-to-bottom of the tag)
FOLD_MID = LABEL_H_DOTS // 2   # 214 — horizontal fold line
LEFT_X = 16            # left edge of print on the body (proven on-body by real prints)
BODY_RIGHT = 380       # right edge of the body print area (before the tail)

SAMPLE = dict(
    tag_number=14001, item_name="RING", purity="22K", huid="DKDIW9",
    size="-", making_code="R04", gross_weight_grams=2.329, net_weight_grams=2.204,
)


def info_lines(it):
    gw, nw = float(it["gross_weight_grams"]), float(it["net_weight_grams"])
    return [
        ("3", it["item_name"]),
        ("2", f'{it["purity"]}  GW:{gw:.3f}g  NW:{nw:.3f}g'),
        ("2", f'MC:{it["making_code"]}  SIZE:{it["size"]}'),
        ("2", f'HUID:{it["huid"]}'),
    ]


def build_calendar(it):
    """FRONT upright in the top half; BACK rotated 180 in the bottom half."""
    tag = str(it["tag_number"])
    lines = info_lines(it)
    out = []

    # FRONT = top half, upright (rotation 0), left-aligned at LEFT_X.
    y = 10
    for font, text in lines:
        out.append(f'TEXT {LEFT_X},{y},"{font}",0,1,1,"{text}"')
        y += 30 if font == "2" else 34
    out.append(f'BARCODE {LEFT_X},{y},"128",56,1,0,2,2,"{tag}"')
    out.append(f'TEXT {LEFT_X + 210},{y + 16},"2",0,1,1,"{tag}"')

    # BACK = bottom half, rotated 180, right-anchored at BODY_RIGHT.
    # For 180, the anchor is the bottom-right; text grows left + up, so a copy
    # anchored at (BODY_RIGHT, LABEL_H - yFront) mirrors the front into the
    # bottom half and reads upright once the flap is folded up behind.
    y = 10
    for font, text in lines:
        out.append(f'TEXT {BODY_RIGHT},{LABEL_H_DOTS - y},"{font}",180,1,1,"{text}"')
        y += 30 if font == "2" else 34
    out.append(f'BARCODE {BODY_RIGHT},{LABEL_H_DOTS - y},"128",56,1,180,2,2,"{tag}"')
    out.append(f'TEXT {BODY_RIGHT - 210},{LABEL_H_DOTS - y - 16},"2",180,1,1,"{tag}"')

    return "\n".join(out)


def build(it, direction, rfid, paper):
    gap = "GAP 0 mm,0 mm" if paper else "GAP 0.18 inch,0 inch"
    head = (
        "SIZE 4.05 inch,1.43 inch\n"
        f"{gap}\n"
        f"DIRECTION {direction}\n"
        "REFERENCE 0,0\nDENSITY 12\nSPEED 3\nCLS\n"
    )
    if rfid:
        epc = format(int(it["tag_number"]), "024X")
        head += f'RFID "EPC","WRITE",0,12,0,"{epc}"\n'
    return head + build_calendar(it) + "\nPRINT 1,1\n"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--direction", type=int, default=0, choices=[0, 1])
    p.add_argument("--paper", action="store_true", help="continuous mode for plain paper (zero tag waste)")
    p.add_argument("--rfid", action="store_true", help="burn the chip — only after layout confirmed")
    p.add_argument("--dump", action="store_true")
    a = p.parse_args()

    tspl = build(SAMPLE, a.direction, a.rfid, a.paper)
    print(tspl)
    if a.dump:
        return
    if a.rfid:
        print(">>> RFID ENCODE ON — this writes a chip. Ctrl-C in 3s to abort.")
        time.sleep(3)
    r = subprocess.run(["lp", "-d", QUEUE, "-o", "raw", "-t", "NavrangTest"],
                       input=tspl.encode(), capture_output=True)
    if r.returncode != 0:
        sys.exit(r.stderr.decode() or "lp failed")
    print(f"Sent to {QUEUE}: {r.stdout.decode().strip()}")


if __name__ == "__main__":
    main()
