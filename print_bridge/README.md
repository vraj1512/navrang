# Navrang RFID Print Bridge

This iMac service logs into Navrang ERP, claims one frozen TSPL print job at a
time, sends it to the TSC TH340R through the raw macOS USB/CUPS queue, and
reports `printed`, `failed`, or `unknown`. `unknown` means delivery timed out,
so operators must investigate before a reasoned reprint. A `printed` result
means only that CUPS accepted the job. RFID encoding is saved separately only
after a UTouch2 scan verifies the expected EPC.

## Setup

1. Install Python 3 and `requests` (`python3 -m pip install requests`).
2. Create a dedicated active ERP user with only the inventory permission the
   print queue requires.
3. Set the variables shown in `.env.example` through a macOS LaunchAgent or
   another secret store. Do not put the real password in this repository.
4. Start with `NAVRANG_DRY_RUN=true` and run:

   ```bash
   python3 print_bridge/navrang_print_bridge.py
   ```

Dry run authenticates and exits without claiming a live job. After that
succeeds, set it to `false`, queue one test tag, and perform the documented
five-tag physical verification before printing real inventory.

The USB printer must be installed as the `TSC_TH340_Series` macOS queue with
the official TH340RC PPD. Set the printer's Command Set to `TSPL`, not ZPL2 or
DPL. The 103x36 mm carrier/backing feed is handled by the completed printer
calibration; ERP does not override its gap and keeps output inside the 68x26 mm
RFID label. Keep the saved first-test defaults at 3 IPS, density 8, direction 0,
batch mode, and zero offsets/reference. Stop the bridge before backend rollback
or printer troubleshooting.
