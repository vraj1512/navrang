#!/bin/bash
# Clear the HTTP proxy on an adb-connected phone.
# Usage: clear_phone_proxy.sh <serial>
set -euo pipefail
SERIAL="${1:?usage: clear_phone_proxy.sh <serial>}"
adb -s "$SERIAL" shell settings put global http_proxy ":0"
echo "Cleared proxy on ${SERIAL}"