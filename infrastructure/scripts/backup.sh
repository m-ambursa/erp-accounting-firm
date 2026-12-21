#!/bin/sh
# Copies uploaded files and the encrypted database backups off the server.
# Usage: infrastructure/scripts/backup.sh /mnt/offsite
# With S3 storage both already live in the bucket; use the service's own versioning instead.
set -eu
[ $# -eq 1 ] && [ -d "$1" ] || { echo "Usage: $0 <existing folder to write to>" >&2; exit 2; }
dest=$(cd "$1" && pwd); cd "$(dirname "$0")/../.."
file="$dest/files-$(date -u +%Y%m%dT%H%M%SZ).tar"
umask 077
docker compose exec -T worker tar -C /data -cf - . > "$file.part"
tar -tf "$file.part" > /dev/null
mv "$file.part" "$file"
echo "Wrote $file"
