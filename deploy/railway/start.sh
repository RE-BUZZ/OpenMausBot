#!/bin/sh
# One Railway container runs the server and the Caddy that fronts it, as compose runs them side by side.
set -eu
: "${RAILWAY_PUBLIC_DOMAIN:?Generate a domain under Settings → Networking first}"
export OMB_PUBLIC_URL="${OMB_PUBLIC_URL:-https://$RAILWAY_PUBLIC_DOMAIN}"
export OMB_WEBHOOK_PUBLIC_URL="${OMB_WEBHOOK_PUBLIC_URL:-$OMB_PUBLIC_URL}"
mkdir -p /run/openmausbot
# A Railway volume mounts owned by root; the server runs as maus.
if [ "$(id -u)" = 0 ]; then
  chown maus:maus /data
  chown maus:maus /run/openmausbot
  exec setpriv --reuid=maus --regid=maus --init-groups "$0" "$@"
fi
caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
# Security: the code lands in Railway's deploy log, which only the project's members can read, the same people who can
# `railway ssh` in. OMB_PAIR_ON_START=0 turns it off.
if [ "${OMB_PAIR_ON_START:-1}" != 0 ]; then
  (
    for _ in $(seq 1 120); do
      curl -sf http://127.0.0.1:8799/api/health >/dev/null 2>&1 && break
      sleep 1
    done
    echo "==== Sign in: open the link below, or type the code on the sign-in page. It works once, for one hour. ===="
    node /app/dist-server/openmausbot.js pair --ttl 1h --label "Railway sign-in" || echo "Could not make a pairing code; run: railway ssh -- openmausbot pair"
    echo "==== Need another code later? Restart the service in Railway, or run: railway ssh -- openmausbot pair ===="
  ) &
fi
exec node /app/dist-server/server-launcher.js
