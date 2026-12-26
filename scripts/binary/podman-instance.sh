# Sourced by smoke-test.sh and e2e-test.sh (after base-image.sh): every podman the container tests start is
# an instance of its own, and the images they run come from one store kept between runs.
#
# ISOLATION. An instance shares nothing with the host's containers or with another instance. podman v5.7.0,
# libpod/runtime.go: with the default lock type every rootless podman of one user shares one lock segment
# (:250-260, `/libpod_rootless_lock_<uid>`), and an instance whose tmp dir has no `alive` file (:541, :605) runs a
# refresh in which "Containers, pods, and volumes must also reacquire their locks" (:836-840), in that shared
# segment: run with a fresh tmp dir, a test's store took locks the host's own containers held. `lock_type = "file"`
# keeps the locks in `<tmp_dir>/locks` (:236-238), the instance's own. containers.conf(5): "If the CONTAINERS_CONF
# environment variable is set, all system and user config files are ignored and only the specified config file will
# be loaded"; `tmp_dir` is per-boot state and "Must be a tmpfs" (so it goes under XDG_RUNTIME_DIR);
# `events_logger = "file"` writes to `events_logfile_path`. A rootless instance has its own network namespace and
# ipam under its runroot (containers/common libnetwork/network/interface.go:68-72: "For rootless we have our own
# network namespace per libpod instances"). No instance ever runs `podman system reset`: its storage is removed as
# files, from inside its own user namespace (`podman_instance_gone`).
#
# THE IMAGE STORE, `$TEST_STORE`, kept between runs: each image built once per Containerfile (its hash, with the
# base image's id, names its tag), one writer at a time (flock), and read by every instance as an additional image
# store (containers-storage.conf(5) `additionalimagestores`; containers/storage types/options.go:458-459 passes each
# as `<driver>.imagestore`, which the vfs driver reads as a read-only home, drivers/vfs/driver.go:54-55).
#
# THE HOST'S OWN PODMAN, NEVER A REMOTE ONE. podman(1) v5.7.0: "If the CONTAINER_HOST environment variable is set, the
# --remote option defaults to true", CONTAINER_CONNECTION "Automatically enables the --remote option", and "When
# specifying the podman --remote flag, only the global options --url, --identity, --log-level, --connection are used":
# the remote client has no --tmpdir (`podman --tmpdir /tmp info` answers "Error: unknown flag: --tmpdir" with either
# set), no `unshare`, and no instance of its own. A CawCo session's shell points CONTAINER_HOST at its own container
# socket, so every script that sources this, and every podman it starts (proof-sweep.sh too), drops both.
#
# NO SOCKETS HANDED DOWN. podman reads LISTEN_FDS without LISTEN_PID (podman libpod/oci_conmon_common.go,
# createOCIContainer: "if val := os.Getenv("LISTEN_FDS"); val != "" { … preserveFDs = uint(fds)"), wraps descriptors
# 3 onward with os.NewFile and closes them once conmon started (`filesToClose`). Run from a shell that inherited them
# from a socket-activated service (sd_listen_fds(3)), every `run` closed one of podman's own files, and the next save
# of the container's state failed "beginning container … save transaction: disk I/O error: bad file descriptor". No
# podman of these tests is handed a socket.
unset CONTAINER_HOST CONTAINER_CONNECTION LISTEN_FDS LISTEN_PID LISTEN_PIDFDID LISTEN_FDNAMES
TEST_CACHE=${CAWCO_TEST_CACHE:-$HOME/.cache/cawco-test}
TEST_STORE=$TEST_CACHE/images

# Holds the test cache as in use until this process ends: a shared lock, so test runs of several commits go side by
# side, which test-cache-prune.sh has to hold alone before it removes a build or an image another run may still read.
test_cache_in_use() {
  mkdir -p "$TEST_CACHE"
  exec 9> "$TEST_CACHE/in-use.lock"
  flock --shared 9
}

# The run dir (tmp dir and runroot, on the user's tmpfs) of the instance named NAME.
podman_instance_run() { echo "${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/cawco-proof-$1"; }

