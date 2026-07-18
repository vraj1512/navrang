# SEUIC UTouch2 SDK Integration

## Install the compile stub

The vendor SDK is not committed. Install the reviewed archive from Downloads:

```bash
./scripts/install-seuic-sdk.sh
```

An alternate ZIP path may be supplied as the first argument. The installer
verifies both the reviewed ZIP checksum and the newer 8,446-byte JAR checksum
before writing `app/libs/uhf.jar`. The older JARs inside both demo projects are
not accepted.

The JAR is a compile-time stub whose methods throw `RuntimeException("Stub!")`.
The actual implementation is the UTouch system shared library
`com.seuic.uhf`; there are no AAR or native libraries in the vendor archive.
Consequently RFID behavior cannot be tested on an emulator or ordinary phone.

## Safety contract

`SeuicUhfScanner` exposes read-only operations. It has no write, erase, lock,
or kill API. It serializes service lifecycle and inventory calls. Inventory is
permitted only when the device-reported region exactly matches the approved
configuration, then the configured power must set and read back exactly.

`EPC.getId()` returns the vendor selector `PC+EPC`. The adapter decodes the
EPC word count from the 16-bit Gen2 Protocol Control word, requires exactly six
words, and only then extracts the 24-character EPC used by Navrang. It retains
the full selector for a TID read from bank `2`, offset `0`, using an exact
four-byte zero access password. TID byte length is configurable because it
depends on the tag IC.

`approvedRegion` must come from an explicit regulatory decision. FCC is hard
rejected. The supplied manuals document FCC and ETSI but do not document an
India region; confirm the approved value with SRK/SEUIC before enabling RF.
Start the physical test at the lowest power approved for reliable isolated-tag
reads.

The context-only adapter reads these application metadata values:

```text
com.navrang.rfidscanner.SEUIC_APPROVED_REGION
com.navrang.rfidscanner.SEUIC_VERIFY_POWER_DBM       (default 10)
com.navrang.rfidscanner.SEUIC_TID_LENGTH_BYTES      (default 12)
com.navrang.rfidscanner.SEUIC_INVENTORY_TIMEOUT_MS  (default 100, allowed 1..500)
```

Blank or missing approved-region configuration keeps the scanner blocked. The
adapter compares the device-reported region and never calls `setRegion()`.

## Hardware trigger

The archive contains no trigger API, key code, broadcast action, receiver, or
sample trigger handling. The first build must use an on-screen scan command.
On the physical device, record `dispatchKeyEvent` and `adb shell getevent -l`
while pressing the UTouch trigger, then obtain the official contract from
SRK/SEUIC before binding it. Do not guess a key code or intercept barcode keys.

## Device spike

1. Install only on AUTOID9U+ UTouch hardware containing `com.seuic.uhf`.
2. Open the radio and record firmware, existing region, and power before any
   configuration change.
3. Confirm the approved India region with the vendor, configure low power, and
   verify both values read back.
4. Isolate one test tag and run one bounded inventory window. Confirm the
   returned value is 4 PC hex characters plus the expected 24 EPC characters.
5. Confirm the configured TID length with the delivered tag IC and compare the
   bank-2 TID against the vendor demo or reader diagnostics.
6. Submit the bare EPC and TID to the scan endpoint. Save RFID only using the
   returned one-use verification proof after an exact match.
7. Complete five test tags successfully before scanning real inventory.
8. Test zero tags, two different EPCs, and two chips carrying the same EPC but
   different TIDs. Same-EPC clone rejection depends on the OEM inventory
   contract and must be proven on this exact firmware before live use.

Always call `close()` when the activity pauses; the vendor manual states that
the module powers off when the system sleeps.
