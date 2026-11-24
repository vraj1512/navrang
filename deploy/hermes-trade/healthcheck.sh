#!/usr/bin/env bash
# Hermes trade monitor healthcheck: navrang agent-feed must answer 200
# with a JSON body for the minted admin token. Exit non-zero otherwise.
# Used as the container healthcheck in docker-compose.hermes.yml.
# Navrang auth is cookie-based; send the token as cookie AND Bearer.
set -u

BASE="${NAVRANG_API_BASE:-https://api.nj.zexus.co}"
TOKEN="${NAVRANG_ADMIN_TOKEN:-}"

if [ -z "$TOKEN" ]; then
  echo "healthcheck: NAVRANG_ADMIN_TOKEN not set" >&2
  exit 1
fi

body=$(curl -fsS --max-time 25 \
  -H "Cookie: access_token=${TOKEN}" \
  -H "Authorization: Bearer ${TOKEN}" \
  "${BASE%/}/api/angel-trade/agent-feed") || {
  echo "healthcheck: agent-feed request failed (token expired? API down?)" >&2
  exit 1
}

# Cheap structural check: the feed contract always carries capabilities.
case "$body" in
  *'"capabilities"'*) exit 0 ;;
  *) echo "healthcheck: unexpected agent-feed payload" >&2; exit 1 ;;
esac