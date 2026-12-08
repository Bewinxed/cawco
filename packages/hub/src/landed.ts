/**
 * What a project holds as its work has landed: the one read every reader of
 * "does this project have a design system" goes through (Caw's offer,
 * design-offers.ts).
 *
 * Where the truth is (Projects spec §5.7, "Where it lives": `design/` "at
 * the repository root in a project with a repository, … the hub folder's
 * `design/` only when the project has no repository"): a landing pushes a
 * workspace's commits to its checkout's `origin` and leaves the person's
 * checkout as it was (landing.ts; agent workspace.ts `hubBase`: "a plain
 * `git pull` there brings landed work in"), so that checkout's working tree
 * and its own branch stay behind until they pull. What the project has is
 * origin's default branch: each read fetches it into the checkout's
 * remote-tracking ref, which touches nothing the person works on, and reads
 * `design/` from that commit. A checkout with no
 * origin has nowhere else for work to land, so its own branch is what it
 * has; a place that is no git repository yet is a folder, read as one.
 *
 * Which of the two a place is, its machine says, by the one reading a
 * workspace's kind is chosen by ({@link CONTROL_REPO_ROOT}, agent
 * repo-top.ts): the top of its checkout, or that it is in no repository. A
 * place git does not read as a checkout (its config says bare, its `.git`
 * unreadable) is neither: it is not read at all, and the log names why. A
 * failing `git rev-parse --show-toplevel` in the read's own shell was taken
 * for a plain folder until 2026-11-10, so a checkout whose config said bare
 * was read as one, its live `design/` folder for its landed branch's.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CommandResult } from "@cawco/core/commands/controls";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { CONTROL_REPO_ROOT } from "@cawco/core/workspace/controls";
import { ElysiaStatus } from "elysia";
import type { DbShape } from "./db";
import type { MachineCall } from "./machine-answers";
import { projectRoot } from "./project-folder";

/**
 * What makes a place hold a design system: its manifest, the one test every
 * reader shares (design-system.ts `theirs`, the hub's write of it). A
 * `design/` folder alone is none: one holding notes and no manifest was
 * read as a system, and Caw's offer refused to build one there.
 */
const SYSTEM = "design/manifest.json";

/** A fetch of origin's default branch and a read of it; past this the machine is not going to answer. */
const READ_MS = 30_000;
const LAST_NEWLINE = /\n$/u;

export interface LandedDeps {
  /** Runs a machine-scoped daemon function; throws the machine's own words. */
  call: MachineCall;
  db: Pick<DbShape, "project">;
  online: (machineId: string) => boolean;
  run: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number
  ) => Promise<CommandResult>;
}

/** A checkout's default branch as it has landed: whether it holds a design system. */
interface Landed {
  design: boolean;
}

/**
 * The read of a checkout, run at its top: the branch, then `yes` or `no`
 * for a design system on it ({@link SYSTEM}). awk, not sed's `\t`, reads
 * `ls-remote`: BSD sed on a Mac has no `\t`.
 */
const READ_CHECKOUT = `${SAFE_GIT_SHELL}if git remote get-url origin >/dev/null 2>&1; then
  b=$(git ls-remote --symref origin HEAD | awk '$1 == "ref:" && $3 == "HEAD" { sub("^refs/heads/", "", $2); print $2 }')
  [ -n "$b" ] || { echo "origin names no default branch" >&2; exit 3; }
  git fetch --quiet --no-tags origin "+refs/heads/$b:refs/remotes/origin/$b" || exit 4
  r="refs/remotes/origin/$b"
else
  b=$(git symbolic-ref --quiet --short HEAD) || { echo "on no branch" >&2; exit 3; }
  r="refs/heads/$b"
fi
printf '%s\\n' "$b"
if [ "$(git cat-file -t "$r:${SYSTEM}" 2>/dev/null)" = blob ]; then echo yes; else echo no; fi`;

/** The read of a place in no repository, run in it: no branch, then `yes` or `no` for a design system in it. */
const READ_FOLDER = `echo; if [ -f ${SYSTEM} ]; then echo yes; else echo no; fi`;

/** One checkout's landed branch, or undefined when it cannot be read now. */
const landedAt = async (
  deps: LandedDeps,
  place: { machineId: string; path: string }
): Promise<Landed | undefined> => {
  if (!deps.online(place.machineId)) {
    return;
  }
  // Not read: the machine said why (its place in a repository git does not
  // read as a checkout, or itself not answering), and the log keeps it.
  const kind = await deps
    .call(place.machineId, CONTROL_REPO_ROOT, [place.path])
    .then(
      (answer) => ({ top: typeof answer === "string" ? answer : undefined }),
      (error: unknown) => {
        console.warn(
          `[landed] ${place.path} on ${place.machineId} was not read: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    );
  if (!kind) {
    return;
  }
  const read = await deps
    .run(
      place.machineId,
      kind.top ?? place.path,
      kind.top ? READ_CHECKOUT : READ_FOLDER,
      READ_MS
    )
    .catch(() => undefined);
  if (read?.exitCode !== 0) {
    return;
  }
  const [, design = ""] = read.stdout.replace(LAST_NEWLINE, "").split("\n");
  return { design: design === "yes" };
};

/**
 * Whether the project holds a design system: `hasDesign` true when its
 * folder on the hub or the landed branch of any checkout has
 * `design/manifest.json`; false when none does and every checkout answered
 * (a project with no checkout has its folder alone); null when a checkout
 * that might have one cannot be read now. The folder's refusal when the
 * project's id names no folder.
 */
export const projectDesign = async (deps: LandedDeps, projectId: string) => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  if (existsSync(join(root, SYSTEM))) {
    return { hasDesign: true };
  }
  const checkouts = (deps.db.project(projectId)?.places ?? []).filter(
    (place) => place.kind === "checkout"
  );
  let unknown = false;
  for (const place of checkouts) {
    const read = await landedAt(deps, place);
    if (read?.design) {
      return { hasDesign: true };
    }
    unknown ||= read === undefined;
  }
  return { hasDesign: unknown ? null : false };
};
