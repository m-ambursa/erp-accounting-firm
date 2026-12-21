#!/bin/sh
# Writes .env with new secrets. Usage: infrastructure/scripts/init-env.sh erp.example.com admin@example.com
set -eu
cd "$(dirname "$0")/../.."
[ $# -eq 2 ] || { echo "Usage: $0 <public host name> <first administrator's email>" >&2; exit 2; }
[ ! -e .env ] || { echo ".env already exists. It was left as it is, because replacing its keys would make stored data unreadable." >&2; exit 1; }
umask 077
hex() { openssl rand -hex 32; }
sed -e "s|^JWT_SECRET=.*|JWT_SECRET=$(hex)|" -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(hex)|" -e "s|^REDIS_PASSWORD=.*|REDIS_PASSWORD=$(hex)|" \
    -e "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$1|" -e "s|^ADMIN_EMAIL=.*|ADMIN_EMAIL=$2|" -e '/^# ── Development only/,/^$/d' .env.example > .env
echo "Wrote .env. Copy ENCRYPTION_KEY somewhere safe that is not this server."
