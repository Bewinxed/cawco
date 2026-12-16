#!/bin/bash
# A scratch CawCo stack on the realistic fixture database, never the live hub.
# Runs on Linux and macOS (bash 3.2, BSD date).
# Usage: scratch-stack.sh <checkout> <scratch dir> <dashboard port> [host]
#   SCRATCH_MACHINE_TURNS=<n>: a machine joins the hub (scratch-machine.ts),
#   the real agent holding one conversation of <n> turns, which the newest
#   fixture session is pointed at, so it opens; the fixture's own sessions sit
#   on machines that are not there. `bun scripts/scratch-machine.ts append
#   <scratch dir>/machine <n>` adds turns to it while a page watches or not.
#   <checkout>: a clone at the commit to serve, with `bun install` run and
#   `bun run build` run in apps/dashboard. The hub listens on <port>+1 on
#   127.0.0.1; the dashboard (vite preview of the build) on <port> at <host>
#   (default 0.0.0.0, so the tailnet and a Simulator reach it). Ctrl-C, or a
#   TERM to this script, stops both.
set -euo pipefail
# The physical path: macOS links /tmp to /private/tmp, and a checkout served by
# the link has SvelteKit's client import its components by a path Vite can't
# resolve, so the page never hydrates.
repo=$(cd "$1" && pwd -P) dir=$2 port=$3 host=${4:-0.0.0.0}
hub_port=$((port + 1))
mkdir -p "$dir/home"
dir=$(cd "$dir" && pwd -P)
# A fresh database each start: a write-ahead log left by an earlier run, read
# against a new copy, is a corrupt database (SQLITE_CORRUPT, orphan index).
rm -f "$dir/hub.db" "$dir/hub.db-wal" "$dir/hub.db-shm" "$dir/hub.db.lock"
gunzip -c "$repo/packages/hub/fixtures/realistic-db.sqlite.gz" > "$dir/hub.db"
# Each process starts from an empty environment: a session's own (its
# CAWCO_HUB_URL and credential, XDG_DATA_HOME and XDG_CONFIG_HOME) would point
# the scratch hub at the machine's real data and config.
clean=(env -i PATH="$PATH" HOME="$dir/home" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-en_US.UTF-8}")
# The fixtures' hub key (packages/hub/scripts/hub-in-process.ts writeFixtureKey).
python3 -c "import hashlib,sys;open(sys.argv[1],'wb').write(hashlib.sha256(b'cawco fixture hub key').digest())" "$dir/secrets.key"
# The hub refuses a key others can read ("make it 0600"), and answers a
# preview's tab with that refusal.
chmod 600 "$dir/secrets.key"
hub() {
  cd "$repo/packages/hub" &&
    exec "${clean[@]}" CAWCO_NO_MDNS=1 CAWCO_DB_PATH="$dir/hub.db" \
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
# A first start runs the migrations over the fixture, so the rows below are
# edited in the schema this hub reads. The hub answers /health before its
# migrations have all run, so the wait is for the column the edit writes.
hub & first=$!
until curl -s -o /dev/null "http://127.0.0.1:$hub_port/health" &&
  sqlite3 "$dir/hub.db" "select 1 from pragma_table_info('instances') where name = 'wrote_at'" | grep -q 1; do
  sleep 1
done
kill "$first"
wait "$first" 2>/dev/null || true
# The fixture's sessions moved to now, six of them written to and asleep, so
# the board lists them. Milliseconds from python: BSD date has no %N.
now=$(python3 -c 'import time;print(int(time.time()*1000))')
shift_ms=$((now - $(sqlite3 "$dir/hub.db" 'select max(updated_at) from instances') - 60000))
sqlite3 "$dir/hub.db" "update instances set updated_at=updated_at+$shift_ms, created_at=created_at+$shift_ms;
  update instances set wrote_at=updated_at, status='sleeping' where id in (select id from instances where parent_instance_id is null order by updated_at desc limit 6);"
machine_pid=
if [ -n "${SCRATCH_MACHINE_TURNS:-}" ]; then
  read -r machine session cwd < <(cd "$repo" && bun scripts/scratch-machine.ts seed "$dir/machine" "$SCRATCH_MACHINE_TURNS")
  sqlite3 "$dir/hub.db" "update instances set machine_id='$machine', session_id='$session', cwd='$cwd', title='the long conversation', status='sleeping'
    where id = (select id from instances where parent_instance_id is null order by updated_at desc limit 1);"
fi
hub & hub_pid=$!
# macOS keeps every CawCo socket in one folder per user whatever HOME says
# (core paths/roots.ts `darwinSocketRoot`), so beside a running preview server
# this one would take its socket: then the stack runs without its own.
preview_server_pid=
if [ "$(uname)" = Darwin ] && python3 -c "import socket,sys;s=socket.socket(socket.AF_UNIX);s.settimeout(1);s.connect(sys.argv[1])" "/private/tmp/cawco-$(id -u)/preview.sock" 2>/dev/null; then
  echo "scratch-stack.sh: a preview server already answers on this Mac; the stack runs without its own, so its previews won't open" >&2
else
  preview_server & preview_server_pid=$!
fi
# Stops the hub and the preview this script started, by their pids (never
# `kill 0`, which signals the whole process group of whoever ran it).
# The preview runs in a process group of its own (`set -m`): bunx starts vite
# under a node of its own, which a signal to bunx alone left running.
preview_pid=
# One already gone (the preview ends when its build is replaced) is no error:
# under `set -e` it ended this at the first, the hub and the machine running.
# The machine's agent starts its sessiond apart from itself, so that one goes
# by the socket it answers on, which no other stack's does.
stop() {
  [ -z "$preview_pid" ] || kill -TERM -- "-$preview_pid" 2>/dev/null || true
  [ -z "$machine_pid" ] || kill -TERM "$machine_pid" 2>/dev/null || true
  kill $hub_pid 2>/dev/null || true
  [ -z "$preview_server_pid" ] || kill $preview_server_pid 2>/dev/null || true
  wait 2>/dev/null || true
  local sessiond
  for sessiond in $(lsof -t "$dir/machine/home/.cawco/sessiond.sock" 2>/dev/null); do
    kill -TERM "$sessiond" 2>/dev/null || true
  done
}
trap stop EXIT INT TERM
if [ -n "${SCRATCH_MACHINE_TURNS:-}" ]; then
  (cd "$repo" && exec bun scripts/scratch-machine.ts run "$dir/machine" "$hub_port" >> "$dir/machine.log" 2>&1) &
  machine_pid=$!
fi
cd "$repo/apps/dashboard"
set -m
"${clean[@]}" CAWCO_DEV_HUB_URL=http://127.0.0.1:$hub_port bunx vite preview --port "$port" --strictPort --host "$host" &
preview_pid=$!
set +m
wait $preview_pid || true
