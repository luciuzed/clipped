#!/bin/sh
set -eu
lock=$(sha256sum package-lock.json | cut -d ' ' -f 1)
stamp=node_modules/.clipped-dev-lock
if [ ! -f "$stamp" ] || [ "$(cat "$stamp")" != "$lock" ]; then
  npm ci --no-audit --no-fund
  printf '%s' "$lock" > "$stamp"
fi
exec npm run dev
