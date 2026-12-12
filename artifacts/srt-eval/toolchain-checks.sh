#!/bin/bash
# Version-managed tools inside a real workspace boundary: every row runs
# through the workspace's own executor ($state/exec), with the environment
# every workspace command gets (boundary/exec.ts `commandEnv`: its own XDG
# homes, the stores' and version managers' pins), never bare srt with the
# host's environment, whose XDG homes hide what a workspace breaks on.
#
#   bash artifacts/srt-eval/toolchain-checks.sh SOURCE_REPO
#
# Run it from a checkout of the build under test, on Linux or macOS, OUTSIDE
# any workspace boundary (a rig needs user namespaces on Linux, and Seatbelt
# does not nest on macOS), as the person whose shell it compares against:
# what that shell resolves in the clone is what each row expects inside.
# SOURCE_REPO is a git repository to cut the workspace from. It starts its
# own sessiond on a scratch socket, creates one workspace through the
# product code (rig-workspace.ts), and archives it at the end.
#
# The agent's PATH it runs with (the service's, from which the stores are
# found) puts mise's shims ahead of ~/.bun/bin, so a real bun there cannot
# answer for the shim; set AGENT_PATH to run with another. On Linux it also
# puts two PATH dirs reached through links under home on that PATH
# (~/.probe/current/bin, a link in a hidden dir; ~/.probe-out/bin, a link out
# of home to /usr), made for the run and removed after it.
#
# Each row prints PASS or FAIL; the script exits 1 when any FAILs. It never
# prints a value of the host's mise [env], only its names.
set -u
source_repo=$1
here=$(cd "$(dirname "$0")" && pwd)
checkout=$(cd "$here/../.." && pwd)
linux=; [ "$(uname)" = Linux ] && linux=1
mise_data=$(mise doctor --json 2>/dev/null | perl -MJSON::PP -0777 -ne 'print decode_json($_)->{dirs}{data} // ""')
mise_data=${mise_data:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}
probe_dirs=
if [ -n "$linux" ]; then
  [ -e "$HOME/.probe" ] || [ -e "$HOME/.probe-out" ] && { echo "~/.probe or ~/.probe-out is already there: move it aside first"; exit 64; }
  mkdir -p "$HOME/.probe/v1/bin"
  ln -s v1 "$HOME/.probe/current"
  ln -s /usr "$HOME/.probe-out"
  probe_dirs="$HOME/.probe/current/bin:$HOME/.probe-out/bin:"
fi
# The probe dirs go last: ~/.probe-out/bin is /usr/bin, which ahead of the
# shims would answer for node with the system's.
export PATH=${AGENT_PATH:-$mise_data/shims:$HOME/.bun/bin:$HOME/.local/bin:$PATH:${probe_dirs%:}}
unset GH_TOKEN GITHUB_TOKEN
scratch=$(mktemp -d)
export CAWCO_SESSIOND_ENDPOINT=$scratch/sessiond.sock
fail=0
works() { printf '%-60s %s\n' "$1" "$2"; [ "${2%% *}" = FAIL ] && fail=$((fail + 1)); return 0; }
step() { printf '\n== %s\n' "$1"; }
rig= sessiond=
# Whichever way the run ends (a failed row, set -u, Ctrl-C), the rig and its
# sessiond end with it: neither is left running after the script.
cleanup() {
  [ -n "$rig" ] && kill "$rig" 2>/dev/null && wait "$rig" 2>/dev/null
  [ -n "$sessiond" ] && kill "$sessiond" 2>/dev/null
  [ -n "$linux" ] && rm -rf "$HOME/.probe" "$HOME/.probe-out"
  rm -rf "$scratch"
}
trap cleanup EXIT