# When process PID started, in the kernel's ticks since boot (proc(5), stat field 22, past a name that may hold spaces):
# with its pid it is that process and no later one the pid was given to. Nothing when there is none.
process_started() {
  local stat
  { stat=$(< "/proc/$1/stat"); } 2> /dev/null || return 1
  read -ra stat <<< "${stat##*) }"
  echo "${stat[19]}"
}

# Whether the script that made the instance of RECORD (`<run dir>.owner`) still runs.
podman_owner_lives() {
  local pid started
  read -r pid started < "$1" && [[ $(process_started "$pid") == "$started" ]]
}

# podman_instance NAME ROOT [IMAGE_STORE]: writes the instance's config files beside ROOT and prints its command.
podman_instance() {
  local name=$1 root=$2 images=${3:-} run
  run=$(podman_instance_run "$name")
  # Whose it is, before there is anything to sweep: this script, by its pid and its start, then the instance's storage.
  printf '%s %s\n%s\n' "$$" "$(process_started $$)" "$root" > "$run.owner"
  mkdir -p "$run/tmp" "$run/run" "$root"
  cat > "$root.containers.conf" <<CONF
[containers]
# No kernel keyring per container: each holds one against kernel.keys.maxkeys (200 by default), and a host whose own
# containers held most of them failed every boot with "crun: create keyring …: Disk quota exceeded".
keyring = false
[engine]
lock_type = "file"
tmp_dir = "$run/tmp"
events_logger = "file"
events_logfile_path = "$root.events.log"
CONF
  cat > "$root.storage.conf" <<CONF
[storage]
driver = "vfs"
graphroot = "$root"
runroot = "$run/run"
[storage.options]
additionalimagestores = [$([[ -n $images ]] && printf '"%s"' "$images")]
CONF
  printf '{"auths":{}}\n' > "$root.auth.json"
  # The run dir, recorded beside the storage: a release that stops sweeps exactly the run dirs its staging records
  # (proof-sweep.sh), never another test's by its name.
  echo "$run" > "$root.run-dir"
  # The storage comes from storage.conf alone: any of --root, --runroot or --storage-driver on the command line drops
  # its driver options, `additionalimagestores` among them (measured on podman 5.7: `info` shows GraphOptions {} and
  # the store's images are pulled from a registry instead), so the instance would never see the image store.
  echo "env CONTAINERS_CONF=$root.containers.conf CONTAINERS_STORAGE_CONF=$root.storage.conf REGISTRY_AUTH_FILE=$root.auth.json podman --tmpdir $run/tmp"
}

# The instance's run dir and config files, its storage kept (the image store's instance).
podman_instance_closed() {
  local name=$1 root=$2
  rm -rf "$(podman_instance_run "$name")" "$(podman_instance_run "$name").owner" "$root.containers.conf" "$root.storage.conf" "$root.auth.json" "$root.run-dir" 2> /dev/null || true
}

TEST_SWEEP=$(dirname "$(realpath "${BASH_SOURCE[0]}")")/proof-sweep.sh

# The instance gone whole, once its containers were removed through it: whatever still names its run dir or storage
# (a container whose removal failed, its conmon, the rootless netns' pasta and aardvark-dns) ended, their mounts
# unmounted and both dirs removed from inside the user namespace that wrote them (proof-sweep.sh), then its config
# files.
podman_instance_gone() {
  local name=$1 root=$2 rc=0
  bash "$TEST_SWEEP" "$(podman_instance_run "$name")" "$root" || rc=$?
  podman_instance_closed "$name" "$root"
  return $rc
}

# THE IMAGE STORE OPENS WITH ONE RUN ROOT. libpod keeps its database at `<static dir>/db.sql`, the store's own
# (podman v5.7.0 libpod/sqlite_state.go:59-63, :84), records the static dir, tmp dir, graph root, run root, graph driver
# and volume path the first instance opened it with, and refuses every later one whose own differ ("database %s %q
# does not match our %s %q", ValidateDBConfig, :308-437). So the instance that builds into the store is always the
# one named here, its run root and tmp dir the same paths every time; one writer at a time holds it (flock). A rig
# or smoke test never opens this database: each reads the store as an additional image store (containers/storage), and
# its own libpod database is in its own graph root.
TEST_STORE_INSTANCE=images

