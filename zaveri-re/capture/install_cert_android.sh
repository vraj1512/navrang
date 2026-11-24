#!/bin/bash
# Push the mitmproxy CA certificate to an adb-connected phone.
# You then install it in Settings (search "Install certificate" / "Install from device storage").
# Usage: install_cert_android.sh <serial>
set -euo pipefail
SERIAL="${1:?usage: install_cert_android.sh <serial>}"
CERT_DIR="${HOME}/.mitmproxy"
openssl x509 -in "${CERT_DIR}/mitmproxy-ca-cert.pem" -outform der -out /tmp/mitmproxy-ca-cert.cer 2>/dev/null
adb -s "$SERIAL" push "${CERT_DIR}/mitmproxy-ca-cert.pem" /sdcard/Download/mitmproxy-ca-cert.pem
adb -s "$SERIAL" push /tmp/mitmproxy-ca-cert.cer /sdcard/Download/mitmproxy-ca-cert.cer
echo "Certificates pushed to /sdcard/Download/"
echo "On the phone (once, per device):"
echo "  Settings -> search \"Install certificate\" -> CA certificate -> select mitmproxy-ca-cert (pem or cer)"