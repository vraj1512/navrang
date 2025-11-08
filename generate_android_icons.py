#!/usr/bin/env python3
"""
Generate all required Android PWA icon sizes from source logo.
"""

from PIL import Image
import os

SOURCE = "/home/user/navrang/frontend/public/logo-source.png"
OUTPUT_DIR = "/home/user/navrang/frontend/public"

# Android PWA required sizes
SIZES = [72, 96, 128, 144, 152, 192, 384, 512]

def generate_icons():
    """Generate all Android icon sizes."""
    print("🤖 Generating Android PWA Icons")
    print("=" * 50)

    # Open source image
    img = Image.open(SOURCE)
    print(f"✓ Source: {img.size[0]}x{img.size[1]} px")

    for size in SIZES:
        output_path = os.path.join(OUTPUT_DIR, f"logo{size}.png")

        # Skip if already exists and is correct size
        if os.path.exists(output_path):
            existing = Image.open(output_path)
            if existing.size == (size, size):
                print(f"✓ logo{size}.png (already exists)")
                continue

        # Resize with high-quality resampling
        resized = img.resize((size, size), Image.Resampling.LANCZOS)

        # Save optimized
        resized.save(output_path, 'PNG', optimize=True, compress_level=9)
        file_size = os.path.getsize(output_path) / 1024
        print(f"✓ logo{size}.png ({file_size:.1f} KB)")

    print("=" * 50)
    print("✅ All Android icons generated!")

if __name__ == "__main__":
    generate_icons()
