/**
 * What this machine makes once of a project and every workspace of it reads:
 * the compiles of its designs' components (stage-host compiled-once.ts, core
 * made-once.ts), kept beside the project's object pool (core object-pool.ts
 * `poolMadeDir`).
 *
 * THE RULE: no workspace ever writes what another reads. A workspace's own
 * compiles stay in its view, so each new one, and each retired one cut again,
 * compiled the whole graph from nothing: 10 of a first build's 28 to 37
 * CPU-seconds for the dashboard's designs (2026-12-26). So the agent makes
 * them itself, of the project's default branch and nothing else: in a clone
 * it cuts from the pool for that and clears after, in a boundary no session
 * and no person works in. What runs in there is the code every workspace of
 * the project is cut from and runs anyway. It is kept by the content it was
 * made of, so a workspace takes what its own files still match, and compiles
 * for itself only what it changed.
 *
 * Made for a project once a design of it has been asked of this machine
 * ({@link wantMade}), and again as the pool takes in a default branch whose
 * change a compile reads: at a cut, a landing and the agent's start
 * (host-store-fill.ts `onPoolFilled`), landings that follow one another made
 * once ({@link SETTLE_MS}), each compile the store holds already read back.
 * One project at a time, in the machine's heavy-work line, behind everything
 * else on its cores and its disk (stage.ts `compileDesigns`), and never on a
 * disk short of room ({@link ROOM}).
 *
 * A name says all a compile turned on: the component's text, its compiler
 * and its options, the lockfile and the patches (stage-host
 * compiled-once.ts). So a workspace whose compiler or config isn't the
 * default branch's finds nothing under its names, and compiles for itself.
 */
