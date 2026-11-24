#!/bin/bash
# Start the Zaveri Bazaar capture proxy (write-only collector).
#   - HTTP proxy on :8080 (0.0.0.0, phones on the same Wi-Fi can use it)
#   - mitmweb UI on :8081 for live inspection
#   - JSONL logs written to flows/, raw flows to flows/mitm-*.flow
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p flows
HOST_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "??")
echo "Mac LAN IP: ${HOST_IP}"
echo "Phone proxy: ${HOST_IP}:8080   Admin UI: http://127.0.0.1:8081"
exec mitmweb \
  --listen-host 0.0.0.0 --listen-port 8080 \
  --web-host 127.0.0.1 --web-port 8081 \
  -s addons/zb_capture.py \
  --set save_stream_file=flows/mitm-$(date +%Y%m%d-%H%M%S).flow \
  --set suppress_connection_errors=false \
  --set connection_strategy=lazy