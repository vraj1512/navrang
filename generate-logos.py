#!/usr/bin/env python3
"""
Logo Generator Script for Navrang Jewellers
Generates all required logo sizes from a master logo file
"""

import os
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError:
    print("❌ ERROR: Pillow library not installed")
    print("📦 Install with: pip install Pillow")
    sys.exit(1)


def create_favicon(source_path: str, output_path: str):
    """Create multi-size favicon.ico from source logo"""
    print(f"  📄 Creating favicon.ico...")

    img = Image.open(source_path)

    # Convert to RGBA if needed
    if img.mode != 'RGBA':
        img = img.convert('RGBA')

    # Create multiple sizes for favicon
    sizes = [(16, 16), (32, 32), (64, 64)]
    icon_imgs = []

    for size in sizes:
        resized = img.resize(size, Image.Resampling.LANCZOS)
        icon_imgs.append(resized)

    # Save as ICO
    icon_imgs[0].save(output_path, format='ICO', sizes=[s for s in sizes])
    print(f"  ✅ Created: {output_path}")


def resize_logo(source_path: str, output_path: str, size: tuple, name: str):
    """Resize logo to specific dimensions"""
    print(f"  🖼️  Creating {name} ({size[0]}x{size[1]})...")

    img = Image.open(source_path)

    # Convert to RGBA if needed
    if img.mode != 'RGBA':
        img = img.convert('RGBA')

    # Resize with high-quality resampling
    resized = img.resize(size, Image.Resampling.LANCZOS)

    # Save as PNG
    resized.save(output_path, 'PNG', optimize=True)
    print(f"  ✅ Created: {output_path}")


def main():
    print("\n" + "="*60)
    print("📱 Navrang Jewellers Logo Generator")
    print("="*60 + "\n")

    # Get source logo path
    if len(sys.argv) > 1:
        source_logo = sys.argv[1]
    else:
        # Check for default locations
        possible_sources = [
            'frontend/public/logo-source.png',
            'logo-source.png',
            'frontend/public/logo512.png'
        ]

        source_logo = None
        for path in possible_sources:
            if os.path.exists(path):
                source_logo = path
                print(f"📁 Found logo: {path}")
                break

        if not source_logo:
            print("❌ ERROR: No logo source file found!")
            print("\n📋 Usage:")
            print("  python generate-logos.py <path-to-logo.png>")
            print("\n  OR place your logo at one of these locations:")
            for path in possible_sources:
                print(f"    - {path}")
            sys.exit(1)

    # Validate source exists
    if not os.path.exists(source_logo):
        print(f"❌ ERROR: Source logo not found: {source_logo}")
        sys.exit(1)

    print(f"🎨 Using source: {source_logo}\n")

    # Create output directory
    public_dir = Path('frontend/public')
    if not public_dir.exists():
        print(f"❌ ERROR: {public_dir} directory not found!")
        print("   Are you running this from the project root?")
        sys.exit(1)

    # Generate all logo sizes
    logos_to_generate = [
        {
            'name': 'logo192.png',
            'path': public_dir / 'logo192.png',
            'size': (192, 192),
            'description': 'PWA Icon 192x192'
        },
        {
            'name': 'logo512.png',
            'path': public_dir / 'logo512.png',
            'size': (512, 512),
            'description': 'PWA Icon 512x512'
        },
        {
            'name': 'apple-touch-icon.png',
            'path': public_dir / 'apple-touch-icon.png',
            'size': (180, 180),
            'description': 'Apple Touch Icon 180x180'
        },
    ]

    print("🔄 Generating logo files...\n")

    # Generate standard logos
    for logo_config in logos_to_generate:
        resize_logo(
            source_logo,
            str(logo_config['path']),
            logo_config['size'],
            logo_config['description']
        )

    # Generate favicon
    create_favicon(source_logo, str(public_dir / 'favicon.ico'))

    print("\n" + "="*60)
    print("✅ Logo generation complete!")
    print("="*60)

    print("\n📋 Generated files:")
    print("  ✓ favicon.ico (16x16, 32x32, 64x64)")
    print("  ✓ logo192.png (192x192)")
    print("  ✓ logo512.png (512x512)")
    print("  ✓ apple-touch-icon.png (180x180)")

    print("\n🌅 Next Steps - Splash Screens:")
    print("  1. Open: frontend/public/splash-generator.html in your browser")
    print("  2. Switch to 'Logo Mode'")
    print("  3. Upload your logo file")
    print("  4. Click each button to generate splash screens")
    print("  5. Move downloaded files to: frontend/public/splash/")

    print("\n🚀 After completion:")
    print("  git add frontend/public/")
    print("  git commit -m \"🎨 UPDATE: New logo and app icons\"")
    print("  git push")
    print("\n")


if __name__ == '__main__':
    main()