(cd "$checkout" && exec bun packages/cli/src/cli.ts sessiond > "$scratch/sessiond.log" 2>&1) &
sessiond=$!
for _ in $(seq 100); do [ -S "$CAWCO_SESSIOND_ENDPOINT" ] && break; sleep 0.1; done
id=$(uuidgen | tr 'A-Z' 'a-z')
(cd "$checkout" && exec bun artifacts/srt-eval/rig-workspace.ts create "$source_repo" "$id") > "$scratch/rig.out" 2> "$scratch/rig.log" &
rig=$!
until grep -q '^{' "$scratch/rig.out" || ! kill -0 "$rig" 2>/dev/null; do sleep 0.2; done
clone=$(grep -m1 '^{' "$scratch/rig.out" | sed -n 's/.*"path":"\([^"]*\)".*/\1/p')
if [ ! -d "$clone" ]; then
  echo "the workspace did not start (no clone in the rig's JSON line):"; sed 's/^/    /' "$scratch/rig.out" "$scratch/rig.log"
  kill "$rig" 2>/dev/null; kill "$sessiond"; exit 1
fi
state=$HOME/.cawco/workspaces/$id
echo "workspace $id: $clone (rig pid $rig)"
# A command through the workspace's executor, from the clone, with the agent's PATH as its caller's.
r() { (cd "$clone" && "$state/exec" "$1"); }
# What the person's shell runs for the same command in the clone.
host() { (cd "$clone" && bash -c "$1"); }

step "the stores the workspace reaches (its record)"
perl -MJSON::PP -0777 -ne 'printf "    %-12s %s%s\n", $_->{name}, $_->{at}, ($_->{at} eq $_->{host} ? "" : "  (clone of $_->{host})") for @{decode_json($_)->{stores}}' "$state/stores.json" 2>/dev/null || echo "    (no record)"

step "what a command inside runs with"
r 'env | grep -E "^(XDG_(CONFIG|DATA|STATE)_HOME|MISE_[A-Z_]+|UV_PYTHON_INSTALL_DIR|[A-Z]+_ROOT|[A-Z]+_HOME|SDKMAN_DIR|MAMBA_ROOT_PREFIX)=" | sort | sed "s/^/    /"'
echo "    PATH: $(r 'printf %s "$PATH"')"

step "mise resolves what the person's shell resolves"
for tool in node bun; do
  want=$(host "$tool --version" 2>&1 | tail -1)
  got=$(r "$tool --version" 2>&1 | tail -1)
  [ -n "$want" ] && [ "$got" = "$want" ] && works "$tool --version" "PASS ($got)" || works "$tool --version" "FAIL (inside: ${got:-nothing}; the shell: ${want:-nothing})"
