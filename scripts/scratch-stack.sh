#!/bin/bash
# A scratch CawCo stack on the realistic fixture database, never the live hub.
# Runs on Linux and macOS (bash 3.2, BSD date).
# Usage: scratch-stack.sh <checkout> <scratch dir> <dashboard port> [host]
#   SCRATCH_MACHINE_TURNS=<n>: a machine joins the hub (scratch-machine.ts),
#   the real agent holding one conversation of <n> turns, which the newest
#   fixture session is pointed at, so it opens; the fixture's own sessions sit
#   on machines that are not there. `bun scripts/scratch-machine.ts append
#   <scratch dir>/machine <n>` adds turns to it while a page watches or not.
#   From inside a workspace, SCRATCH_MACHINE_TURNS is also how a stage runs:
#   the machine starts design graphs, component previews and served apps there,
#   its stages held by the workspace's own boundary (core outer-workspace.ts);
#   a session of an agent can't start there, with no harness signed in.
#   SCRATCH_ASKS=<sets>, with SCRATCH_MACHINE_TURNS: on that machine, <sets>
#   sets of conversations alike, with a permission, questions, picks and an
#   away note waiting on their composers (scratch-asks.ts), to answer on a
#   phone or a desk; started again, the stack holds them all unanswered.
#   <checkout>: a clone at the commit to serve, with `bun install` run; its
#   dashboard is built where its build is missing or older than a source it is
#   built from, and served as built otherwise. The hub listens on <port>+1 on
#   127.0.0.1; the dashboard (vite preview of the build) on <port> at <host>
#   (default 0.0.0.0, so the tailnet and a Simulator reach it). Ctrl-C, or a
#   TERM to this script, stops both, and every process any run of <scratch
#   dir> started; a start first ends what an earlier run left running.
set -euo pipefail
repo=$(cd "$1" && pwd) dir=$2 port=$3 host=${4:-0.0.0.0}
hub_port=$((port + 1))
[ -z "${SCRATCH_ASKS:-}" ] || : "${SCRATCH_MACHINE_TURNS:?SCRATCH_ASKS puts its conversations on the scratch machine}"
mkdir -p "$dir/home"
dir=$(cd "$dir" && pwd)
# Each process starts from an empty environment: a session's own (its
# CAWCO_HUB_URL and credential, XDG_DATA_HOME and XDG_CONFIG_HOME) would point
# the scratch hub at the machine's real data and config. SCRATCH_STACK_DIR
# marks every process of this stack, and what each starts inherits it (the
# machine hands it to its agent), so `end_marked` finds them wherever they went.
# Its sockets stand in a runtime dir of its own, never the user's: a delegate's
# boundary holds /run/user read-only, and there the preview server never stood.
mkdir -p "$dir/run" && chmod 700 "$dir/run"
clean=(env -i XDG_RUNTIME_DIR="$dir/run" PATH="$PATH" HOME="$dir/home" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-en_US.UTF-8}" SCRATCH_STACK_DIR="$dir")
# Ends every process any run of this scratch dir started that still runs
# (scratch-machine.ts `end`): run as the stack starts, for what an earlier
# run killed outright left (a sessiond its machine had detached, reparented
# to init when a KILL took the machine before its sweep), and as it stops,
# for anything that left its parent. Run with this script's environment, so
# the sweep carries no mark of its own.
end_marked() {
  (cd "$repo" && bun scripts/scratch-machine.ts end "$dir") || true
}
first= hub_pid= preview_server_pid= machine_pid= asks_pid= preview_pid=
# Stops what this script started, by their pids (never `kill 0`, which
# signals the whole process group of whoever ran it), then whatever of the
# stack's is left. The machine ends everything its agent started (its
# sessiond, a workspace's view, a served preview) before it exits
# (scratch-machine.ts `sweep`), so the wait holds until they are gone. One
# already gone (the preview ends when its build is replaced) is no error:
# under `set -e` it ended this at the first, the hub and the machine running.
# The preview runs in a process group of its own (`set -m`): bunx starts vite
# under a node of its own, which a signal to bunx alone left running.
stop() {
  [ -z "$preview_pid" ] || kill -TERM -- "-$preview_pid" 2>/dev/null || true
  [ -z "$machine_pid" ] || kill -TERM "$machine_pid" 2>/dev/null || true
  for pid in $first $asks_pid $hub_pid $preview_server_pid; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  end_marked
}
# Set before anything starts: a TERM or Ctrl-C while the stack is still
# coming up (the first hub's migrations take seconds) ended this script
# outright, its trap not yet set, and the first hub ran on with no one to
# stop it. A signal exits, and the exit stops.
trap stop EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
end_marked
# A fresh database each start: a write-ahead log left by an earlier run, read
# against a new copy, is a corrupt database (SQLITE_CORRUPT, orphan index).
rm -f "$dir/hub.db" "$dir/hub.db-wal" "$dir/hub.db-shm" "$dir/hub.db.lock"
gunzip -c "$repo/packages/hub/fixtures/realistic-db.sqlite.gz" > "$dir/hub.db"
# The fixtures' hub key (packages/hub/scripts/hub-in-process.ts writeFixtureKey).
python3 -c "import hashlib,sys;open(sys.argv[1],'wb').write(hashlib.sha256(b'cawco fixture hub key').digest())" "$dir/secrets.key"
# The hub refuses a key others can read ("make it 0600"), and answers a
# preview's tab with that refusal.
chmod 600 "$dir/secrets.key"
# With a machine, the hub is told it is the one it runs on (scratch-machine.ts
# `MACHINE`), as it is: a design folder's stage runs on the hub's machine alone.
hub() {
  cd "$repo/packages/hub" &&
    exec "${clean[@]}" ${SCRATCH_MACHINE_TURNS:+CAWCO_MACHINE_ID=scratch-machine} CAWCO_NO_MDNS=1 CAWCO_DB_PATH="$dir/hub.db" \
      CAWCO_HUB_PORT=$hub_port CAWCO_PREVIEW_PORTS=$((port + 200))-$((port + 250)) CAWCO_DASHBOARD_PORT=$port HOST=127.0.0.1 \
      bun src/index.ts >> "$dir/hub.log" 2>&1
}
# The preview origins are held by a process of their own (`cawco preview`,
# hub preview-server), which the hub hands ports to: without it a preview's
# port answers nothing. Same environment as the hub.
preview_server() {
  cd "$repo/packages/cli" &&
    exec "${clean[@]}" CAWCO_NO_MDNS=1 CAWCO_DB_PATH="$dir/hub.db" \
      CAWCO_HUB_PORT=$hub_port CAWCO_PREVIEW_PORTS=$((port + 200))-$((port + 250)) CAWCO_DASHBOARD_PORT=$port HOST=127.0.0.1 \
      bun src/cli.ts preview >> "$dir/preview-server.log" 2>&1
}
# Whether a source the dashboard is built from is newer than its build, or
# there is none. The hub runs from source: beside an older build it may speak
# a newer wire (core stream.ts `WIRE_PROTOCOL`), and every page then says it
# has stopped updating. A rebase or a pull writes each file it changes.
outdated() {
  [ ! -e build/index.js ] ||
    [ -n "$(find src static scripts vite.config.ts package.json ../../packages/*/src ../../packages/*/package.json ../../bun.lock -type f -newer build/index.js -print -quit)" ]
}
# The dashboard's build served, made first where it is out of date. A
# preview's `serve` has a minute to answer on its port, which a build
# outlasts, so a page that loads itself again holds the port meanwhile: a 200,
# since a preview whose page answers an error is not taken for one.
dashboard() {
  cd "$repo/apps/dashboard"
  if outdated; then
    "${clean[@]}" bun -e 'Bun.serve({
      hostname: process.argv[2], port: Number(process.argv[1]),
      fetch: () => new Response("<!doctype html><meta http-equiv=refresh content=5><title>Building</title><p>Building the dashboard. This page opens it once it stands.</p>",
        { headers: { "content-type": "text/html" } }) })' "$port" "$host" &
    local meanwhile=$!
    "${clean[@]}" bun run build >> "$dir/build.log" 2>&1
    kill "$meanwhile"
    wait "$meanwhile" 2>/dev/null || true
  fi
  exec "${clean[@]}" CAWCO_DEV_HUB_URL=http://127.0.0.1:$hub_port bunx vite preview --port "$port" --strictPort --host "$host"
}
# Started ahead of the hub, which it needs only once a page is opened: a page
# opened before the hub is up says it is reconnecting, then draws.
set -m
dashboard &
preview_pid=$!
set +m
# A first start runs the migrations over the fixture, so the rows below are
# edited in the schema this hub reads. The hub answers /health before its
# migrations have all run, so the wait is for the column the edit writes.
hub & first=$!
until curl -s -o /dev/null "http://127.0.0.1:$hub_port/health" &&
  sqlite3 "$dir/hub.db" "select 1 from pragma_table_info('instances') where name = 'wrote_at'" | grep -q 1; do
  sleep 1
