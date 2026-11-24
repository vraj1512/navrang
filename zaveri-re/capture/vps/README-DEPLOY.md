# Deploy Zaveri Bazaar capture to the Oracle VPS (runs 24/7)

Goal: the capture proxy + mirror ingest run on the Navrang server so fetching
continues even when the Mac is off. Phones point their proxy at the VPS's
Tailscale IP and their app traffic gets mirrored into `navrang_zb_mirror`.

## Files here

| Path | Purpose |
|---|---|
| `docker-compose.yml` | zb-capture (mitmproxy), zb-ingest, zb-cron |
| `addons/zb_capture.py` | logs `api.zaveribazaar.co.in` + socket.io traffic to `flows/*.jsonl` |
| `certs/` | pre-seeded CA (same CA already trusted by Navrang's phones) |
| `ingest_flows.py` | JSONL -> `navrang_zb_mirror`.zb_api_log + zb_catalog_items |
| `crontab` | run ingest every 5 minutes |
| `requirements-ingest.txt` | pymongo only |

## Steps on the VPS

```bash
cd /opt && git clone <navrang repo> 2>/dev/null || true   # or scp this folder
cd <repo>/zaveri-re/capture/vps
mkdir -p flows
# .env: reuse the Navrang MONGO_URL (the mirror DB name differs)
cat > .env <<'EOF'
MONGO_URL=mongodb://<user>:<pass>@localhost:27017/?authSource=admin
ZB_MIRROR_DB_NAME=navrang_zb_mirror
EOF

docker compose up -d
curl -s http://127.0.0.1:8081 >/dev/null && echo "mitmweb UI up"
```

## Firewall: expose ONLY to Tailscale

The proxy must be reachable from the phones but not the public internet:

```bash
sudo ufw allow from 100.64.0.0/10  to any port 8080 proto tcp comment 'zb-capture tailscale'
# and/or Oracle Cloud -> Security List -> add ingress port 8080 from your tailnet subnet only
```

Phone proxy address: `100.91.16.60:8080` (the VPS Tailscale IP, already in the tailnet).

## One-time phone setup (both phones, once)

1. Install the CA (same cert that was pushed to /sdcard/Download on each phone):
   Settings -> search "Install certificate" -> CA certificate -> pick
   `mitmproxy-ca-cert.cer` -> name it "Navrang Capture CA" -> OK,
   then reboot the phone once.
2. Point the phone at the VPS proxy. Easiest with adb (USB) while testing:
   `adb shell settings put global http_proxy 100.91.16.60:8080`
   Or manually: Wi-Fi settings -> long-press network -> modify -> advanced ->
   proxy manual -> host `100.91.16.60`, port `8080`.
3. Open Zaveri Bazaar, use it normally (browse products, open a design,
   post a requirement, chat). Traffic lands in `flows/2026-*.jsonl`.
4. When finished, remove the proxy:
   `adb shell settings put global http_proxy :0`

## Verify

```bash
ls -la flows/                       # JSONL grows as the phone uses the app
docker exec zb-ingest python3 /app/ingest_flows.py --once
mongosh navrang_zb_mirror --eval 'db.zb_api_log.countDocuments()'
mongosh navrang_zb_mirror --eval 'db.zb_catalog_items.countDocuments()'
```

## Notes

- If the ZB app refuses TLS through the proxy (Flutter apps sometimes pin),
  we fall back to repackaging the APK with frida-gadget (no root). Say so and
  this plan switches to that path.
- The mirror DB is isolated: `navrang_zb_mirror` never touches
  `navratna_production`. Production collections store references only.
- To stop everything: `docker compose down` (never `-v` on this server).