/**
 * A worker's clone as a check reads it, inside the clone's boundary, git the
 * safe way (core safe-git.ts): the commit it sits on and its whole working
 * tree (tracked and untracked, .gitignore kept) as a temporary index writes
 * it, so the worker's own index is never touched. What the tree adds on top
 * of a commit goes to the verifier as one binary patch, written in a new
 * folder under the clone's `TMPDIR` (its scratch dir, the same path on the
 * host, where a verifier's inputs are read from). The design check
 * (design-verify.ts) and the acceptance check (acceptance-check.ts) read
 * the tree they judge this one way.
 */

import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { lastLines } from "@cawco/core/words/helpers";
import type { Run } from "./design-system";

/** A live clone a command runs in. */
export interface CloneAt {
  id: string;
  machineId: string;
  path: string;
}

/** A working tree as {@link snapshotTree} read it. */
export interface TreeSnapshot {
  /** The commit it sits on. */
  head: string;
  /** The words on the story files it changed, which no patch has (work-items.ts `judgedMocks`); empty for none. */
  mocks: string;
  /** The patch of what the tree adds to `head`, on the worker's machine; null when the tree is the commit's. */
  patch: string | null;
  /** What `after` printed after the three lines, as lines. */
  rest: string[];
  /** The whole working tree as a git tree, or, with story files changed, a name for it with them. */
  tree: string;
}

const COMMAND_MS = 120_000;

/** The temporary index the tree is written from, its tree in `$tree` and the commit in `$head`. */
const TREE_OF = [
  SAFE_GIT_SHELL,
  "set -e",
  "idx=$(mktemp); trap 'rm -f \"$idx\"' EXIT",
  // With its time, by which git knows which files it must read again (agent carry.ts `carrySteps`).
  'cp -p "$(git rev-parse --git-path index)" "$idx"',
  'export GIT_INDEX_FILE="$idx"',
  "git add -A",
  "tree=$(git write-tree)",
  "head=$(git rev-parse HEAD)",
];

/** A command in a live clone, inside its boundary; its output, or thrown with its last lines. */
export const commandIn = async (
  run: Run,
  clone: CloneAt,
  cmd: string,
  moves?: string
): Promise<string> => {
  const result = await run(
    clone.machineId,
    clone.path,
    cmd,
    COMMAND_MS,
    { id: clone.id, path: clone.path },
    moves
  );
  if (result.exitCode !== 0) {
    const lines = (
      result.stderr.trim() ||
      result.stdout.trim() ||
      `exit ${result.exitCode}`
    ).split("\n");
    throw new Error(lastLines(lines, 3, " "));
  }
  return result.stdout;
};

/**
 * The clone's working tree: its commit, its tree, and, against `against`
 * (its own commit when left out), a binary patch named `patchName` when the
 * tree differs from it. `mocks` says what it changed of its story files,
 * which git ignores. `after`, a shell line run after, prints more, read
 * back as {@link TreeSnapshot} `rest`.
 */
export const snapshotTree = async (
  run: Run,
  clone: CloneAt,
  patchName: string,
  options: {
    after?: string;
    against?: string;
    mocks: (workspaceId: string) => Promise<string>;
  }
): Promise<TreeSnapshot> => {
  const against = options.against ? shellQuote(options.against) : '"$head"';
  const script = [
    ...TREE_OF,
    `base=${against}`,
    `out=""; if [ "$tree" != "$(git rev-parse "$base^{tree}")" ]; then out="$(mktemp -d)/${patchName}"; git diff --binary "$base" "$tree" > "$out"; fi`,
    'printf \'%s\\n%s\\n%s\\n\' "$head" "$tree" "$out"',
    ...(options.after ? [options.after] : []),
  ].join("\n");
  const [head = "", tree = "", patch = "", ...rest] = (
    await commandIn(run, clone, script)
  ).split("\n");
  const mocks = await options.mocks(clone.id);
  return {
    head: head.trim(),
    mocks,
    tree: mocks ? Bun.SHA1.hash(`${tree}${mocks}`, "hex") : tree.trim(),
    patch: patch.trim() || null,
    rest,
  };
};

/** The folder a snapshot's patch was written in removed, once it was handed on or is not needed. */
export const dropPatch = (
  run: Run,
  clone: CloneAt,
  patch: string
): Promise<string> =>
  commandIn(
    run,
    clone,
    `rm -rf ${shellQuote(patch.slice(0, patch.lastIndexOf("/")))}`
  );
