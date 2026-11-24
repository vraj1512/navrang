#!/usr/bin/env bash
# Install trade.zexus.co on the Navrang VPS. Idempotent. Run AFTER the owner
# has added the DNS record (Cloudflare) pointing trade.zexus.co at this VPS.
#
#   sudo bash deploy/trade/install-trade-domain.sh
#
# Recommended DNS: A trade -> 140.245.215.236, DNS-only (grey cloud) so
# certbot HTTP-01 validates cleanly. If the record is proxied (orange cloud),
# temporarily grey-cloud it while this script runs, then re-enable the proxy
# afterwards (Cloudflare SSL mode Full(strict) works with the LE origin cert).
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
DOMAIN=trade.zexus.co
NGINX_AVAIL="/etc/nginx/sites-available/$DOMAIN"
NGINX_ENABLED="/etc/nginx/sites-enabled/$DOMAIN"

echo "== 1. DNS check =="
if ! getent hosts "$DOMAIN" >/dev/null; then
  echo "FAIL: $DOMAIN does not resolve. Owner must add the Cloudflare record first:"
  echo "  A  trade  ->  140.245.215.236   (DNS-only recommended)"
  exit 1
fi
getent hosts "$DOMAIN"

echo "== 2. port-80 bootstrap vhost (ACME webroot only) =="
sudo mkdir -p /var/www/html
if ! sudo test -f "$NGINX_AVAIL"; then
  sudo tee "$NGINX_AVAIL" >/dev/null <<'EOF'
server {
    listen 80;
    server_name trade.zexus.co;
    include /etc/nginx/snippets/cloudflare-real-ip.conf;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://$host$request_uri; }
}
EOF
  sudo ln -sf "$NGINX_AVAIL" "$NGINX_ENABLED"
  sudo nginx -t
  sudo systemctl reload nginx
fi

echo "== 3. certificate =="
if sudo test -d "/etc/letsencrypt/live/$DOMAIN"; then
  echo "cert already exists"
else
  sudo certbot certonly --webroot -w /var/www/html -d "$DOMAIN" \
    --non-interactive --agree-tos --keep-until-expiring
fi

echo "== 4. full vhost (frontend 3000 + api 8000) =="
sudo install -m 644 "$REPO_DIR/deploy/trade/$DOMAIN.nginx.conf" "$NGINX_AVAIL"
sudo ln -sf "$NGINX_AVAIL" "$NGINX_ENABLED"
# Point the vhost at its own cert, then let certbot own the TLS lines.
sudo sed -i "s|/etc/letsencrypt/live/nj.zexus.co/|/etc/letsencrypt/live/$DOMAIN/|g" "$NGINX_AVAIL"
sudo nginx -t
sudo systemctl reload nginx
sudo certbot install --cert-name "$DOMAIN" --nginx --non-interactive --redirect
sudo nginx -t && sudo systemctl reload nginx

echo "== 5. backend CORS =="
ENV_FILE="$REPO_DIR/.env"
if grep -q "^CORS_ORIGINS=" "$ENV_FILE"; then
  if ! grep "^CORS_ORIGINS=" "$ENV_FILE" | grep -q "https://$DOMAIN"; then
    cp "$ENV_FILE" "$ENV_FILE.bak-trade-domain-$(date +%Y%m%d%H%M%S)"
    sed -i "s|^CORS_ORIGINS=.*|&,https://$DOMAIN|" "$ENV_FILE"
    echo "CORS_ORIGINS extended (backup kept)"
  else
    echo "CORS_ORIGINS already includes https://$DOMAIN"
  fi
else
  echo "WARN: no CORS_ORIGINS line in $ENV_FILE; add https://$DOMAIN manually"
fi

echo "== 6. restart backend + scheduler (NO down, NO volume ops) =="
(cd "$REPO_DIR" && docker compose up -d backend scheduler)

echo "== 7. verify =="
sleep 3
curl -s -o /dev/null -w "https-local:%{http_code}\n" -H "Host: $DOMAIN" https://127.0.0.1/ -k
curl -s -o /dev/null -w "health:%{http_code}\n" "https://$DOMAIN/api/health" || true
echo TRADE-DOMAIN-INSTALLED
echo "NOTE: GEV front door (8443) still lives on nj.zexus.co; moving it is a"
echo "separate GEV-repo change (GEV_TRADE_PUBLIC_ORIGIN is single-origin)."