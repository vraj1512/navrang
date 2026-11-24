#!/bin/bash
# Point an adb-connected phone's HTTP proxy at the Mac capture proxy.
# Usage: set_phone_proxy.sh <serial> [port]
set -euo pipefail
SERIAL="${1:?usage: set_phone_proxy.sh <serial> [port]}"
PORT="${2:-8080}"
MAC_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
adb -s "$SERIAL" shell settings put global http_proxy "${MAC_IP}:${PORT}"
echo "Set proxy on ${SERIAL}: $(adb -s "$SERIAL" shell settings get global http_proxy)"