#!/bin/bash
# Create the isolated ZB mirror Mongo user + write zb-capture/.env (server-side).
# Idempotent: re-running updates the password. Nothing here echoes secrets.
set -euo pipefail
cd /home/ubuntu/zb-capture

ADMIN_URI=$(docker inspect nj-backend | grep -oE 'mongodb://navratna_admin:[^"?]*@mongodb:27017/navratna_production[^"]*' | head -1)
if [ -z "$ADMIN_URI" ]; then echo "FATAL: could not read MONGO_URL from nj-backend"; exit 1; fi
# Point at localhost so we can exec inside the nj-mongodb container.
ADMIN_URI_LOCAL=${ADMIN_URI/mongodb:27017/localhost:27017}

MIRROR_PASS=$(openssl rand -hex 24)

docker exec -e MIRROR_PASS="$MIRROR_PASS" nj-mongodb mongosh "$ADMIN_URI_LOCAL" --quiet --eval '
  const db = db.getSiblingDB("admin");
  const role = [{ role: "dbOwner", db: "navrang_zb_mirror" }];
  const existing = db.getUser("zb_mirror");
  if (existing) { db.updateUser("zb_mirror", { pwd: process.env.MIRROR_PASS, roles: role }); print("user zb_mirror updated"); }
  else { db.createUser({ user: "zb_mirror", pwd: process.env.MIRROR_PASS, roles: role }); print("user zb_mirror created"); }
' 2>&1 | grep -v "^$"

cat > .env <<EOF
MONGO_URL=mongodb://zb_mirror:${MIRROR_PASS}@mongodb:27017/navrang_zb_mirror?authSource=admin
ZB_MIRROR_DB_NAME=navrang_zb_mirror
INGEST_INTERVAL_SECONDS=300
EOF
chmod 600 .env
echo ".env written (mirror db user ready)"