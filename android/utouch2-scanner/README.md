# Navrang UTouch2 Scanner

Dedicated Android 11 application for the SEUIC UTouch2. It supports single-tag RFID verification, resumable stock tallies, and stock creation followed by print queueing and physical scan verification.

## Safety

- A matching calculated EPC is not enough. The app calls the server scan endpoint and consumes its one-use proof before RFID is saved.
- TID is mandatory in this app.
- RFID saves are never queued offline.
- Do not use tally mode or tag real inventory until the documented five-tag physical test passes.
- The approved India region and RF power must be confirmed with SRK and configured by the scanner SDK setup before use.
- The debug APK is a device-validation build. It is not approved for live inventory until every acceptance gate below passes.

## Build

1. Install Android Studio with Android SDK 35 and JDK 17.
2. Follow `docs/SEUIC_SDK.md` to provide the vendor SDK locally.
3. Confirm the exact India region string and verification power with SRK.
4. Build the locked validation APK with the confirmed values:

   ```bash
   ./gradlew testDebugUnitTest assembleDebug \
     -PSEUIC_APPROVED_REGION=CONFIRMED_VALUE \
     -PSEUIC_VERIFY_POWER=CONFIRMED_LOW_POWER \
     -PSEUIC_TID_BYTE_LENGTH=CONFIRMED_TID_BYTES \
     -PSEUIC_BATCH_TALLY_ENABLED=false
   ```

An empty, FCC, or mismatched region fails closed and blocks UHF scanning.

Production API base is compiled as `https://api.nj.zexus.co/api/`. Authentication uses only the server's secure `access_token` cookie. The application does not store passwords or bearer tokens.

The debug APK can also be installed on a normal Android 11+ phone to test login,
stock entry, printing, and navigation. RFID controls remain unavailable unless
the device provides the SEUIC `com.seuic.uhf` system library.

The scanner account must be an admin or have both `inventory_read` and `inventory_write` modules.

## Deployment gates

The committed defaults are intentionally locked:

```text
SEUIC_APPROVED_REGION=
SEUIC_BATCH_TALLY_ENABLED=false
```

Do not produce or install a live-use APK until all of these are recorded:

1. SRK/SEUIC confirms the exact India region string and legal power range for this device.
2. The device-reported region exactly matches that approved string. FCC must be rejected.
3. One isolated fresh Alien Higgs 10 tag returns a PC word whose declared EPC
   length matches the factory value (the tested roll returned a 24-character
   factory EPC). After TH240R printing/encoding it must return four PC characters
   plus the expected 24-character Navrang EPC.
4. Bank-2 TID is confirmed as the specified 12 bytes for the delivered Alien
   Higgs 10 tags and is stable before and after EPC encoding.
5. Zero-tag and two-tag verification attempts are rejected without changing ERP stock. The two-tag test must include different EPCs and, if test media permits, the same EPC programmed onto two chips with different TIDs.
6. Five printed test tags pass print, attach, EPC scan, TID read, proof consumption, and ERP save 5/5.
7. After gates 1-6 pass, build a controlled batch-test APK with `SEUIC_BATCH_TALLY_ENABLED=true`. Confirm that one tally batch reads several tags, deduplicates them, verifies every TID, survives an identical network retry, and displays complete missing/unexpected variance.
8. The hardware trigger key contract is observed on the real UTouch2 or confirmed by SEUIC; until then, on-screen scan controls remain authoritative.
9. Backend uniqueness preflight confirms no duplicate `tag_number`, non-empty `rfid_epc`, non-empty `rfid_tid`, or stock-create idempotency keys.
10. The owner explicitly approves production deployment after reviewing the five-tag evidence.

Only the controlled gate-7 build and the final owner-approved build may set `SEUIC_BATCH_TALLY_ENABLED=true`. The application never changes the regulatory region. It temporarily sets the vendor-confirmed low scan power, verifies the readback, and restores the prior power when the scanner session closes.

## Current artifact

The local debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. No APK from this repository has been deployed or installed on a production UTouch2.
