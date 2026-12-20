#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "${1:?private release directory}"
[[ "${2:?approved commit}" =~ ^[0-9a-f]{40}$ && "$(cat commit)" == "$2" ]]
sha256sum source.tar.gz application.tar.gz image-id commit | cmp - SHA256SUMS
[[ "$(gzip -dc source.tar.gz | { git get-tar-commit-id && cat >/dev/null; })" == "$2" ]] || exit 1
tar -tzf source.tar.gz >/dev/null
gzip -t application.tar.gz
echo STROIOS_OFFLINE_VERIFIED
