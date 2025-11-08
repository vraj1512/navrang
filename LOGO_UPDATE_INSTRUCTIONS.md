# 🎨 Logo Update Instructions - Navrang Jewellers

## Quick Start (Easiest Method)

### Step 1: Provide Your Logo
Upload your master logo file to this location:
```
/home/user/navrang/frontend/public/logo-source.png
```

**Requirements:**
- Square image (recommended: 1024x1024px or larger)
- PNG format with transparent background
- High quality (this will be resized for all uses)

### Step 2: Generate All Logo Sizes
Run the automated script:
```bash
cd /home/user/navrang
python3 generate-logos.py
```

This will automatically create:
- ✅ `favicon.ico` (16x16, 32x32, 64x64) - Browser tab icon
- ✅ `logo192.png` (192x192) - PWA app icon
- ✅ `logo512.png` (512x512) - PWA app icon (high-res)
- ✅ `apple-touch-icon.png` (180x180) - iOS home screen icon

### Step 3: Generate Splash Screens
1. Open in your browser: `frontend/public/splash-generator.html`
   - If running locally: http://localhost:3000/splash-generator.html
   - Or open the HTML file directly

2. Click "🖼️ Logo Mode" button

3. Click "📁 Choose Logo File" and select your `logo-source.png`

4. Click each button to generate and download splash screens:
   - iPhone 16 Pro Max (Portrait & Landscape)
   - iPhone 12 Pro Max (Portrait & Landscape)
   - iPhone 13/14 (Portrait & Landscape)

5. Move all downloaded PNG files to: `frontend/public/splash/`

### Step 4: Commit and Deploy
```bash
git add frontend/public/
git commit -m "🎨 UPDATE: New Navrang Jewellers logo and splash screens"
git push -u origin claude/code-review-full-011CUtRGDxiqu18MkHXfw9bV
```

---

## Alternative Method (Manual)

If you prefer to provide all files manually, see `LOGO_REQUIREMENTS.md` for exact specifications.

---

## Current Status

### ✅ What's Already Done:
1. **Logo Requirements Documentation** - `LOGO_REQUIREMENTS.md`
   - Complete specification of all sizes needed
   - Design guidelines for splash screens

2. **Automated Logo Generator** - `generate-logos.py`
   - Generates all PWA icons from master logo
   - Creates multi-size favicon.ico
   - Creates Apple touch icon

3. **Enhanced Splash Generator** - `frontend/public/splash-generator.html`
   - Two modes: Text Mode (current) and Logo Mode (new)
   - Upload your logo and generate all splash screens in browser
   - Properly sized for all iPhone models

4. **Logo Usage in App:**
   - PWA manifest configured: `frontend/public/manifest.json`
   - iOS splash screens configured: `frontend/public/index.html`
   - All references ready for new logo files

### ⏳ What You Need to Do:
1. Provide your master logo file (logo-source.png)
2. Run the generation scripts
3. Commit and push changes

---

## Logo Locations in Codebase

### Where Logos Are Used:

1. **PWA Manifest** (`frontend/public/manifest.json`)
   - Lines 6-22: Icon definitions
   - Uses: logo192.png, logo512.png, favicon.ico

2. **HTML Head** (`frontend/public/index.html`)
   - Line 14: Apple touch icon
   - Line 15: Favicon
   - Line 16: Manifest reference
   - Lines 24-34: iOS splash screens

3. **Login Page** (`frontend/src/auth/Login.js`)
   - Lines 53-56: Currently uses inline SVG
   - Can be updated to use `<img src="/logo192.png">` if desired

4. **Dashboard** (`frontend/src/pages/Dashboard.js`)
   - Lines 195-197: Currently uses inline SVG
   - Can be updated to use logo image if desired

---

## Troubleshooting

### "Pillow not installed" error
```bash
pip install Pillow
# or
pip3 install Pillow
```

### "frontend/public directory not found"
Make sure you're running the script from the project root:
```bash
cd /home/user/navrang
python3 generate-logos.py
```

### "No logo source file found"
Place your logo at one of these locations:
- `frontend/public/logo-source.png` (recommended)
- `logo-source.png` (project root)

Or specify path directly:
```bash
python3 generate-logos.py /path/to/your/logo.png
```

### Splash screens look wrong
- Make sure logo has transparent background
- Try different logo sizes (recommend 1024x1024 or larger)
- Check that splash files are in correct directory: `frontend/public/splash/`

---

## Design Recommendations

### Master Logo (logo-source.png):
- **Size:** 1024x1024px minimum (square)
- **Format:** PNG with transparent background
- **Content:** Simple, recognizable design
- **Colors:** Should work on both light and dark backgrounds
- **Details:** Avoid very fine details (won't show at small sizes)

### Brand Colors:
Current app uses these colors - logo should complement:
- Gold: #D4AF37 (primary brand color)
- Light Gold: #C9A961
- Cream Background: #FFF8F0
- Light Beige: #F5E6D3

---

## Example Workflow

```bash
# 1. Navigate to project
cd /home/user/navrang

# 2. Upload your logo
# (Use your file manager to copy logo-source.png to frontend/public/)

# 3. Generate all icon sizes
python3 generate-logos.py

# 4. Generate splash screens
# (Open splash-generator.html in browser and follow UI)

# 5. Verify files created
ls -lh frontend/public/logo*
ls -lh frontend/public/favicon.ico
ls -lh frontend/public/apple-touch-icon.png
ls -lh frontend/public/splash/

# 6. Commit changes
git add frontend/public/
git commit -m "🎨 UPDATE: New Navrang Jewellers branding"
git push -u origin claude/code-review-full-011CUtRGDxiqu18MkHXfw9bV

# 7. Test the app
# - Clear browser cache
# - Reload app
# - Test PWA installation on iPhone
# - Check splash screen appears on launch
```

---

## Testing Checklist

After updating logos:
- [ ] Browser tab shows new favicon
- [ ] PWA installation shows new icon
- [ ] iOS home screen shows new icon
- [ ] Splash screen shows on app launch (iPhone)
- [ ] Logo visible on both light and dark backgrounds
- [ ] Logo scales well at all sizes

---

## Support

If you encounter issues:
1. Check `LOGO_REQUIREMENTS.md` for specifications
2. Verify file paths and names are correct
3. Ensure logo meets size/format requirements
4. Check browser console for errors
5. Clear browser cache and hard reload

---

## Files Created/Modified

This update includes:
1. ✅ `LOGO_REQUIREMENTS.md` - Complete specification
2. ✅ `LOGO_UPDATE_INSTRUCTIONS.md` - This file
3. ✅ `generate-logos.py` - Automated logo generator
4. ✅ `frontend/public/splash-generator.html` - Enhanced splash generator

Ready for your logo upload! 🚀
