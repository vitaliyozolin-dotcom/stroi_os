#!/usr/bin/env bash
# Export a local release with no secrets or runtime data.
set -Eeuo pipefail
umask 077
image=${1:?local image}
out=${2:?new private directory}
sha=$(git rev-parse --verify HEAD)
[[ "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" == "$sha" ]]
mkdir -m 700 -- "$out"
git archive --format=tar.gz -o "$out/source.tar.gz" "$sha"
tag="stroios-offline:$sha"
id=$(docker image inspect -f '{{.Id}}' "$image")
if docker image inspect "$tag" >/dev/null 2>&1; then
  [[ "$(docker image inspect -f '{{.Id}}' "$tag")" == "$id" ]]
else
  docker tag "$id" "$tag"
fi
docker image save "$tag" | gzip -1 >"$out/application.tar.gz"
echo "$id" >"$out/image-id"
printf '%s\n' "$sha" >"$out/commit"
(cd "$out"; sha256sum source.tar.gz application.tar.gz image-id commit >SHA256SUMS)
echo STROIOS_OFFLINE_KIT_OK
