#!/usr/bin/env python3
"""
TEST-ONLY script for Navrang label printing.
Includes RFID support and custom logo layout.
"""
import argparse
import subprocess
import sys

try:
    from PIL import Image, ImageDraw
except ImportError:
    sys.exit(
        "Pillow is required for this test script.\n"
        "Run: source venv/bin/activate && pip install Pillow"
    )

QUEUE = "TSC_TH340_Series"
DEFAULT_LOGO_PATH = "output-onlinepngtools.png"

# =====================================================================
# 1. THE RULER (MATH SETUP)
# =====================================================================
DPI = 300
MM = DPI / 25.4
LABEL_W_MM = 103.0
LABEL_H_MM = 36.0

def d(mm):
    return round(mm * MM)

SAMPLE = dict(
    tag_number=14110, item_name="RING", purity="22K", huid="DKDIW9",
    size="20", gross_weight_grams=2.329, net_weight_grams=2.204,
)

# =====================================================================
# 2. THE BOUNCER AND THE INK PAD (IMAGE PROCESSOR)
# =====================================================================
def png_to_tspl_bitmap(path, target_w_mm, target_h_max_mm=14.0, threshold=180):
    img = Image.open(path).convert("RGBA")
    
    # 🚨 THE SCALPEL 🚨
    # Trims exactly 2 pixels to remove the invisible crust 
    # without hurting your logo. (Removed the 10% chainsaw!)
    crop_px = 2
    img = img.crop((crop_px, crop_px, img.width - crop_px, img.height - crop_px))
    
    background = Image.new("RGBA", img.size, (255, 255, 255, 255))
    flattened = Image.alpha_composite(background, img).convert("L")

    target_w_px = d(target_w_mm)
    scale = target_w_px / flattened.width
    target_h_px = max(1, round(flattened.height * scale))

    max_h_px = d(target_h_max_mm)
    if target_h_px > max_h_px:
        target_h_px = max_h_px
        target_w_px = max(1, round(flattened.width * (max_h_px / flattened.height)))

    resample_filter = getattr(Image, 'Resampling', Image).LANCZOS
    resized = flattened.resize((target_w_px, target_h_px), resample_filter)

    width_bytes = (resized.width + 7) // 8
    packed = bytearray(width_bytes * resized.height)
    pixels = resized.load()
    
    for y in range(resized.height):
        row_offset = y * width_bytes
        
        # 1. This prints your actual logo
        for x in range(resized.width):
            if pixels[x, y] > threshold:     
                packed[row_offset + (x // 8)] |= 0x80 >> (x % 8)
                
        # 2. 🚨 THE PADDING FIX 🚨
        # Forces any extra empty dots at the end of the row to be White.
        for x in range(resized.width, width_bytes * 8):
            packed[row_offset + (x // 8)] |= 0x80 >> (x % 8)

    header = f"BITMAP {{x}},{{y}},{width_bytes},{resized.height},0,"
    return header, bytes(packed), resized.width, resized.height

# =====================================================================
# 3. THE TYPIST (TEXT FORMATTER)
# =====================================================================
def info_lines_no_nj(it):
    gw, nw = float(it["gross_weight_grams"]), float(it["net_weight_grams"])
    tag = it["tag_number"]
    return [
        ("3", f'{it["item_name"]}'),
        ("3", f'GW:{gw:.3f}g'),
        ("3", f'NW:{nw:.3f}g'),
        ("3", f'{it["purity"]}916 {tag}'),
    ]

# =====================================================================
# 4. THE DESK LAYOUT (PLACING ITEMS)
# =====================================================================
def build_calendar_with_logo(it, logo_path, logo_w_mm, logo_x_mm, logo_y_mm):
    tag = str(it["tag_number"])
    lines = info_lines_no_nj(it)
    out = []

    inx = d(3.9) 
    y = d(3.0)   
    for font, text in lines:
        out.append(f'TEXT {inx},{y},"{font}",0,1,1,"{text}"')
        y += d(3.1)

    header_fmt, packed, logo_w_px, logo_h_px = png_to_tspl_bitmap(logo_path, logo_w_mm)
    bx, by = d(logo_x_mm), d(logo_y_mm)
    out.append(("__BITMAP__", header_fmt.format(x=bx, y=by), packed))

    out.append(f'TEXT {inx},{d(17.0)},"3",0,1,1,"{it["huid"]}"')
    out.append(f'BARCODE {inx},{d(20.0)},"128",34,0,0,2,2,"{tag}"')
    out.append(f'TEXT {d(22.0)},{d(20.0)},"3",0,1,1,"S:{it["size"]}"')

    cx1, cx2 = inx, d(18.0)
    cy1, cy2 = d(24.0), d(27.0)
    out.append(f'TEXT {cx1},{cy1},"2",0,1,1,"Rs:{200}"')
    out.append(f'TEXT {cx2},{cy1},"2",0,1,1,"Rs:{300}"')
    out.append(f'TEXT {cx1},{cy2},"2",0,1,1,"Rs:{4000}"')
    out.append(f'TEXT {cx2},{cy2},"2",0,1,1,"Rs:{5598}"')

    return out, (logo_w_px, logo_h_px)

# =====================================================================
# 5. THE TRANSLATOR & CHIP WRITER
# =====================================================================
def build_tspl(it, logo_path, logo_w_mm, logo_x_mm, logo_y_mm, direction, paper, write_rfid=False):
    gap = "GAP 0 mm,0 mm" if paper else "GAP 0.18 inch,0 inch"

    epc = f"4E4A{it['tag_number']:08d}"
    rfid_cmd = f'RFID WRITE,0,H,0,12,EPC,"{epc}"\n' if write_rfid else ""

    head = (
        f"SIZE {LABEL_W_MM} mm,{LABEL_H_MM} mm\n"
        f"{gap}\n"
        f"DIRECTION {direction}\n"
        "REFERENCE 0,0\n"
        "DENSITY 12\nSPEED 3\nCLS\n"
        f"{rfid_cmd}"
    ).encode("ascii")

    body_lines, logo_px = build_calendar_with_logo(it, logo_path, logo_w_mm, logo_x_mm, logo_y_mm)

    payload = bytearray(head)
    for entry in body_lines:
        if isinstance(entry, tuple) and entry[0] == "__BITMAP__":
            _, bitmap_header, bitmap_bytes = entry
            payload += bitmap_header.encode("ascii")
            payload += bitmap_bytes
            payload += b"\n"
        else:
            payload += entry.encode("ascii")
            payload += b"\n"
    payload += b"PRINT 1,1\n"
    return bytes(payload), logo_px

def save_preview_png(it, logo_path, logo_w_mm, logo_x_mm, logo_y_mm, out_path):
    w_px, h_px = d(LABEL_W_MM), d(LABEL_H_MM / 2)
    canvas = Image.new("RGB", (w_px, h_px), "white")
    draw = ImageDraw.Draw(canvas)

    inx = d(3.9)
    y = d(3.0)
    for _, text in info_lines_no_nj(it):
        draw.text((inx, y), text, fill="black")
        y += d(3.1)

    logo = Image.open(logo_path).convert("RGBA")
    
    # Matching the 2-pixel Scalpel for the preview image
    crop_px = 2
    logo = logo.crop((crop_px, crop_px, logo.width - crop_px, logo.height - crop_px))
    
    target_w_px = d(logo_w_mm)
    scale = target_w_px / logo.width
    target_h_px = max(1, round(logo.height * scale))
    
    resample_filter = getattr(Image, 'Resampling', Image).LANCZOS
    logo_resized = logo.resize((target_w_px, target_h_px), resample_filter)
    canvas.paste(logo_resized, (d(logo_x_mm), d(logo_y_mm)), logo_resized)

    draw.rectangle([0, 0, w_px - 1, h_px - 1], outline="red")
    canvas.save(out_path)
    return out_path

# =====================================================================
# 6. THE REMOTE CONTROL (MAIN)
# =====================================================================
def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--logo", default=DEFAULT_LOGO_PATH, help="path to the NJ logo PNG")
    
    p.add_argument("--logo-w-mm", type=float, default=7.0, help="printed logo width in mm")
    p.add_argument("--logo-x-mm", type=float, default=18.0, help="logo left edge, mm from label left")
    p.add_argument("--logo-y-mm", type=float, default=4.0, help="logo top edge, mm from label top")
    
    p.add_argument("--direction", type=int, default=1, choices=[0, 1])
    p.add_argument("--paper", action="store_true", help="continuous mode for plain paper")
    p.add_argument("--preview", action="store_true", help="save a PNG mockup, no printing")
    p.add_argument("--dump", action="store_true", help="print TSPL header only, no printing")
    p.add_argument("--rfid", action="store_true", help="encode the RFID chip via TSPL")
    a = p.parse_args()

    if a.preview:
        out_path = save_preview_png(SAMPLE, a.logo, a.logo_w_mm, a.logo_x_mm, a.logo_y_mm, "logo_preview.png")
        print(f"Saved preview: {out_path}")
        return

    tspl_bytes, (logo_w_px, logo_h_px) = build_tspl(
        SAMPLE, a.logo, a.logo_w_mm, a.logo_x_mm, a.logo_y_mm, a.direction, a.paper, a.rfid
    )
    print(f"Logo bitmap: {logo_w_px}x{logo_h_px} px, total job size: {len(tspl_bytes)} bytes")
    print(f"Logo placed at x={a.logo_x_mm}mm, y={a.logo_y_mm}mm, width={a.logo_w_mm}mm")
    print(f"RFID Encoding enabled: {a.rfid}")

    if a.dump:
        return

    r = subprocess.run(
        ["lp", "-d", QUEUE, "-o", "raw", "-t", "NavrangLogoTest"],
        input=tspl_bytes, capture_output=True,
    )
    if r.returncode != 0:
        sys.exit(r.stderr.decode() or "lp failed")
    print(f"Sent to {QUEUE}: {r.stdout.decode().strip()}")

if __name__ == "__main__":
    main()