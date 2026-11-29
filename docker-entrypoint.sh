#!/bin/sh
# Prépare /data puis lance Popote sous l'utilisateur PUID:PGID (1000:1000 par défaut),
# pour que la base et les fichiers de recettes créés dans ./data appartiennent
# à votre compte sur le Raspberry Pi, et non à root.
set -e

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

mkdir -p /data
if [ ! -d /data/recettes ] && [ -d /app/recettes-initiales ]; then
  cp -r /app/recettes-initiales /data/recettes
fi

if [ "$(id -u)" = "0" ]; then
  mkdir -p /data/recettes
  chown "$PUID:$PGID" /data
  chown -R "$PUID:$PGID" /data/recettes
  find /data -maxdepth 1 -name 'popote.db*' -exec chown "$PUID:$PGID" {} +
  exec su-exec "$PUID:$PGID" "$@"
fi

exec "$@"