# The store's libpod database, when it records another instance's paths (a store first opened under a per-run name,
# before TEST_STORE_INSTANCE), goes: it holds no image (those are containers/storage's, beside it) and, the builds'
# containers each removed as their build ends, no container either, which is checked first.
test_store_database() {
  # The instance's static dir is the store itself (podman_instance), so its database is the store's own db.sql.
  local db="$TEST_STORE/db.sql" run
  [[ -f $db ]] || return 0
  run=$(podman_instance_run "$TEST_STORE_INSTANCE")
  bun -e '
    import { Database } from "bun:sqlite";
    const [db, runRoot, tmpDir] = process.argv.slice(-3);
    const handle = new Database(db, { readonly: true });
    const config = handle.query("SELECT RunRoot, TmpDir FROM DBConfig").get();
    const containers = handle.query("SELECT count(*) AS n FROM ContainerConfig").get().n;
    if (!config || (config.RunRoot === runRoot && config.TmpDir === tmpDir)) process.exit(0);
    if (containers > 0) {
      console.error(`${db} records the run root ${config.RunRoot} and ${containers} container(s): it is not reset; remove the store to rebuild it`);
      process.exit(2);
    }
    console.error(`${db} records the run root ${config.RunRoot} and tmp dir ${config.TmpDir}, not ${runRoot} and ${tmpDir}: it is reset (no container in it; the images stay)`);
    process.exit(1);
  ' "$db" "$run/run" "$run/tmp"
  case $? in
    0) return 0 ;;
    1) rm -f "$db" "$db-wal" "$db-shm" ;;
    *) return 1 ;;
  esac
}

# test_image_tag CONTEXT NAME: the tag the image of CONTEXT/NAME.Containerfile carries in the image store, named by its
# recipe and the base image's id. The one rule an image's tag comes from: test_images builds under it, and
# test-cache-prune.sh keeps the images it names for the tree's recipes (each test's `--tags-only`).
test_image_tag() {
  echo "localhost/cawco-test-$2:$(cat "$1/$2.Containerfile" <(echo "$BASE_IMAGE_ID") | sha256sum | cut -c1-16)"
}

# test_superseded_images CURRENT...: of the image names on stdin (`REPOSITORY:TAG`, one a line), the test images
# (`localhost/cawco-test-*`) no recipe of this tree names, its CURRENT tags (test_image_tag), and that are not the
# base image every recipe builds FROM.
test_superseded_images() {
  local name keep
  while IFS= read -r name; do
    [[ $name == localhost/cawco-test-* && $name != "$BASE_LOCAL" ]] || continue
    keep=
    for current in "$@"; do [[ $name == "$current" ]] && keep=1; done
    [[ -n $keep ]] || echo "$name"
  done
}

# test_images CONTEXT NAME...: each image whose recipe is CONTEXT/NAME.Containerfile, in the image store, built
# there unless it is already; prints `NAME=TAG` for each.
test_images() {
  local context=$1
  shift
  mkdir -p "$TEST_CACHE"
  (
    flock 8
    local p name tag
    test_store_database >&2 || exit 1
    p=$(podman_instance "$TEST_STORE_INSTANCE" "$TEST_STORE")
    trap 'podman_instance_closed "$TEST_STORE_INSTANCE" "$TEST_STORE"' EXIT
    $p image exists "$BASE_LOCAL" || seed_base_image "$context/base-image.tar" $p >&2 || exit 1
    for name in "$@"; do
      tag=$(test_image_tag "$context" "$name")
      $p image exists "$tag" || $p build --pull=never -t "$tag" -f "$context/$name.Containerfile" "$context" >&2 || exit 1
      echo "$name=$tag"
    done
  ) 8> "$TEST_CACHE/images.lock"
}
