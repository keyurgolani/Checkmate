#!/bin/sh
# Copies the PocketBase binary out of the image this repository ships, so the
# tests run against exactly the version that gets deployed.
set -eu
cd "$(dirname "$0")/.."

IMAGE="checkmate-pocketbase-test"
docker build -q -t "$IMAGE" docker/pocketbase >/dev/null
CONTAINER="$(docker create "$IMAGE")"
trap 'docker rm "$CONTAINER" >/dev/null' EXIT
mkdir -p .cache
docker cp "$CONTAINER:/pb/pocketbase" .cache/pocketbase
.cache/pocketbase --version
