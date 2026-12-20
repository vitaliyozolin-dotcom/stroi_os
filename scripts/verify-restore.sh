#!/usr/bin/env bash
# Works only with an operator-provided backup directory, no production connection.
set -Eeuo pipefail
umask 077
cd -- "${1:?backup directory required}"
for f in database.dump database.list files.tar.gz manifest.txt SHA256SUMS; do
  [[ -f "$f" && ! -L "$f" ]] || exit 65
done
sha256sum database.dump files.tar.gz database.list manifest.txt | cmp - SHA256SUMS
grep -qx 'compose_project=stroios' manifest.txt
image=postgres:17-alpine
db=$(docker run --pull=never -d --network none --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=2g \
  --tmpfs /restore:rw,nosuid,nodev,noexec,size=2g -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
cleanup(){ docker rm -fv "$db" >/dev/null; }
trap cleanup EXIT
for i in {1..60}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null
docker exec -i "$db" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d postgres <database.dump
docker exec "$db" psql -U postgres -XAt -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM project_state' | grep -Eq '^[1-9][0-9]*$'
docker exec "$db" chown postgres /restore
docker exec -i -u postgres "$db" tar -xzf - -C /restore <files.tar.gz
if [[ -n "${2:-}" ]]; then
  [[ "$2" == --fixture ]]
  docker exec "$db" psql -U postgres -XAt -c "SELECT revision FROM project_state WHERE project_id='fixture'" | grep -qx 29
  docker exec "$db" cat /restore/example.txt | grep -qx 'restore-ok'
fi
echo STROIOS_DRILL_OK
