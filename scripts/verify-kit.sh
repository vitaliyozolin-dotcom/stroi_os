#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "${1:?private release directory}"
[[ "${2:?approved commit}" =~ ^[0-9a-f]{40}$ && "$(cat commit)" == "$2" ]]
sha256sum source.tar.gz application.tar.gz image-id commit | cmp - SHA256SUMS
[[ "$(gzip -dc source.tar.gz | { git get-tar-commit-id && cat >/dev/null; })" == "$2" ]] || exit 1
tar -tzf source.tar.gz >/dev/null
gzip -t application.tar.gz
if [[ "${3:-}" == --stage ]]; then
  tag="stroios-offline:$2"
  if docker image inspect "$tag" >/dev/null 2>&1; then
    [[ "$(docker image inspect -f '{{.Id}}' "$tag")" == "$(cat image-id)" ]]
  fi
  docker image load -i application.tar.gz
  [[ "$(docker image inspect -f '{{.Id}}' "$tag")" == "$(cat image-id)" ]]
  [[ "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$tag")" == "$2" ]]
  docker run --rm --pull=never --network none --read-only "$tag" node --input-type=module -e "await import('./sites/worker.js');await import('./server/postgres.js')"
  echo STROIOS_OFFLINE_STAGED
fi
echo STROIOS_OFFLINE_VERIFIED
