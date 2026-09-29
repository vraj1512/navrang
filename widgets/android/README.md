# Navrang Rates — Android home-screen widget

A minimal Android app whose only job is a home-screen widget showing the shop's
gold rate and the market figures, read from the public feed:

```
GET https://navrangjewellers.co.in/api/rates
```

No auth, no API key. The widget refreshes every 30 minutes (the platform minimum
for `updatePeriodMillis`) and tapping it opens the website.

## What it shows

| Row | Source |
|---|---|
| Gold 10g | `rates["10g"].ltp` (shop rate, INR) |
| Gold $/oz | `market["GOLD$"].ltp` (USD) |
| USD/INR | `market["$"].ltp` |
| Silver 999/kg | `market["1k999"].ltp` (INR) |
| Chorsa/kg | `market["1k-98.2"].ltp` (INR) |

The `market` block is optional. If it is missing, those rows show `—` and the
Gold 10g row still works.

## Build and install

Requires Android Studio (or a standalone Android SDK + JDK 17).

```bash
cd widgets/android
./gradlew assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

Install it:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Then long-press the home screen → **Widgets** → **Navrang Rates** → drag it out.

If `./gradlew` is missing, open the `widgets/android` folder in Android Studio,
let it generate the Gradle wrapper, and press Run.

## Files

```
settings.gradle.kts                        project setup
build.gradle.kts                           plugin versions
app/build.gradle.kts                       app module, minSdk 24 / targetSdk 34
app/src/main/AndroidManifest.xml           INTERNET permission + widget receiver
app/src/main/java/ai/navrang/widget/GoldRatesWidget.kt   the widget logic
app/src/main/res/layout/widget_gold.xml    widget layout
app/src/main/res/xml/gold_widget_info.xml  widget metadata
app/src/main/res/values/{strings,styles}.xml
```

## Notes and limitations

- **Not built or run here.** This was written and read carefully, but there is no
  Android SDK in this environment, so it has not been compiled. Expect to fix
  minor Gradle/AGP version details on first build.
- No app icon is declared, so Android uses the default. Add a proper
  `mipmap/ic_launcher` before any store release.
- Fetching on the main thread is avoided by using a background executor with
  `goAsync()`, but for longer-lived scheduling consider `WorkManager`.
- Publishing to the Play Store needs a signed release build and a store listing.
  Sideloading the debug APK is enough for internal use.