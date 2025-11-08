#!/usr/bin/env python3
"""
Optimize splash screen PNG files for iOS PWA.
Target: Under 500KB per file while maintaining quality.
"""

import os
from PIL import Image

SPLASH_DIR = "/home/user/navrang/frontend/public/splash"
TARGET_SIZE_KB = 480  # Target 480KB to have buffer under 500KB limit

def optimize_png(filepath):
    """Optimize a PNG file to reduce size while maintaining quality."""
    filename = os.path.basename(filepath)
    original_size = os.path.getsize(filepath)
    original_size_kb = original_size / 1024

    print(f"\n📸 Optimizing: {filename}")
    print(f"   Original: {original_size_kb:.1f} KB")

    # Open image
    img = Image.open(filepath)

    # Convert RGBA to RGB if possible (reduces size)
    if img.mode == 'RGBA':
        # Check if image actually uses transparency
        extrema = img.getextrema()
        if len(extrema) == 4 and extrema[3] == (255, 255):
            # No transparency, convert to RGB
            rgb_img = Image.new('RGB', img.size, (255, 248, 240))  # #FFF8F0 background
            rgb_img.paste(img, mask=img.split()[3] if img.mode == 'RGBA' else None)
            img = rgb_img
            print(f"   ✓ Converted RGBA → RGB (no transparency)")

    # Save with optimization
    # Try progressive compression levels
    for optimize_level in [True]:
        temp_path = filepath + ".tmp"

        # Save with optimization
        img.save(
            temp_path,
            'PNG',
            optimize=optimize_level,
            compress_level=9  # Maximum compression (0-9)
        )

        new_size = os.path.getsize(temp_path)
        new_size_kb = new_size / 1024
        reduction = ((original_size - new_size) / original_size) * 100

        print(f"   Optimized: {new_size_kb:.1f} KB ({reduction:.1f}% reduction)")

        # Replace original with optimized version
        os.replace(temp_path, filepath)

        if new_size_kb < TARGET_SIZE_KB:
            print(f"   ✅ Success: Under {TARGET_SIZE_KB}KB target")
        else:
            print(f"   ⚠️  Warning: Still {new_size_kb - TARGET_SIZE_KB:.1f}KB over target")

        return new_size_kb

def main():
    print("🎨 iOS Splash Screen Optimizer")
    print("=" * 50)

    # Get all PNG files in splash directory
    splash_files = [
        os.path.join(SPLASH_DIR, f)
        for f in os.listdir(SPLASH_DIR)
        if f.endswith('.png')
    ]

    if not splash_files:
        print("❌ No PNG files found in splash directory")
        return

    total_original = 0
    total_optimized = 0

    for filepath in splash_files:
        original_size_kb = os.path.getsize(filepath) / 1024
        total_original += original_size_kb

        optimized_size_kb = optimize_png(filepath)
        total_optimized += optimized_size_kb

    # Summary
    print("\n" + "=" * 50)
    print("📊 Summary:")
    print(f"   Files processed: {len(splash_files)}")
    print(f"   Total original: {total_original:.1f} KB")
    print(f"   Total optimized: {total_optimized:.1f} KB")
    print(f"   Total saved: {total_original - total_optimized:.1f} KB ({((total_original - total_optimized) / total_original * 100):.1f}%)")
    print("=" * 50)

if __name__ == "__main__":
    main()
