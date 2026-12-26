#!/bin/bash
# Usage: proof-sweep.sh [--stale] [DIR...]
# Ends what a container test left behind under each DIR (a podman instance's run dir, its storage, a release's
# staging): every process whose command line names a path under DIR, with all it started (conmon and its container,
# pasta and aardvark-dns of the instance's rootless netns, a podman client), then every mount under DIR in podman's
# rootless mount namespace (a container's userdata/shm, the instance's rootless-netns), then DIR itself, removed from
# inside the user namespace that wrote its files. Each run dir a DIR records (`<storage>.run-dir`, podman-instance.sh)
# is swept with it: a release's staging names its own tests' instances exactly. --stale adds every `$XDG_RUNTIME_DIR/cawco-proof-<name>-<pid>` run
# dir whose owner is gone: the process that made it, whatever script it runs, by the pid and the start time in
# `<run dir>.owner` (podman-instance.sh). A dir with no such record is one of a checkout from before there was one, and its owner lives
# while its pid is a smoke-test or e2e-test script. One line per thing ended. Only processes and mounts that name one of these dirs are touched: no other podman container of the
# host is, and a live test's run dir is never taken with --stale.
set -euo pipefail
# `podman unshare` is the host's own podman's: a remote client has none (podman-instance.sh, THE HOST'S OWN PODMAN).
unset CONTAINER_HOST CONTAINER_CONNECTION
dirs=()
runtime=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
if [[ ${1:-} == --stale ]]; then
  shift
  shopt -s nullglob
  for run in "$runtime"/cawco-proof-*-*; do
    pid=${run##*-}
    [[ $pid =~ ^[0-9]+$ ]] || continue
    if [[ -f $run.owner ]]; then
      # podman-instance.sh `process_started`, which a release that runs this text alone has not.
      read -r pid started < "$run.owner" || continue
      now=
      { stat=$(< "/proc/$pid/stat"); } 2> /dev/null && read -ra stat <<< "${stat##*) }" && now=${stat[19]}
      [[ $now != "$started" ]] || continue
    elif [[ -r /proc/$pid/cmdline ]] && tr '\0' ' ' < "/proc/$pid/cmdline" 2> /dev/null | grep -qE 'smoke-test|e2e-test'; then
      continue
    fi
    dirs+=("$run")
  done
fi
for dir in "$@"; do
  [[ $dir = /* && $dir != / ]] || { echo "proof-sweep: $dir is not an absolute directory" >&2; exit 2; }
  dirs+=("${dir%/}")
done
# The run dirs a DIR records (podman-instance.sh writes `<storage>.run-dir` beside each instance's storage): a release's
# staging names its tests' instances by the exact run dir each wrote, so a stop sweeps those and no other test's.
for dir in "$@"; do
  [[ -d $dir ]] || continue
  while IFS= read -r -d '' record; do
    recorded=$(< "$record")
    # Only a test run dir itself: `cawco-proof-<name>` directly under the runtime dir.
    if [[ ${recorded%/*} == "$runtime" && ${recorded##*/} == cawco-proof-?* && ${recorded##*/} != *..* ]]; then
      dirs+=("$recorded")
    fi
  done < <(find "$dir" -maxdepth 4 -name '*.run-dir' -type f -print0 2> /dev/null)
done
(( ${#dirs[@]} > 0 )) || exit 0

# Every process naming a dir (an argument that is the dir or a path under it), and all of its descendants; never this
# sweep, what it runs (its command line, and ps and awk's here, name the dirs too) or what runs it.
procs=$(ps -eww -o pid=,ppid=,args= | awk -v self="$$" -v list="$(printf '%s\n' "${dirs[@]}")" '
  BEGIN { n = split(list, dir, "\n") }
  {
    pid = $1; ppid = $2; $1 = ""; $2 = ""; args = substr($0, 3)
    parent[pid] = ppid; cmd[pid] = args
    for (i = 1; i <= n; i++) {
      d = dir[i]
      if (index(" " args " ", " " d " ") || index(args, d "/")) { named[pid] = d; break }
    }
  }
  END {
    for (p = self; p in parent && p + 0 > 1; p = parent[p]) runsme[p] = 1
    for (pid in cmd) {
      if (pid in runsme) continue
      by = ""; under_self = 0
      for (p = pid; p in parent && p + 0 > 1; p = parent[p]) {
        if (p == self) under_self = 1
        if (by == "" && (p in named)) by = named[p]
      }
      if (by != "" && !under_self) print pid "\t" by "\t" substr(cmd[pid], 1, 160)
    }
  }')
if [[ -n $procs ]]; then
  pids=()
  while IFS=$'\t' read -r pid dir args; do
    echo "proof-sweep: ended pid $pid ($args), named by $dir"
    pids+=("$pid")
  done <<< "$procs"
  # In the user namespace: a container's processes run as mapped ids the host user cannot signal from outside it.
  podman unshare kill -KILL "${pids[@]}" 2> /dev/null || true
  for _ in $(seq 100); do
    left=$(ps -o pid=,stat= -p "$(IFS=,; echo "${pids[*]}")" 2> /dev/null | awk '$2 !~ /^Z/ { print $1 }' || true)
    [[ -n $left ]] || break
    sleep 0.1
  done
  [[ -z $left ]] || { echo "proof-sweep: still running after SIGKILL: $left" >&2; exit 1; }
fi

existing=()
for dir in "${dirs[@]}"; do [[ -e $dir ]] && existing+=("$dir"); done
(( ${#existing[@]} > 0 )) || exit 0
# Mount points (field 5 of mountinfo) under a dir, deepest first, in podman's rootless mount namespace.
mounts=$(podman unshare cat /proc/self/mountinfo | awk -v list="$(printf '%s\n' "${existing[@]}")" '
  BEGIN { n = split(list, dir, "\n") }
  { for (i = 1; i <= n; i++) if ($5 == dir[i] || index($5, dir[i] "/") == 1) { print $5; break } }' | sort -r)
if [[ -n $mounts ]]; then
  mapfile -t points <<< "$mounts"
  podman unshare umount -l "${points[@]}"
  printf 'proof-sweep: unmounted %s\n' "${points[@]}"
fi
podman unshare rm -rf -- "${existing[@]}"
for dir in "${existing[@]}"; do
  [[ ${dir%/*} != "$runtime" ]] || rm -f -- "$dir.owner"
done
printf 'proof-sweep: removed %s\n' "${existing[@]}"
