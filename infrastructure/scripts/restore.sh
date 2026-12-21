#!/bin/sh
# Restores a database backup into a NEW database, leaving the current one untouched.
# Usage: infrastructure/scripts/restore.sh <backups/….dump.enc | downloaded file>
set -eu
[ $# -eq 1 ] || { echo "Usage: $0 <storage key such as backups/2026-….dump.enc, or a downloaded file>" >&2; exit 2; }
from=$1; case "$from" in /*) ;; *) [ -f "$from" ] && from="$(pwd)/$from" ;; esac
cd "$(dirname "$0")/../.."
name="ap_restore_$(date -u +%Y%m%d%H%M%S)"
docker compose exec -T postgres sh -c "createdb -U \"\$POSTGRES_USER\" $name"
if [ -f "$from" ]; then set -- -v "$from:/restore.enc:ro"; key=/restore.enc; else set --; key=$from; fi
docker compose run --rm --no-deps -T "$@" api sh -c "node dist/restore.js --from '$key' --to \"\${DATABASE_URL%/*}/$name\""
echo
echo "Restored into $name. To switch to it, set POSTGRES_DB=$name in .env and run: docker compose up -d"
echo "To go back, restore the old POSTGRES_DB value and run the same command."
