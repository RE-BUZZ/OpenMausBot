#!/bin/sh
# `railway ssh` signs in as root: run the CLI as the server's own user, so what it writes in /data stays the server's.
set -eu
if [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then export OMB_PUBLIC_URL="${OMB_PUBLIC_URL:-https://$RAILWAY_PUBLIC_DOMAIN}"; fi
if [ "$(id -u)" = 0 ]; then exec setpriv --reuid=maus --regid=maus --init-groups env HOME=/data node /app/dist-server/openmausbot.js "$@"; fi
exec node /app/dist-server/openmausbot.js "$@"