done
# The fixture's sessions moved to now, six of them written to and asleep, so
# the board lists them, while the first hub still runs, so its writes are
# waited for. Milliseconds from python: BSD date has no %N.
now=$(python3 -c 'import time;print(int(time.time()*1000))')
shift_ms=$((now - $(sqlite3 "$dir/hub.db" 'select max(updated_at) from instances') - 60000))
sqlite3 -cmd ".timeout 5000" "$dir/hub.db" "update instances set updated_at=updated_at+$shift_ms, created_at=created_at+$shift_ms;
  update instances set wrote_at=updated_at, status='sleeping' where id in (select id from instances where parent_instance_id is null order by updated_at desc limit 6);"
if [ -n "${SCRATCH_MACHINE_TURNS:-}" ]; then
  read -r machine session cwd < <(cd "$repo" && bun scripts/scratch-machine.ts seed "$dir/machine" "$SCRATCH_MACHINE_TURNS")
  sqlite3 -cmd ".timeout 5000" "$dir/hub.db" "update instances set machine_id='$machine', session_id='$session', cwd='$cwd', title='the long conversation', status='sleeping'
    where id = (select id from instances where parent_instance_id is null order by updated_at desc limit 1);"
fi
if [ -n "${SCRATCH_ASKS:-}" ]; then
  (cd "$repo" && bun scripts/scratch-asks.ts seed "$dir/hub.db" "$hub_port" "$dir/machine" "$machine" "$session" "$cwd" "$SCRATCH_ASKS")
