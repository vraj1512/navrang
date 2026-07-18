# Navrang RFID Print Bridge

This iMac service logs into Navrang ERP, claims one frozen TSPL print job at a
time, sends it to the TSC TH240R raw TCP port, and reports `printed`, `failed`,
or `unknown`. `unknown` means the socket failed during delivery, so operators
must investigate before a reasoned reprint. A `printed` result means only that the printer socket accepted all
bytes. RFID encoding is saved separately only after a UTouch2 scan verifies
the expected EPC.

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

The printer must have a stable shop-LAN address and accept raw TSPL on port
`9100`. Stop the bridge before backend rollback or printer troubleshooting.
