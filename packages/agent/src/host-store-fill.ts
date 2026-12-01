/**
 * The host's bun store, filled from each landed lockfile, so a workspace's
 * install links to what it holds (host-stores.ts).
 *
 * Bun makes a package's linked form in its global store (`<cache>/links/`)
 * only in an install with the global store on, which is "off by default"
 * (bun.com/docs/pm/global-store), so a host whose owner changed nothing
 * holds packages but no links, and every workspace copied the packages into
 * its own layer (384 KB written against a 432 KB store, measured). The
 * daemon runs that install on the host itself, with the Bun the person runs
 * and workspaces find on the same PATH, its install scripts off:
 * `BUN_INSTALL_GLOBAL_STORE=1 bun install --frozen-lockfile --linker
 * isolated --ignore-scripts`, which builds the entries as hard links inside
 * the store and adds no bytes for a package the store already holds.
 *
 * Only what has landed is installed, never what a workspace wrote: the
 * files come from the repository's object pool (object-pool.ts), which only
 * this agent writes, by fetching from the remote. They are the lockfile, the
 * package manifests, Bun's and npm's config and the patches the root
 * manifest names, checked out into a folder of the daemon's own that goes
 * once the install ends. Bun names each cache folder by name, version and
 * registry host (src/install/PackageManager/PackageManagerDirectories.rs at
 * bun-v1.4.5), so a package from another registry never takes a default
 * registry package's place. A lockfile filled already into the same store
 * is not installed again. Two moments fill it:
 *
 * - a workspace's cut, from the remote's default branch the cut just fetched
 *   into the pool (workspace.ts `cutClone`);
 * - a landing's push to its base, from that branch fetched into the pool
 *   once the push has run (hub-command.ts, core `CommandRun.landsOn`).
 *
 * One fill runs at a time on the machine. Each says what it did in the log;
 * one that fails leaves the store as it was, and the workspaces fetch what
 * it lacks into their own layers.
 */

import { lstat, mkdir, mkdtemp } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { makeLock } from "@cawco/core/keyed-lock";
import { CreateRecordSchema } from "@cawco/core/object-pool";
import { workspaceCreateFile } from "@cawco/core/paths/workspace";
import { runLive } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { findProgram } from "@cawco/core/workspace-needs";
import { z } from "zod";
import { hubGitEnv, isHubRemote } from "./git/hub-remote";
import { type Git, gitLive } from "./git/run";
import { hostStores } from "./host-stores";
import { fetchIntoPool, poolGitEnv } from "./object-pool";
import { removeTree } from "./remove-tree";

/** The lockfiles that say Bun installs a repository. */
const BUN_LOCKS = ["bun.lock", "bun.lockb"];

/** What a fill checks out besides the lockfile: every package manifest, and Bun's and npm's config at the root. */
const MANIFEST = "package.json";
const ROOT_CONFIG = ["bunfig.toml", ".npmrc"];

/** The record of the lockfiles filled into the store: `<lockfile's blob> <store's identity>` each. */
const FILLED_FILE = join(homedir(), ".cawco", "host-store-filled.json");
const FilledSchema = z.object({ filled: z.array(z.string()) });

/** A branch's name as a fill takes it into a refspec: no option, no glob, no `..`. */
const BRANCH = /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/u;

/** One fill at a time on this machine. */
const filling = makeLock();

/** `<device> <inode>` of the host's bun store: a store removed and made again is another, and is filled again. */
const storeIdentity = async (): Promise<string | undefined> => {
  const bun = (await hostStores()).find((store) => store.name === "bun");
  const info = bun ? await lstat(bun.host).catch(() => undefined) : undefined;
  return info ? `${info.dev} ${info.ino}` : undefined;
};

/** A root manifest's `patchedDependencies`, as Bun reads them: each a patch file's path in the repository. */
const ManifestSchema = z.object({
  patchedDependencies: z.record(z.string(), z.string()).optional(),
});

/** Every path at `commit` of pool `pool` a fill checks out ({@link fillFromPool}). */
const pathsToFill = async (
  run: Git,
  pool: string,
  commit: string
): Promise<string[]> => {
  const tracked = (
    await run(pool, "ls-tree", "-r", "--name-only", "-z", commit)
  )
    .split("\0")
    .filter(Boolean);
  const manifest = await run(pool, "show", `${commit}:${MANIFEST}`).catch(
    () => "{}"
  );
  let patches: string[] = [];
  try {
    patches = Object.values(
      ManifestSchema.parse(JSON.parse(manifest)).patchedDependencies ?? {}
    );
  } catch {
    // A root manifest that does not parse: Bun's install refuses it too.
  }
  const wanted = new Set([...BUN_LOCKS, ...ROOT_CONFIG, ...patches]);
  return tracked.filter(
    (path) =>
      wanted.has(path) || path === MANIFEST || path.endsWith(`/${MANIFEST}`)
  );
};

