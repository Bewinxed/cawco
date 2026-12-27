/**
 * How many commits a workspace's clone holds that are nowhere else: one
 * reckoning, run by the machine's host git once the boundary is closed
 * (agent workspace.ts `holding`, what retires or holds a workspace) and by
 * the hub inside a live boundary (workspaces.ts `unlandedOf`, what a cold
 * follow-up and a stop say it holds).
 *
 * A commit counts when HEAD or a local branch has it and no remote-tracking
 * branch does (`git rev-list HEAD --branches --not --remotes`: landed work
 * was pushed, onto the base or to a branch of its own), past the commits
 * `landed` reaches (hub landing-run.ts `vouchLanded`), unless a commit on
 * `origin/<base>` that the clone does not have carries the same change
 * (`git patch-id --stable`, as `git cherry` matches them). On 2026-10-23
 * two workspaces whose landing failed at the gate's Mac step stayed held
 * with 1 and 2 commits after the same patches landed on main under other
 * hashes (1371cdb71, 08f67aee5, d8b6e00c8): `git cherry origin/main HEAD`
 * named every one present.
 *
 * Only the commits on `origin/<base>` touching a path one of the clone's own
 * commits touches are read (a change can only be the same when its paths
 * are): a clone cut weeks ago reads that much, never all of main since. None
 * from before the oldest of its own was written is read either: a change
 * lands after it is written, and a rebase keeps the day it was. Past
 * {@link FILTERED_PATHS} paths every commit since then is read, as asking git
 * for that many costs more than the changes themselves: on 2026-12-27 a
 * clone from before its repository's history was rewritten held 10861
 * commits of its own over 21036 paths, and one count took over 7 minutes of
 * a core; read whole, 11515 changes took 46 s. A
 * merge or an empty commit has no patch id and always counts, and so does a
 * commit whose change landed altered (a conflict resolved on the way):
 * those are the parent's to decide.
 *
 * The remote-tracking branches are only as new as the clone's last fetch of
 * them: each caller fetches every branch of `origin` first
 * ({@link FETCH_ORIGIN_BRANCHES}). On 2026-12-07 and 2026-12-08 workspaces
 * 9844a259, 6163d4ce, 637db9e0, 446aea5d and 1a86929a were held with 192
 * to 202 "commits on no remote", every one on origin's cawco/design-line,
 * which their clones, cut with only the base fetched, had never fetched.
 */
import { shellQuote } from "./shell-quote";

/** The refspec that fetches every branch of `origin` into its remote-tracking refs, as a clone's default fetch does. */
export const FETCH_ORIGIN_BRANCHES = "+refs/heads/*:refs/remotes/origin/*";

/** A full commit id: what `landed` holds, never an option. */
export const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/u;

/**
 * How many paths git is asked to look for before every commit is read
 * instead. Over 2000 of CawCo's own commits: 200 paths took 1.6 s to find
 * and 1000 took 6.3 s, and reading all 2000 changes took 9.5 s.
 */
const FILTERED_PATHS = 500;

/** How far one machine's clock may stand from another's when a commit's day is compared: a day, in seconds. */
const CLOCKS_APART_S = 86_400;

/**
 * The shell steps, run in the clone after `SAFE_GIT_SHELL` (safe-git.ts:
 * every `git` in them is the safe one), that print the count of its own
 * commits on one line and nothing else, in a subshell of their own (so they
 * sit inside `$( … )` as they are); a git that fails ends them non-zero.
 * `base` is the branch the workspace lands on, read as `origin`'s
 * remote-tracking ref (none: no patch is matched).
 */
export const ownCommitsShell = (
  base: string | undefined,
  landed: readonly string[] = []
): string => {
  const bad = landed.find((sha) => !COMMIT.test(sha));
  if (bad !== undefined) {
    throw new Error(`"${bad}" is not a commit id`);
  }
  const upstream = base ? shellQuote(`refs/remotes/origin/${base}`) : "";
  const matched = upstream
    ? `if [ "$n" -gt 0 ] && git rev-parse -q --verify ${upstream} > /dev/null; then
  mine=$(printf '%s\\n' "$own" | git diff-tree --stdin --root -r -p --no-color | git patch-id --stable) || exit 1
  paths=$(printf '%s\\n' "$own" | git diff-tree --stdin --root -r --no-commit-id --name-only --no-renames | sort -u) || exit 1
  if [ -n "$mine" ] && [ -n "$paths" ]; then
    since=$(printf '%s\\n' "$own" | git log --stdin --no-walk --format=%at | sort -n | head -n 1) || exit 1
    [ "$(printf '%s\\n' "$paths" | wc -l)" -le ${FILTERED_PATHS} ] || paths=
    theirs=$({ if [ -n "$paths" ]; then echo --; printf '%s\\n' "$paths"; fi; } | git --literal-pathspecs rev-list --stdin --max-age="$((since - ${CLOCKS_APART_S}))" --no-merges --full-history ${upstream} --not HEAD --branches | git diff-tree --stdin --root -r -p --no-color | git patch-id --stable) || exit 1
    same=$({ printf '%s\\n' "$theirs"; echo ---; printf '%s\\n' "$mine"; } | awk '$0 == "---" { mine = 1; next } !mine { if ($1 != "") there[$1] = 1; next } ($1 in there) { n++ } END { print n + 0 }')
    n=$((n - same))
  fi
fi
`
    : "";
  return `(
own=$(git rev-list HEAD --branches --not --remotes ${landed.join(" ")}) || exit 1
n=$(printf '%s' "$own" | grep -c . || true)
${matched}echo "$n"
)`;
};