done
first=$(r 'type -P bun')
case $first in
  "$mise_data"/shims/*) works "bun is mise's shim, first on the PATH" "PASS ($first)" ;;
  *) works "bun is mise's shim, first on the PATH" "FAIL ($first)" ;;
esac
r 'MISE_VERBOSE=1 bun --version' > "$scratch/bun.out" 2>&1
grep -qi mise "$scratch/bun.out" && works "MISE_VERBOSE=1 bun --version runs through mise" PASS || works "MISE_VERBOSE=1 bun --version runs through mise" FAIL
sed 's/^/    /' "$scratch/bun.out" | tail -8

step "a pin the host lacks installs into the workspace's own store"
pin=
for major in 18 20 22 24 25; do
  ls -d "$mise_data/installs/node/$major".* >/dev/null 2>&1 || { pin=$major; break; }
done
if [ -z "$pin" ]; then
  works "node pinned to a major the host lacks" "FAIL (the host has every major tried)"
else
  r "mkdir -p .toolchain-check && cd .toolchain-check && printf '[tools]\\nnode = \"$pin\"\\n' > mise.toml && mise install node >/dev/null 2>&1; node --version; mise where node" > "$scratch/pin.out" 2>&1
  got=$(sed -n 1p "$scratch/pin.out")
  where=$(sed -n 2p "$scratch/pin.out")
  case $got in v"$pin".*) works "node $pin in a project pinning it" "PASS ($got)" ;; *) works "node $pin in a project pinning it" "FAIL ($got)" ;; esac
  case $where in "$HOME/.cawco/tmp/"*) works "installed in the workspace's data home" "PASS ($where)" ;; *) works "installed in the workspace's data home" "FAIL (${where:-nowhere})" ;; esac
  ls -d "$mise_data/installs/node/$pin".* >/dev/null 2>&1 && works "the host's mise installs untouched" "FAIL (node $pin is there now)" || works "the host's mise installs untouched" PASS
fi

step "uv installs a Python the host lacks"
py=
for minor in 9 10 11 12 13 14; do
  uv python list --only-installed 2>/dev/null | grep -q "cpython-3\.$minor\." || { py=3.$minor; break; }
done
if [ -z "$py" ]; then
  works "uv python install of a version the host lacks" "FAIL (the host has every version tried)"
else
  # Found and run inside: on Linux the install lands in the store's overlay,
  # which the host never sees at that path.
  r "uv python install $py 2>&1 | tail -3; \"\$(uv python find $py)\" --version" > "$scratch/uv.out" 2>&1
  found=$(tail -1 "$scratch/uv.out")
  case $found in "Python $py".*) true ;; *) false ;; esac && works "uv python install $py" "PASS ($found)" || { works "uv python install $py" FAIL; sed 's/^/    /' "$scratch/uv.out"; }
  uv python list --only-installed 2>/dev/null | grep -q "cpython-3\.${py#3.}\." && works "the host's Pythons untouched" "FAIL (3.${py#3.} is there now)" || works "the host's Pythons untouched" PASS
fi

step "no value of the host's mise [env] inside"
r 'env' > "$scratch/inside.env" 2>/dev/null
# Each [env] key of the TOML config files mise reads under home, and its value as mise renders it at home.
(cd "$HOME" && mise env -J 2>/dev/null) > "$scratch/host-env.json"
(cd "$HOME" && mise config ls --json 2>/dev/null) | bun -e '
  const files = (await Bun.stdin.json()).map((f) => f.path).filter((p) => p.startsWith(process.env.HOME + "/") && p.endsWith(".toml"));
  const keys = new Set();
  for (const file of files) {
    try { for (const key of Object.keys(Bun.TOML.parse(await Bun.file(file).text()).env ?? {})) if (!key.startsWith("_")) keys.add(key); } catch {}
  }
  const host = await Bun.file(process.argv[1]).json();
  const inside = new Set((await Bun.file(process.argv[2]).text()).split("\n"));
  if (keys.size === 0) console.log("NONE");
  for (const key of keys) console.log(key, host[key] !== undefined && inside.has(`${key}=${host[key]}`) ? "PRESENT" : "ABSENT");
' "$scratch/host-env.json" "$scratch/inside.env" > "$scratch/env.rows"
while read -r key seen; do
  [ "$key" = NONE ] && { works "the host's mise config has no [env] to check" PASS; break; }
  [ "$seen" = ABSENT ] && works "\$$key of the host's mise [env]" "PASS (absent)" || works "\$$key of the host's mise [env]" "FAIL (its host value is inside)"
done < "$scratch/env.rows"

step "each PATH dir under home, as the PATH spells it"
for dir in $(printf '%s' "$PATH" | tr ':' '\n' | grep "^$HOME/"); do
  r "[ -d '$dir' ]" && works "$dir" "PASS (there)" || works "$dir" "FAIL (absent inside)"
done
if [ -n "$linux" ]; then
  r "ls -d $HOME/.probe/v1/bin" >/dev/null 2>&1 && works "~/.probe/v1/bin, the real path" PASS || works "~/.probe/v1/bin, the real path" FAIL
fi

r 'rm -rf .toolchain-check'
step "archive"
kill "$rig" 2>/dev/null; wait "$rig" 2>/dev/null
(cd "$checkout" && bun artifacts/srt-eval/rig-workspace.ts archive "$id" "$clone")
kill "$sessiond" 2>/dev/null
if [ "$fail" -ne 0 ]; then echo "the rig's output (its last lines):"; cat "$scratch/rig.out" "$scratch/rig.log" | tail -30 | sed 's/^/    /'; fi
echo
[ "$fail" -eq 0 ] && echo "every row PASS" || echo "$fail row(s) FAIL"
exit $((fail > 0))