/**
 * The host's bun store filled from the lockfile `ref` names in pool `pool`
 * (a remote-tracking branch, `refs/remotes/origin/<branch>`). Nothing when
 * the host has no Bun, the branch holds no Bun lockfile, or this lockfile
 * was filled into this store already.
 */
export const fillFromPool = (pool: string, ref: string): Promise<void> =>
  filling.run(async () => {
    const bun = findProgram("bun");
    if (!bun) {
      return;
    }
    const run = gitLive(poolGitEnv(hostEnvironment()));
    const commit = await run(pool, "rev-parse", "--verify", `${ref}^{commit}`);
    const lock = (
      await Promise.all(
        BUN_LOCKS.map((name) =>
          run(pool, "rev-parse", "--verify", `${commit}:${name}`).catch(
            () => undefined
          )
        )
      )
    ).find(Boolean);
    const identity = await storeIdentity();
    if (!(lock && identity)) {
      return;
    }
    const key = `${lock} ${identity}`;
    const record = (await readRecord(FILLED_FILE, FilledSchema).catch(
      () => undefined
    )) ?? { filled: [] };
    if (record.filled.includes(key)) {
      return;
    }
    const dir = await mkdtemp(join(tmpdir(), "cawco-store-fill-"));
    const started = Date.now();
    try {
      const paths = await pathsToFill(run, pool, commit);
      const index = join(dir, ".cawco-index");
      const tree = join(dir, "tree");
      await mkdir(tree);
      // Checked out by git into the fill's own folder, with an index of its
      // own: the pool's is never written. The paths go on its stdin, however
      // many manifests the repository has.
      await gitLive(
        { ...poolGitEnv(hostEnvironment()), GIT_INDEX_FILE: index },
        undefined,
        paths.join("\0")
      )(
        pool,
        `--work-tree=${tree}`,
        "checkout",
        commit,
        "--pathspec-from-file=-",
        "--pathspec-file-nul"
      );
      const installed = await runLive(
        [
          bun,
          "install",
          "--frozen-lockfile",
          "--linker",
          "isolated",
          "--ignore-scripts",
        ],
        {
          cwd: tree,
          env: { ...hostEnvironment(), BUN_INSTALL_GLOBAL_STORE: "1" },
          keep: "tail",
        }
      );
      if (installed.kind !== "answered" || installed.value.code !== 0) {
        console.warn(
          `[stores] the host's bun store was not filled from ${ref} at ${commit.slice(0, 12)}: ${installed.kind === "answered" ? installed.value.stderr.trim() || `bun install exited ${installed.value.code}` : "bun install went quiet"}`
        );
        return;
      }
      await writeStateFile(
        FILLED_FILE,
        `${JSON.stringify({ filled: [...record.filled, key] })}\n`
      );
      console.info(
        `[stores] filled the host's bun store from ${ref} at ${commit.slice(0, 12)} in ${Date.now() - started} ms`
      );
    } finally {
      await removeTree(dir);
    }
  });

/**
 * The host's bun store filled from branch `branch` of workspace `ref`'s
 * origin, once a landing's push there has run ({@link fillFromPool}): the
 * branch fetched from the remote into the pool the clone borrows from, with
 * this host's credential, then filled from. Nothing for a workspace that
 * borrows from no pool (a place, a folder's layer).
 */
export const fillLanded = async (
  ref: WorkspaceRef,
  branch: string
): Promise<void> => {
  if (!BRANCH.test(branch) || branch.includes("..")) {
    throw new Error(`"${branch}" is no branch name`);
  }
  const record = await readRecord(
    workspaceCreateFile(ref.id),
    CreateRecordSchema
  ).catch(() => undefined);
  const { origin, pool } = record ?? {};
  if (!(origin && pool)) {
    return;
  }
  const env = isHubRemote(origin) ? hubGitEnv(origin) : hostEnvironment();
  const tip = await fetchIntoPool(pool, branch, gitLive(poolGitEnv(env)));
  if (tip) {
    await fillFromPool(pool, `refs/remotes/origin/${branch}`);
  }
};