fi
kill "$first"
wait "$first" 2>/dev/null || true
first=
if [ -n "${SCRATCH_ASKS:-}" ]; then
  (cd "$repo" && bun scripts/scratch-asks.ts asks "$dir/hub.db" "$SCRATCH_ASKS")
fi
hub & hub_pid=$!
preview_server & preview_server_pid=$!
if [ -n "${SCRATCH_MACHINE_TURNS:-}" ]; then
  # The machine alone keeps what a session's boundary reaches the network by (scratch-machine.ts `WAY_OUT`):
  # it installs a workspace's packages. Outside a boundary none of these is set.
  way_out=()
  for name in HTTPS_PROXY HTTP_PROXY NO_PROXY BUN_INSTALL_CACHE_DIR; do
    if [ -n "${!name:-}" ]; then way_out+=("$name=${!name}"); fi
  done
  (cd "$repo" && exec "${clean[@]}" ${way_out[@]+"${way_out[@]}"} bun scripts/scratch-machine.ts run "$dir/machine" "$hub_port" >> "$dir/machine.log" 2>&1) &
  machine_pid=$!
fi
if [ -n "${SCRATCH_ASKS:-}" ]; then
  (cd "$repo" && exec "${clean[@]}" bun scripts/scratch-asks.ts play "$dir/hub.db" "$hub_port" "$dir/machine" "$SCRATCH_ASKS" >> "$dir/asks.log" 2>&1) &
  asks_pid=$!
fi
wait $preview_pid || true
