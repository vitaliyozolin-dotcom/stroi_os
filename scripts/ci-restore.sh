#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
db=${1:?CI postgres service required}
[[ "${GITHUB_ACTIONS:-}" == true ]]
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
docker exec "$db" createdb -U stroios_test drill_source
docker exec "$db" psql -U stroios_test -d drill_source -v ON_ERROR_STOP=1 -c "CREATE TABLE project_state(project_id text, revision integer); INSERT INTO project_state VALUES ('fixture',29);"
docker exec "$db" pg_dump -U stroios_test -Fc drill_source >"$dir/database.dump"
docker exec -i "$db" pg_restore --list <"$dir/database.dump" >"$dir/database.list"
(
  cd "$dir"
  echo restore-ok >example.txt
  tar czf files.tar.gz example.txt
  echo compose_project=stroios >manifest.txt
  sha256sum database.dump files.tar.gz database.list manifest.txt >SHA256SUMS
)
bash scripts/verify-restore.sh "$dir" --fixture
echo corrupted >>"$dir/database.dump"
if bash scripts/verify-restore.sh "$dir" --fixture; then exit 1; fi
echo STROIOS_DRILL_REJECTED_CORRUPTION
