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

`EPC.getId()` returns the vendor selector `PC+EPC`. The adapter decodes the EPC
word count from the 16-bit Gen2 Protocol Control word and verifies that it
matches the returned bytes before retaining the full selector for a TID read
from bank `2`. The primary TID path uses the SDK's documented embedded-data
inventory parameter (`PARAMETER_TAG_EMBEDEDDATA`) for bank `2`, byte offset `0`,
and 12 bytes. This returns EPC and TID in one RF inventory transaction and avoids
a second SELECT/READ transaction that times out on the installed R106G firmware.
The direct `readTagData` call remains a compatibility fallback. Decompilation of
the installed UHF server confirms that its public offset and length arguments
are bytes and are converted to Gen2 words internally.

EPC length is not restricted at this hardware boundary: the supplied Alien
Higgs 10 specification allows a 128-bit EPC, while the TH340R print command
replaces the factory value with Navrang's 96-bit EPC. The ERP verification
boundary continues to require that exact printed 96-bit value. The supplied
label specification declares a 96-bit (12-byte), read-only TID.

`approvedRegion` must come from an explicit regulatory decision. FCC is hard
rejected. The supplied manuals document FCC and ETSI but do not document an
India region; confirm the approved value with SRK/SEUIC before enabling RF.
Start the physical test at the lowest power approved for reliable isolated-tag
reads.

The context-only adapter reads these application metadata values:

```text
com.navrang.rfidscanner.SEUIC_APPROVED_REGION
com.navrang.rfidscanner.SEUIC_VERIFY_POWER_DBM       (default 33; configured scan power)
com.navrang.rfidscanner.SEUIC_TID_LENGTH_BYTES      (default 12)
com.navrang.rfidscanner.SEUIC_INVENTORY_TIMEOUT_MS  (default 100, allowed 1..500)
```

Blank or missing approved-region configuration keeps the scanner blocked. The
adapter compares the device-reported region and never calls `setRegion()`.

The connected CRUISE2/E710 profile has been compared live with the installed OEM UHF Tool. Its
Custom inventory profile is P6 / S2 / target A at 33 dBm, represented by SDK values link profile
6, inventory session 2, and session target 0. Tag focus and FastID are disabled, and clear-on-start
is enabled. Navrang applies and read-verifies this configured profile when opening the radio. The
adapter registers the OEM read-tag callback and retains polling as a fallback. Find My clears any
filter left by another app, starts one sustained inventory session, and matches the selected EPC
in software because firmware 5.25.11.082 suppresses callback and polling results when the hardware
EPC filter is enabled for short Navrang EPCs. Callback observations update the UI every 100 ms and
expire after 750 ms without a fresh read. Restarted inventory windows are used only if callback
registration is unavailable. The configured power is restored on close.

## Direction guidance

The CRUISE2 reader does not expose UWB ranging or UHF angle-of-arrival data, so Find My must not
display an invented distance or claim the precision of a UWB tracker. The direction screen combines
the reader's directional UHF antenna RSSI with Android rotation-vector heading. While the operator
turns, recent RSSI observations are grouped into 15-degree heading bins; after a minimum 30-degree
sweep, the arrow points toward the strongest recent bin. Observations expire after eight seconds so
the bearing can adapt when the operator walks to another counter. Rotation-vector data is preferred,
with accelerometer and magnetic-field sensors as fallback. If no heading sensor is available, the
screen retains proximity, tone, and vibration guidance without showing a directional lock.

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
4. Isolate one test tag and run one bounded inventory window. A fresh supplied
   Alien Higgs 10 tag should return 4 PC hex characters plus 32 factory EPC hex
   characters; after TH340R encoding it should return 4 PC plus Navrang's 24 EPC
   characters.
5. Confirm the configured 12-byte TID against the vendor demo or reader
   diagnostics before and after EPC encoding. EPC programming must not change
   the factory TID.
6. Submit the bare EPC and TID to the scan endpoint. Save RFID only using the
   returned one-use verification proof after an exact match.
7. Complete five test tags successfully before scanning real inventory.
8. Test zero tags, two different EPCs, and two chips carrying the same EPC but
   different TIDs. Same-EPC clone rejection depends on the OEM inventory
   contract and must be proven on this exact firmware before live use.

Always call `close()` when the activity pauses; the vendor manual states that
the module powers off when the system sleeps.