import { existsSync } from "node:fs";
import { readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { LOCKFILES } from "@cawco/core/deps";
import { makeFolder } from "@cawco/core/folders";
import { freeBytes } from "@cawco/core/free-bytes";
import { makeLock } from "@cawco/core/keyed-lock";
import {
  alternatesText,
  type CreateRecord,
  poolMadeDir,
  recordedPool,
} from "@cawco/core/object-pool";
import {
  workspaceCreateFile,
  workspaceStateDir,
} from "@cawco/core/paths/workspace";
import { hostEnvironment } from "@cawco/core/session-env";
import { shortId, shortSha } from "@cawco/core/short-id";
import { STORY_FILE } from "@cawco/core/stage";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { DAY_MS, MINUTE_MS } from "@cawco/core/time";
import { sizeWords } from "@cawco/core/words/workspace-holding";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { derivedCloneId } from "@cawco/core/workspace-policy";
import { z } from "zod";
import { closeBoundary } from "./boundary/stop";
import { expandHome } from "./fs";
import { gitLive } from "./git/run";
import { onPoolFilled } from "./host-store-fill";
import { formatFlag, poolGitEnv } from "./object-pool";
import { listOwn, NotOwn, withEntry } from "./own-tree";
import { removeTree } from "./remove-tree";
import { COMPILE_FORM } from "./stage-host/compiled-once";
import { forgetInstalls } from "./stage-install";

/** The project's default branch, as its pool last fetched it. */
const DEFAULT_BRANCH = "refs/remotes/origin/HEAD";

/** A folder of a project's store, one for each kind of thing made, and a file in it, named by the SHA-256 of what it was made from (core made-once.ts). */
const KIND = /^[a-z][a-z-]*$/u;
const NAME = /^[0-9a-f]{64}$/u;

/** How long a compile is kept: one the default branch still has is made again the next time, for a few seconds' work, and one an edit left behind goes. */
const KEPT_MS = 14 * DAY_MS;

/** The most a project's store holds, its oldest compiles going first: three of the dashboard's whole set (83 MB, 2026-12-26), so a lockfile that moves and moves back finds both. */
const HELD_BYTES = 256 * 1024 ** 2;

/** How long a landing waits for the ones behind it: the newest is made, once. Ours: this repository's default branch moves every few minutes. */
const SETTLE_MS = 10 * MINUTE_MS;

/** The room a disk must have for a store to be made on it: the clone, its caches and the compiles take under 1 GB together. */
const ROOM = 10 * 1024 ** 3;

/** What of a commit's change a compile reads whatever the config: a component, a module with runes, a states file, and what installs them. */
const COMPILED =
  /\.svelte(?:\.[jt]s)?$|\.stories\.[cm]?[jt]sx?$|\.patch$|(?:^|\/)package\.json$/u;

/** What a project's store was last made of: the default branch's commit, the form of its compiles, and each file its config was made of there. */
const MadeSchema = z.object({
  commit: z.string(),
  form: z.number(),
  reads: z.array(z.string()),
});
type Made = z.infer<typeof MadeSchema>;
const recordOf = (pool: string): string => join(poolMadeDir(pool), "made.json");

/** How a project's designs are compiled: every component `states`, its states files, reach in `tree`, each kept under `out` (stage.ts); it answers each file their config is made of. */
export type CompileDesigns = (
  tree: WorkspaceRef,
  states: string[],
  out: string
) => Promise<string[]>;

const making = makeLock();
/** Each pool whose making waits its turn: one more ask meanwhile is that one. */
const waiting = new Set<string>();

/** Large files stay pointers: a compile reads none, and the tree has no origin of its own for git-lfs to fetch them from, only a server its commit's `.lfsconfig` may name. */
const git = gitLive({
  ...poolGitEnv(hostEnvironment()),
  GIT_LFS_SKIP_SMUDGE: "1",
});

/** The default branch's commit in `pool`; undefined where it holds none yet. */
const branchAt = (pool: string): Promise<string | undefined> =>
  git(pool, "rev-parse", "--verify", `${DEFAULT_BRANCH}^{commit}`).catch(
    () => undefined
  );

/** Whether commit `to` changes nothing a compile reads since `made`; false where the pool can't say. */
const sameCompiles = async (
  pool: string,
  { commit, reads }: Made,
  to: string
): Promise<boolean> => {
  const configured = new Set(reads);
  const isRead = (path: string): boolean =>
    COMPILED.test(path) ||
    configured.has(path) ||
    LOCKFILES.some((name) => path === name || path.endsWith(`/${name}`));
  return await git(
    pool,
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    commit,
    to
  ).then(
    (changed) => !changed.split("\0").some(isRead),
    () => false
  );
};

/** What is kept in the store at `store`, whatever its kind, past {@link KEPT_MS}, and past {@link HELD_BYTES} from its newest down, taken away. */
const letOldGo = async (store: string): Promise<void> => {
  const names = await readdir(store, { recursive: true });
  const held = await Promise.all(
    names
      .filter((name) => NAME.test(basename(name)))
      .map(async (name) => {
        const path = join(store, name);
        const { mtimeMs, size } = await stat(path);
        return { path, mtimeMs, size };
      })
  );
  const before = Date.now() - KEPT_MS;
  let bytes = 0;
  for (const one of held.toSorted((a, b) => b.mtimeMs - a.mtimeMs)) {
    bytes += one.size;
    if (one.mtimeMs < before || bytes > HELD_BYTES) {
      await rm(one.path, { force: true });
    }
  }
};

/** Where a tree's compiles are made. */
const MADE = ".cawco/made";

/** Everything made in {@link MADE} of the tree `tree` put in `store`, by its kind, whole or not at all. Read once nothing runs in the tree that made it, and as the tree's own: the project's code ran there. */
const takenUp = async (tree: string, store: string): Promise<number> => {
  let took = 0;
  for (const kind of await listOwn(tree, MADE).catch(() => [])) {
    if (!(KIND.test(kind.name) && kind.isDirectory())) {
      continue;
    }
    await makeFolder(join(store, kind.name));
    for (const { name } of await listOwn(tree, join(MADE, kind.name))) {
      if (!NAME.test(name)) {
        continue;
      }
      const to = join(store, kind.name, name);
      const isTaken = await withEntry(
        tree,
        join(MADE, kind.name, name),
        async (made) => {
          if ("link" in made) {
            return false;
          }
          await rm(`${to}.part`, { force: true });
          await made.copyTo(`${to}.part`);
          return true;
        }
      ).catch((error: unknown) => {
        if (error instanceof NotOwn) {
          return false;
        }
        throw error;
      });
      if (isTaken) {
        await rename(`${to}.part`, to);
        took += 1;
      }
    }
  }
  return took;
};

/** The tree `pool`'s compiles are made in, gone: its boundary, its files and what this machine keeps by its id. */
const clear = async (tree: WorkspaceRef): Promise<void> => {
  await closeBoundary(tree);
  await removeTree(tree.path);
  await forgetInstalls(tree.id);
};

/** `pool`'s commit `commit` checked out at `tree`, borrowing the pool's objects, its record written before anything is there. */
const cut = async (
  tree: WorkspaceRef,
  pool: string,
  commit: string
): Promise<void> => {
  await makeFolder(workspaceStateDir(tree.id));
  await writeStateFile(
    workspaceCreateFile(tree.id),
    JSON.stringify({ path: tree.path, pool } satisfies CreateRecord)
  );
  const format = await git(pool, "rev-parse", "--show-object-format");
  await makeFolder(dirname(tree.path));
  await git(
    dirname(tree.path),
    "init",
    "--quiet",
    ...formatFlag(format),
    tree.path
  );
  await writeStateFile(
    join(tree.path, ".git", "objects", "info", "alternates"),
    alternatesText(pool),
    { inPlace: true }
  );
  await git(tree.path, "checkout", "--quiet", "--force", "--detach", commit);
};

/** `pool`'s store made of its default branch as it stands now, unless it holds all a compile of it reads. */
const make = async (pool: string, compile: CompileDesigns): Promise<void> => {
  const commit = await branchAt(pool);
  if (!commit) {
    return;
  }
  const last = await readRecord(recordOf(pool), MadeSchema).catch(
    () => undefined
  );
  const standing = last?.form === COMPILE_FORM ? last : undefined;
  if (standing?.commit === commit) {
    return;
  }
  const record = (reads: string[]) =>
    writeStateFile(
      recordOf(pool),
      `${JSON.stringify({ commit, form: COMPILE_FORM, reads } satisfies Made)}\n`
    );
  if (standing && (await sameCompiles(pool, standing, commit))) {
    await record(standing.reads);
    return;
  }
  const files = await git(pool, "ls-tree", "-r", "-z", "--name-only", commit);
  const states = files.split("\0").filter((file) => STORY_FILE.test(file));
  if (states.length === 0) {
    await record([]);
    return;
  }
  const free = await freeBytes(pool);
  if (free < ROOM) {
    throw new Error(
      `its disk has ${sizeWords(free)} free, and this waits for ${sizeWords(ROOM)}`
    );
  }
  const id = derivedCloneId("made", pool);
  const tree = { id, path: expandHome(`~/.worktrees/made-${shortId(id)}`) };
  const out = join(tree.path, MADE);
  const store = poolMadeDir(pool);
  const began = Date.now();
  // One an earlier agent's end cut short goes first.
  await clear(tree);
  try {
    await cut(tree, pool, commit);
    // Before the compiling, which makes again what of it the branch still has.
    await letOldGo(store);
    const reads = await compile(tree, states, out);
    await closeBoundary(tree);
    const took = await takenUp(tree.path, store);
    await letOldGo(store);
    await record(reads);
    console.info(
      `[made] ${pool} at ${shortSha(commit)}: ${took} things more made for its workspaces, of ${states.length} states files, in ${((Date.now() - began) / 1000).toFixed(1)}s`
    );
  } finally {
    await clear(tree);
  }
};

/** `pool`'s store made in its turn, `after` a wait another ask meanwhile joins; one that fails says why, and the next branch tries again. */
const makeInTurn = (
  pool: string,
  compile: CompileDesigns,
  after: number
): void => {
  if (waiting.has(pool)) {
    return;
  }
  waiting.add(pool);
  const timer = setTimeout(() => {
    making
      .run(() => {
        waiting.delete(pool);
        return make(pool, compile);
      })
      .catch((error: unknown) =>
        console.warn(
          `[made] ${pool}: its compiles were not made, and each workspace makes its own: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }, after);
  timer.unref();
};

/** A design was asked of the tree `id`: its project's compiles are made for every workspace of it from now on. Nothing for a tree that borrows from no pool, whose project this machine can't name, nor for the one they are made in. */
export const wantMade = (id: string, compile: CompileDesigns): void => {
  recordedPool(id)
    .then(async (pool) => {
      if (pool && id !== derivedCloneId("made", pool)) {
        await makeFolder(poolMadeDir(pool));
        // A project with no store yet has a workspace compiling all of it now.
        const made = existsSync(recordOf(pool));
        makeInTurn(pool, compile, made ? SETTLE_MS : 0);
      }
    })
    .catch((error: unknown) =>
      console.warn(
        `[made] ${shortId(id)}: its project's compiles were not asked for: ${error instanceof Error ? error.message : String(error)}`
      )
    );
};

/** Each project a design was asked of ({@link wantMade}) made again as its default branch comes in. */
export const keepMade = (compile: CompileDesigns): (() => void) =>
  onPoolFilled((pool) => {
    stat(poolMadeDir(pool)).then(
      () => makeInTurn(pool, compile, SETTLE_MS),
      () => undefined
    );
  });
