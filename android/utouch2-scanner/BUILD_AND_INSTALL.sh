#!/bin/bash
# Navrang UTouch2 Scanner — Build and Install Script
# Run this from: /Users/vrajanandpara/Documents/GitHub/navrang/android/utouch2-scanner

set -e

echo "🔨 Building APK with Gradle..."
JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home ./gradlew :app:assembleDebug --console=plain

APK_PATH="app/build/outputs/apk/debug/app-debug.apk"

if [ ! -f "$APK_PATH" ]; then
    echo "❌ APK not found at $APK_PATH"
    exit 1
fi

echo "✅ APK built: $APK_PATH ($(du -h "$APK_PATH" | cut -f1))"

# Check if UTouch2 is connected
echo ""
echo "📱 Checking for connected device..."
if ! adb devices | grep -q "device$"; then
    echo "❌ No device connected via ADB."
    echo ""
    echo "Connect the UTouch2 scanner:"
    echo "  1. Enable USB debugging on the scanner (Settings → Developer Options)"
    echo "  2. Connect via USB cable"
    echo "  3. Accept the ADB prompt on the scanner"
    echo ""
    echo "Then run this script again."
    exit 1
fi

DEVICE=$(adb devices | grep "device$" | head -1 | awk '{print $1}')
echo "✅ Device connected: $DEVICE"

echo ""
echo "🚀 Installing APK to scanner..."
adb install -r "$APK_PATH"

echo ""
echo "✅ App installed successfully!"
echo ""
echo "📋 Next steps:"
echo "  1. Open 'Navrang RFID Scanner' on the UTouch2"
echo "  2. Check the 'Keep me signed in for 30 days' checkbox"
echo "  3. Sign in — your credentials will be saved encrypted"
echo "  4. Next time you open the app, it will auto-fill username and password"
echo ""
echo "🔒 Security: Credentials are encrypted with Android Keystore (AES-256-GCM)"
echo "⏰ Auto-login expires after 30 days of not using the app"
