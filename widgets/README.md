# Navrang home-screen widgets

Status of the widget work, and what is ready to use today.

## The key constraint

A **PWA cannot create a home-screen widget on iOS or Android.** Widgets are a
native surface on both platforms:

- iOS widgets require WidgetKit (Swift/SwiftUI), shipped through the App Store.
- Android widgets require `AppWidgetProvider` + `RemoteViews` in an Android app.

Neither platform exposes a web API for widgets, so the PWA itself can never
register one. The widget does not need the PWA though: it only needs a
**JSON endpoint**, and the website already exposes one.

## The endpoint

```
GET https://navrangjewellers.co.in/api/rates
```
Public, no auth, refreshed every 5 minutes. Returns:

```json
{
  "rates": {
    "10g":       { "ltp": "149320.00" },
    "22k":       { "ltp": "137374.40" },
    "20k_small": { "ltp": "132148.20" }
  },
  "updated_at": "2026-09-28T16:48:07.656512+05:30",
  "refresh_minutes": 5,
  "stale": false,
  "market": {
    "GOLD$":    { "ltp": 4155.5, "open": 4259.74, "high": 4266.33, "low": 4140.6, "close": 4284.1, "net_change": -128.6 },
    "SILVER$":  { "ltp": 61.355, "open": 64.256, "high": 64.256, "low": 60.946, "close": 64.256, "net_change": -2.901 },
    "$":        { "ltp": 95.98, "open": 95.8125, "high": 95.99, "low": 95.802, "close": 95.802, "net_change": 0.178 },
    "1k-98.2":  { "ltp": 224650.0, "open": 0.0, "high": 0.0, "low": 0.0, "close": 0.0, "net_change": 0.0 },
    "1k999":    { "ltp": 229650.0, "open": 0.0, "high": 0.0, "low": 0.0, "close": 0.0, "net_change": 0.0 }
  }
}
```

`market` holds the Radhika market figures (gold spot USD/oz, silver USD/oz,
USD/INR, and silver per kg in INR). It is served from the ERP's latest Radhika
snapshot. The block is **additive and optional**: older consumers that read only
`rates` keep working, and if the snapshot is missing the key is simply absent.

The ERP's own `/api/radhika/rates` remains auth-protected; this public block is
the widget-safe subset.

## iOS — ready now (`ios/navrang-gold.js`)

Uses the free **Scriptable** app. No Apple Developer account, no App Store.

1. Install **Scriptable** from the App Store.
2. Open Scriptable, tap **+**, paste the contents of `ios/navrang-gold.js`,
   rename it to **Navrang Market**.
3. Long-press the home screen, tap **+**, choose **Scriptable**, pick a Small or
   Medium widget.
4. Long-press the new widget, **Edit Widget**, set **Script** to *Navrang Market*.

Small widgets show the shop's Gold 10g rate, Gold $/oz and USD/INR. Medium and
large also show Silver 999/kg and Chorsa/kg. Values are colour-coded up/down from
`net_change`, with a last-updated age and a `live` / `stale` flag. On failure it
shows "Rates unavailable" instead of breaking.

## Android — source ready (`android/`)

A minimal native widget app is written and ready to build:

```
widgets/android/
```

One `AppWidgetProvider` (Kotlin) fetching the same public endpoint, with a
background executor and `goAsync()` so the UI thread is never blocked. Shows
Gold 10g, Gold $/oz, USD/INR, Silver 999/kg and Chorsa/kg, refreshing every 30
minutes. See `android/README.md` for build and install steps.

There is no free Android equivalent of Scriptable, so a native app (or KWGT /
Tasker configuration) is the only route. The native app is the durable answer
and shares the exact same endpoint as iOS.

## Delivering on a wider scale

Free-signed iOS native apps expire every 7 days, which is why Scriptable is the
better starting point. If these widgets need to run on other people's phones,
that eventually means a paid Apple Developer account ($99/yr) and a Play Store
listing.

## Verification status

The iOS widget's logic **has been executed**, not just read. `ios/test-harness.mjs`
runs `navrang-gold.js` in Node with Scriptable stubbed and asserts the data path
against the live feed:

```bash
node widgets/ios/test-harness.mjs            # medium widget
FAMILY=small node widgets/ios/test-harness.mjs   # small widget
FORCE_FAIL=1 node widgets/ios/test-harness.mjs   # failure path
```

Observed output (live, 2026-09-28):

| Path | Result |
|---|---|
| medium | NAVRANG / live / Gold 10g ₹1,49,365 / Gold $/oz $4,148.75 / USD/INR ₹95.98 / Silver 999/kg ₹2,29,377 / Chorsa ₹2,24,377 |
| small | same minus the two silver rows |
| network failure | "offline" + "Rates unavailable" + "Tap to open the site" |

## What is not verified

- **Android: never compiled or run.** There is no Android SDK here. The project
  is complete as source, but expect to adjust Gradle/AGP versions on first build,
  and add a launcher icon before any store release.
- **iOS: the widget logic is verified** (see above), but the actual Scriptable
  app on a real iPhone has not been tried. Rendering differences in Scriptable's
  own layout engine are the only untested part.