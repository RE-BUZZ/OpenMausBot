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
exec node /app/dist-server/server-launcher.js
