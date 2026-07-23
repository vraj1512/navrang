#!/usr/bin/env python3
"""
--- THE SUPER SIMPLE GUIDE TO TUNING THIS SCRIPT ---
Think of the printer as a blind robot with a pen.
The robot starts at the TOP-LEFT corner of the sticker. That is 0,0.
X = Walk Right (in millimeters).
Y = Walk Down (in millimeters).

WHEN PRINTING THE TOP FLAP (Upright):
Text grows RIGHT and DOWN.
Bigger X = Moves text RIGHT.
Bigger Y = Moves text DOWN.

WHEN PRINTING THE BOTTOM FLAP (Upright):
Because you requested this to NOT be flipped, it now works exactly like the top!
Text grows RIGHT and DOWN.
Bigger X = Moves text RIGHT.
Bigger Y = Moves text DOWN.
"""
import argparse
import subprocess
import sys
import time

QUEUE = "TSC_TH340_Series" # The name of your robot printer in your computer

# --- 1. ROBOT MATH (Do not change this section) ---
DPI = 300                           # The robot draws 300 tiny dots per inch
MM = DPI / 25.4                     # This means 1 millimeter = about 11.8 dots
LABEL_W_MM = 103.0                  # The physical backing paper is 103mm wide
LABEL_H_MM = 36.0                   # The physical backing paper is 36mm tall
LABEL_W_DOTS = round(LABEL_W_MM * MM)
LABEL_H_DOTS = round(LABEL_H_MM * MM)
NEW_STOCK_TAG_NUMBER_START = 14_000

def d(mm):
    """
    MAGIC TOOL: You type millimeters from your ruler, it translates it for the robot.
    Example: d(5.0) tells the robot exactly 5 millimeters.
    """
    return round(mm * MM)

# --- 2. FAKE JEWELRY TO TEST WITH ---
# Change these words if you want to test how long words fit on the tag.
SAMPLE = dict(
    tag_number=14001, item_name="RING", purity="22K", huid="DKDIW9",
    size="20", making_code="R04", gross_weight_grams=2.329, net_weight_grams=2.204,
)

def info_lines(it):
    """
    This is what prints on the FRONT (Top Flap).
    """
    gw, nw = float(it["gross_weight_grams"]), float(it["net_weight_grams"])
    tag = it["tag_number"]

    return [
        # Line 1: RING
        ("3", f'{it["item_name"]}'),

        # Line 2: GW:-
        ("3", f'GW:{gw:.3f}g'),

        # Line 3: NW:-
        ("3", f'NW:{nw:.3f}g'),

        # Line 4: NJ 22K916 14001
        ("3", f'NJ {it["purity"]}916 {tag}'),
    ]

# --- 3. THE RULER (You only use this with --grid to check alignment) ---
def build_grid():
    out = []
    x_mm = 0
    while x_mm <= LABEL_W_MM:
        x = d(x_mm)
        if x >= LABEL_W_DOTS: x = LABEL_W_DOTS - 1
        out.append(f'BAR {x},0,2,{LABEL_H_DOTS}')
        out.append(f'TEXT {min(x + 3, LABEL_W_DOTS - 30)},4,"1",0,1,1,"{x_mm}"')
        x_mm += 5
    y_mm = 0
    while y_mm <= LABEL_H_MM:
        y = d(y_mm)
        if y >= LABEL_H_DOTS: y = LABEL_H_DOTS - 1
        out.append(f'BAR 0,{y},{LABEL_W_DOTS},2')
        out.append(f'TEXT 4,{min(y + 3, LABEL_H_DOTS - 20)},"1",0,1,1,"{y_mm}"')
        y_mm += 5
    return "\n".join(out)

# --- 4. THE ACTUAL TAG MAKER (WHERE YOU TUNE THINGS) ---
def build_calendar(it, outline=False):
    tag = str(it["tag_number"])
    lines = info_lines(it)
    out = []

    # ==========================================
    # FRONT OF TAG (Top half - Upright)
    # ==========================================
    inx = d(3.9)  # X: Start printing exactly 3.9 millimeters from the LEFT edge.
    y = d(3.0)    # Y: Start exactly at 3mm so "RING" touches the top border.

    # 1. FRONT TEXT LINES (Runs the info_lines loop)
    for font, text in lines:
        out.append(f'TEXT {inx},{y},"{font}",0,1,1,"{text}"')
        y += d(3.1)

    # ==========================================
    # BACK OF TAG (Bottom half - Upright / Not Flipped)
    # ==========================================

    # A. HUID (Top of the back flap, just below the fold line)
    out.append(f'TEXT {inx},{d(17.0)},"3",0,1,1,"{it["huid"]}"')

    # B. BARCODE (Middle left)
    out.append(f'BARCODE {inx},{d(20.0)},"128",34,0,0,2,2,"{tag}"')

    # C. SIZE (Middle right, beside the barcode)
    out.append(f'TEXT {d(22.0)},{d(20.0)},"3",0,1,1,"S:{it["size"]}"')

    # D. CHARGES / STOCK BLOCK (Below the barcode)
    # y=25.0 pushes it down below the barcode. cx1 and cx2 split it into two columns!
    cx1 = inx         # First column starts aligned with the left text
    cx2 = d(18.0)     # Second column is pushed to the right
    cy1 = d(24.0)     # Top row
    cy2 = d(27.0)     # Bottom row

    out.append(f'TEXT {cx1},{cy1},"2",0,1,1,"Rs:{200}"')
    out.append(f'TEXT {cx2},{cy1},"2",0,1,1,"Rs:{300}"')
    out.append(f'TEXT {cx1},{cy2},"2",0,1,1,"Rs:{4000}"')
    out.append(f'TEXT {cx2},{cy2},"2",0,1,1,"Rs:{5598}"')

    return "\n".join(out)

# --- 5. SENDING TO PRINTER (Do not change this section) ---
def build(it, direction, rfid, paper, grid, outline):
    gap = "GAP 0 mm,0 mm" if paper else "GAP 0.18 inch,0 inch"
    head = (
        f"SIZE {LABEL_W_MM} mm,{LABEL_H_MM} mm\n"
        f"{gap}\n"
        f"DIRECTION {direction}\n"
        "REFERENCE 0,0\n"
        "DENSITY 12\nSPEED 3\nCLS\n"
    )
    if rfid:
        tag_number = int(it["tag_number"])
        if tag_number < 0 or tag_number > 99_999_999:
            raise ValueError("Tag number must be between 0 and 99,999,999 for RFID")
        epc = (
            f"4E4A{tag_number:08d}"
            if tag_number >= NEW_STOCK_TAG_NUMBER_START
            else format(tag_number, "012X")
        )
        
        # Password 0, Hex, Block 0, Size 12, EPC Bank, 12-character data.
        head += f'RFID WRITE,0,H,0,12,EPC,"{epc}"\n'
        
    body = build_grid() if grid else build_calendar(it, outline=outline)
    return head + body + "\nPRINT 1,1\n"

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--direction", type=int, default=1, choices=[0, 1])
    p.add_argument("--grid", action="store_true", help="print an mm ruler on plain paper")
    p.add_argument("--outline", action="store_true", help="draw the pad box + fold line")
    p.add_argument("--paper", action="store_true", help="continuous mode for plain paper")
    p.add_argument("--rfid", action="store_true", help="burn the chip")
    p.add_argument("--dump", action="store_true")
    a = p.parse_args()

    tspl = build(SAMPLE, a.direction, a.rfid, a.paper, a.grid, a.outline)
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
