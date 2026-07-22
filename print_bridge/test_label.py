#!/usr/bin/env python3
"""Local TH340 label calibration tool — NO deploy, NO git push needed.

Prints one sample jewellery tag straight to the USB CUPS queue so you can dial
in orientation on plain paper / scrap tags. RFID encoding is OFF by default so a
wrong print is just ink, never a wasted chip.

Usage (from print_bridge/):
    python3 test_label.py                 # front upright + back flipped, no RFID
    python3 test_label.py --rotation 90   # rotate whole block 90 if it prints sideways
    python3 test_label.py --direction 1   # flip feed if whole label exits upside down
    python3 test_label.py --no-dual       # single block only (no folded back copy)
    python3 test_label.py --rfid          # ONLY once orientation is correct: real encode
    python3 test_label.py --dump          # print the TSPL to screen, do not send
"""

import argparse
import subprocess
import sys

QUEUE = "TSC_TH340_Series"
LABEL_W_DOTS = 1215   # 4.05 inch across the head at 300 dpi
LABEL_H_DOTS = 429    # 1.43 inch feed direction

SAMPLE = dict(
    tag_number=14001, item_name="RING", purity="22K", huid="DKDIW9",
    size="-", making_code="R04", gross_weight_grams=2.329, net_weight_grams=2.204,
)


def elements(it):
    gw, nw = float(it["gross_weight_grams"]), float(it["net_weight_grams"])
    return [
        ("text", 24, 20, "3", it["item_name"]),
        ("text", 24, 58, "2", f'{it["purity"]}  GW:{gw:.3f}g  NW:{nw:.3f}g'),
        ("text", 24, 91, "2", f'MC:{it["making_code"]}  SIZE:{it["size"]}'),
        ("text", 24, 124, "2", f'HUID:{it["huid"]}'),
        ("barcode", 470, 18, 88, str(it["tag_number"])),
        ("text", 500, 116, "3", str(it["tag_number"])),
    ]


def render(kind, x, y, arg, data, rot):
    if kind == "barcode":
        return f'BARCODE {x},{y},"128",{arg},1,{rot},2,2,"{data}"'
    return f'TEXT {x},{y},"{arg}",{rot},1,1,"{data}"'


def build(it, direction, base_rot, dual, rfid):
    els = elements(it)
    lines = [render(k, x, y, a, d, base_rot) for (k, x, y, a, d) in els]
    if dual:
        back = (base_rot + 180) % 360
        for (k, x, y, a, d) in els:
            lines.append(render(k, LABEL_W_DOTS - x, LABEL_H_DOTS - y, a, d, back))
    head = (
        "SIZE 4.05 inch,1.43 inch\n"
        "GAP 0.18 inch,0 inch\n"
        f"DIRECTION {direction}\n"
        "REFERENCE 0,0\nDENSITY 12\nSPEED 3\nCLS\n"
    )
    if rfid:
        epc = format(int(it["tag_number"]), "024X")
        head += f'RFID "EPC","WRITE",0,12,0,"{epc}"\n'
    return head + "\n".join(lines) + "\nPRINT 1,1\n"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--direction", type=int, default=0, choices=[0, 1])
    p.add_argument("--rotation", type=int, default=0, choices=[0, 90, 180, 270])
    p.add_argument("--no-dual", action="store_true")
    p.add_argument("--rfid", action="store_true")
    p.add_argument("--dump", action="store_true")
    a = p.parse_args()

    tspl = build(SAMPLE, a.direction, a.rotation, not a.no_dual, a.rfid)
    print(tspl)
    if a.dump:
        return
    if a.rfid:
        print(">>> RFID ENCODE IS ON — this will write a chip. Ctrl-C in 3s to abort.")
        import time
        time.sleep(3)
    r = subprocess.run(["lp", "-d", QUEUE, "-o", "raw", "-t", "NavrangTest"],
                       input=tspl.encode(), capture_output=True)
    if r.returncode != 0:
        sys.exit(r.stderr.decode() or "lp failed")
    print(f"Sent to {QUEUE}: {r.stdout.decode().strip()}")


if __name__ == "__main__":
    main()
