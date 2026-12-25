#!/usr/bin/env bash
# Usage: test-cache-prune.sh INPUTS STABLE
#
# Run by scripts/release.ts once a release is published, from the published commit's checkout, with the key of its
# test inputs (test-inputs.ts `testInputsKey`) and the commit of the stable release its update tests start from
# (stable-base.ts). The test cache (`CAWCO_TEST_CACHE`, default ~/.cache/cawco-test) then keeps:
# - of the end-to-end builds build-e2e.ts kept per test inputs (`builds/<inputs:16>-<key id>`), only the published
#   commit's: every other is a superseded release's, and the next release builds what it needs;
# - of the stable builds beside them (`stable/<commit>-<key id>`), only that stable's;
# - in the image store (`images`, a podman root kept between runs, podman-instance.sh), the images this commit's recipes
#   name and the base image. Each test's `--tags-only` writes its recipes and says their tags by the one rule
#   test_images builds under (test_image_tag); every other `localhost/cawco-test-*` image is a recipe this tree
#   no longer has, and is removed (test_superseded_images). Then the dangling images (a removed image's build stage
#   among them) go, through `podman image prune` (no `--all`). All of it as the store's one instance, under its
#   writer's lock, as test_images opens it.
set -euo pipefail
inputs=${1:-} stable=${2:-}
[[ $inputs =~ ^[0-9a-f]{16,64}$ && $stable =~ ^[0-9a-f]{40}$ ]] || { echo "Usage: test-cache-prune.sh INPUTS STABLE (the published commit's test inputs key, and the commit of the stable its update tests start from)" >&2; exit 2; }
here=$(dirname "$(realpath "$0")")
# shellcheck source=base-image.sh
source "$here/base-image.sh"
# shellcheck source=podman-instance.sh
source "$here/podman-instance.sh"

# A run of another commit's tests reads its builds and images from here as long as it lasts (test_cache_in_use): nothing
# is removed under it, and the next run that passes prunes what this one left.
mkdir -p "$TEST_CACHE"
exec 9> "$TEST_CACHE/in-use.lock"
flock --nonblock 9 || { echo "test cache: another run of the tests is using it, so nothing is removed; the next run that passes prunes it"; exit 0; }

# Of the builds in the cache's folder $1, the ones whose name starts with $2 stay, for the reason $3.
keep_only() {
  local build name
  for build in "$TEST_CACHE/$1"/*; do
    [[ -e $build ]] || continue
    name=$(basename "$build")
    if [[ $name == "$2"* ]]; then
      echo "test cache: kept $1/$name ($3)"
    else
      rm -rf "$build"
      echo "test cache: removed $1/$name"
    fi
  done
}
keep_only builds "${inputs:0:16}-" "the published commit's test inputs"
keep_only stable "$stable-" "the stable its update tests start from"

[[ -d $TEST_STORE ]] || exit 0
recipes=$(mktemp -d "${TMPDIR:-/tmp}/test-recipes.XXXXXX")
trap 'rm -rf "$recipes"' EXIT
said=$({ bash "$here/smoke-test.sh" --tags-only "$recipes/smoke" && bash "$here/e2e-test.sh" --tags-only "$recipes/e2e"; })
current=()
for name in smoke-systemd host machine; do
  tag=$(sed -n "s/^$name=//p" <<< "$said")
  [[ $tag == localhost/cawco-test-$name:* ]] || { echo "test cache: the recipes did not say the $name image's tag (they said: $said); no image is removed" >&2; exit 1; }
  current+=("$tag")
  echo "test cache: kept $tag (this tree's $name recipe)"
done
(
  flock 8
  test_store_database >&2 || exit 1
  p=$(podman_instance "$TEST_STORE_INSTANCE" "$TEST_STORE")
  trap 'podman_instance_closed "$TEST_STORE_INSTANCE" "$TEST_STORE"' EXIT
  superseded=$($p images --format '{{.Repository}}:{{.Tag}}' | test_superseded_images "${current[@]}")
  for name in $superseded; do
    $p rmi "$name" > /dev/null
    echo "test cache: removed $name (a recipe this tree no longer has)"
  done
  pruned=$($p image prune --force)
  echo "test cache: dangling images pruned from images/: $(printf '%s\n' "$pruned" | grep -c . || true)"
) 8> "$TEST_CACHE/images.lock"
