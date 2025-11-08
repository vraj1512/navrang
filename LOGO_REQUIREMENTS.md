# 📱 Logo & Splash Screen Requirements - Navrang Jewellers

## Overview
This document specifies all logo sizes needed for the Navrang Jewellers app across web, mobile, and PWA platforms.

---

## 🎨 Logo Files Required

### 1. **Source Logo (Master File)**
- **File:** `logo-source.png` or `logo-source.svg`
- **Recommended Size:** 1024x1024px minimum (square)
- **Format:** PNG with transparent background OR SVG
- **Purpose:** Master file for generating all other sizes
- **Notes:** Should be your highest quality logo on transparent background

### 2. **PWA App Icons**

#### Favicon (Browser Tab Icon)
- **File:** `favicon.ico`
- **Sizes:** 16x16, 32x32, 64x64 (multi-size ICO file)
- **Format:** ICO format
- **Current Location:** `/frontend/public/favicon.ico`

#### Standard PWA Icons
- **File:** `logo192.png`
- **Size:** 192x192px
- **Format:** PNG with transparent background
- **Purpose:** PWA home screen icon, Android
- **Current Location:** `/frontend/public/logo192.png`

- **File:** `logo512.png`
- **Size:** 512x512px
- **Format:** PNG with transparent background
- **Purpose:** PWA app icon, high-resolution displays
- **Current Location:** `/frontend/public/logo512.png`

#### Apple Touch Icon
- **File:** `apple-touch-icon.png`
- **Size:** 180x180px
- **Format:** PNG (can have background color or transparent)
- **Purpose:** iOS home screen icon when app is added
- **Location:** `/frontend/public/apple-touch-icon.png`

---

## 🌅 Splash Screen Requirements

### Current Issue
The splash screens are currently using procedurally generated graphics with "NJ" text instead of your actual logo.

### Required Splash Screen Sizes

#### iPhone 16 Pro Max
- **Portrait:** 1290x2796px → `iphone-16-pro-max-portrait.png`
- **Landscape:** 2796x1290px → `iphone-16-pro-max-landscape.png`

#### iPhone 12 Pro Max
- **Portrait:** 1284x2778px → `iphone-12-pro-max-portrait.png`
- **Landscape:** 2778x1284px → `iphone-12-pro-max-landscape.png`

#### iPhone 13/14 (Standard Size)
- **Portrait:** 1170x2532px → `iphone-13-portrait.png`
- **Landscape:** 2532x1170px → `iphone-13-landscape.png`

### Splash Screen Design Guidelines
- **Background:** Cream gradient (#FFF8F0 to #F5E6D3) to match app theme
- **Logo:** Centered, approximately 30-40% of screen width
- **Gold Accent:** Top bar in brand gold (#D4AF37)
- **Loading Text:** "Loading..." at bottom in gray (#999)
- **Company Name:** "Navrang Jewellers" below logo in gold (#C9A961)

**Location:** `/frontend/public/splash/`

---

## 📋 Quick Summary Checklist

### Minimum Required (Must Have):
- [ ] `logo-source.png` or `logo-source.svg` (1024x1024px) - **PROVIDE THIS FIRST**
- [ ] `favicon.ico` (16x16, 32x32, 64x64)
- [ ] `logo192.png` (192x192px)
- [ ] `logo512.png` (512x512px)
- [ ] `apple-touch-icon.png` (180x180px)

### Splash Screens (Generated from Source):
- [ ] `iphone-16-pro-max-portrait.png` (1290x2796px)
- [ ] `iphone-16-pro-max-landscape.png` (2796x1290px)
- [ ] `iphone-12-pro-max-portrait.png` (1284x2778px)
- [ ] `iphone-12-pro-max-landscape.png` (2778x1284px)
- [ ] `iphone-13-portrait.png` (1170x2532px)
- [ ] `iphone-13-landscape.png` (2532x1170px)

---

## 🚀 Implementation Options

### Option 1: Provide Master Logo Only (Easiest)
**You provide:**
- 1 file: `logo-source.png` (1024x1024px, transparent background)

**We will:**
- Generate all required sizes automatically
- Create splash screens with your logo
- Update all references in the app

### Option 2: Provide All Sizes (Full Control)
**You provide:**
- All files listed above in exact sizes
- Custom splash screens with your branding

**We will:**
- Replace existing files
- Update references if needed

---

## 📁 Where to Place Files

```
frontend/public/
├── favicon.ico                    # Browser tab icon
├── logo192.png                    # PWA icon (small)
├── logo512.png                    # PWA icon (large)
├── apple-touch-icon.png          # iOS home screen icon
├── logo-source.png               # Master file (for generation)
└── splash/
    ├── iphone-16-pro-max-portrait.png
    ├── iphone-16-pro-max-landscape.png
    ├── iphone-12-pro-max-portrait.png
    ├── iphone-12-pro-max-landscape.png
    ├── iphone-13-portrait.png
    └── iphone-13-landscape.png
```

---

## 🎯 Current Status

### Existing Files:
- ✅ `favicon.ico` (64x64) - generic icon
- ✅ `logo192.png` (192x192) - generic icon
- ✅ `logo512.png` (512x512) - generic icon
- ✅ Splash screens exist but use generated "NJ" text

### What Needs Update:
- ❌ No master source logo file found
- ❌ No apple-touch-icon.png (180x180)
- ⚠️ Splash screens don't use actual logo image

---

## 🛠️ Next Steps

### For You (User):
1. **Provide master logo file** (`logo-source.png` 1024x1024px with transparent background)
2. Upload it to `/home/user/navrang/frontend/public/`
3. Let us know, and we'll generate all required sizes

### For Us (Development):
1. Create automated script to generate all sizes from master logo
2. Update splash-generator.html to use actual logo image
3. Generate all splash screens with proper branding
4. Test on all devices (iPhone 16 Pro Max, iPhone 12 Pro Max, etc.)

---

## 💡 Recommendations

1. **Start with Option 1** - just provide the master logo (1024x1024px)
2. **Logo Design Tips:**
   - Use transparent background (PNG)
   - Simple, recognizable design (works at small sizes)
   - Use brand colors (Gold #D4AF37)
   - Test visibility on both light and dark backgrounds

3. **Testing:**
   - After upload, test app installation on iPhone 16 Pro Max
   - Check splash screen appearance
   - Verify browser tab icon

---

## 📞 Questions?

If you have the logo file ready:
1. Upload `logo-source.png` to `/home/user/navrang/frontend/public/`
2. We'll handle the rest automatically

If you need custom sizes or splash screens, provide them in the locations specified above.
