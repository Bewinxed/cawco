/**
 * The agent's object pools (core object-pool.ts): one bare repository per
 * origin under `~/.cawco/object-pools/`, whose objects every workspace clone
 * of that origin borrows (clone.ts `prepareClone`), and every stage clone and
 * pin cut from a checkout of it (stage-clone.ts `cut`), so a clone stores only
 * the objects it makes itself. A clone cut whole copied the source's store
 * apart from it (1.5 to 2.5 GB a cockpit clone on ext4, 31.5 GB across 38
 * clones on 2026-11-20); a clone that borrows from a pool holds a few
 * megabytes, and nothing it can write shares an inode with anything outside
 * it. It is the pattern GitHub (a fork's `network.git`) and GitLab (object
 * pools) run, with GitLab's one rule: "Do not run `git prune` or `git gc` in
 * object pool repositories".
 *
 * What keeps every borrower whole is that nothing in a pool is ever removed:
 * git in a borrower takes an object it finds in the pool as its own and
 * stores no copy, so an object pruned from the pool is gone from every clone
 * that reached it (git-clone(1) `--shared`: the cloned repository "will
 * become corrupt"). So a pool:
 *
 * - is written by this agent alone, on the host, and only by `git fetch`
 *   ({@link readyPool}): seeded once, as it is made, from the person's own
 *   repository's `refs/remotes/origin/*`, never from a workspace's clone,
 *   whose refs a sandbox writes; then at every workspace's cut, the remote's
 *   default branch fetched from the remote ({@link readyPool}); and before
 *   every fetch a workspace's clone makes from that remote, the refs it asks
 *   for ({@link poolFirst}). A stage clone's cut fetches nothing into it
 *   ({@link standingPool}). A fetch names every object by its content, so a
 *   pool takes in no file as it lies;
 * - never runs `gc`, `prune` or a `repack -a -d` without `-k`: its config
 *   turns automatic maintenance off and keeps unreachable objects for ever
 *   ({@link POOL_CONFIG}), every git here runs with maintenance off on top
 *   ({@link poolGitEnv}), and past {@link MANY_PACKS} packs it is repacked
 *   geometrically, which rolls whole packs into one ({@link repack});
 * - is read only inside every boundary (core workspace-policy.ts
 *   `borrowedObjects`), so a sandbox's git, which freshens a borrowed
 *   object's timestamp where it can, writes its own copy instead;
 * - goes only when no record names it and its newest pack is
 *   {@link RECLAIM_AFTER_MS} old ({@link reclaimPools}): a pool no clone
 *   borrows is only a cache for the next cut.
 *
 * A repository no clone here is of gets a pool too, where a session's call puts
 * commits on a branch of it: they are judged by what the pool holds
 * (repo-commits.ts).
 *
 * And a clone that holds objects its pool has, one cut before pools or one
 * whose own fetches stored them, lets them go in place, with nothing running
 * in it ({@link borrowFromPool}).
 */
import {
  lstat,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { join } from "node:path";
import {
  isStillAt,
  lockWhenFree,
  openLockFile,
  shareWhenFree,
  tryLock,
  unlock,
} from "@cawco/core/flock";
import { folderBytes } from "@cawco/core/folder-bytes";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  alternatesText,
  type CreateRecord,
  createRecordOf,
  isPoolPath,
  poolAt,
} from "@cawco/core/object-pool";
import {
  objectPoolsDir,
  workspaceCreateFile,
  workspacesDir,
} from "@cawco/core/paths/workspace";
import { repositoryConfigProblem } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import { DAY_MS } from "@cawco/core/time";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { foundPools } from "./found-folder";
import { fetchDefaultBranch, type Git, gitLive, hostGit } from "./git/run";
import { configEnv } from "./git-credential";

/**
 * A pool's own config, written as it is made: no automatic gc or maintenance
 * after a fetch (the trap Buildkite's mirrors fell into: a mirror's fetch ran
 * auto-maintenance and removed objects a checkout needed), unreachable
 * objects never expired, and every fetch kept as the pack it came in, so the
 * file count stays small.
 */
const POOL_CONFIG: readonly [string, string][] = [
  ["gc.auto", "0"],
  ["maintenance.auto", "false"],
  ["gc.pruneExpire", "never"],
  ["fetch.unpackLimit", "1"],
];

/** What every git run in a pool carries, whatever its config says: no automatic maintenance. */
const NO_MAINTENANCE: [string, string][] = [
  ["maintenance.auto", "false"],
  ["gc.auto", "0"],
];

/** How long a git in a pool waits for a ref another is writing, in ms: two fetches may bring one branch at once. */
// @limit measured: a ref is written in under a millisecond; git gives up after 100 ms by itself (core.filesRefLockTimeout, git-config(1)), which a loaded machine passes
const REF_WAIT: [string, string][] = [["core.filesRefLockTimeout", "1000"]];

/** `env` with {@link NO_MAINTENANCE} and {@link REF_WAIT} after the git config it carries already: what a git in a pool runs with. */
export const poolGitEnv = (
  env: Record<string, string>
): Record<string, string> => ({
  ...env,
  ...configEnv([...NO_MAINTENANCE, ...REF_WAIT], env),
});

/** The end of the name a pool is made under ({@link makePool}). */
const MAKING = /\.making$/u;

/** Past this many packs a pool is repacked ({@link repack}). */
const MANY_PACKS = 30;

/** How old a pool's newest pack is before a pool no record names goes ({@link reclaimPools}). */
const RECLAIM_AFTER_MS = 14 * DAY_MS;

/** The pool a clone is cut to borrow from, and what makes it ({@link readyPool}). */
export interface PoolSource {
  /** The source's object format (`git rev-parse --show-object-format`). */
  format: string;
  /** The URL of the source's `origin`, which the pool fetches from. */
  origin: string;
  /** {@link poolAt} of the two. */
  pool: string;
  /** The person's repository the pool is seeded from as it is made; none when the source is a workspace's clone. */
  seed: string | undefined;
}

/** `git init`'s flag for `format`: none for SHA-1, the default every git understands. */
export const formatFlag = (format: string): string[] =>
  format === "sha1" ? [] : [`--object-format=${format}`];

/** Lock file `path` opened and taken by `take`, made when it is not there: the one at that path once it is taken, as {@link reclaimPools} removes a pool's with it. */
const taken = async (
  path: string,
  take: (fd: number) => Promise<void>
): Promise<number> => {
  await makeFolder(objectPoolsDir());
  for (;;) {
    const fd = openLockFile(path, true);
    await take(fd);
    if (isStillAt(fd, path)) {
      return fd;
    }
    unlock(fd);
  }
};

const isThere = async (pool: string): Promise<boolean> =>
  Boolean(await lstat(pool).catch(() => undefined));

/**
 * THE LOCK OF A POOL (`flock(2)` on `<pool>.lock` beside it, by every process
 * on this computer). A pool is made, repacked and removed by one that holds
 * it alone, which reaches no network. Whoever uses a pool holds a share of
 * it, a fetch from the remote among them: so the pool stays while it runs,
 * and a remote that says nothing holds up nobody but the one who asked it.
 *
 * Fetches run beside each other: git takes each ref it writes by a lock of
 * its own ({@link besideOthers}), and keeps the pack it brings out of a
 * repack until its refs are in (git-index-pack(1) `--keep`).
 *
 * `work` with a share of pool `pool`'s lock; undefined where there is no such
 * pool. A pool that then holds many packs is repacked, if nobody else uses it
 * just now.
 */
const withPool = async <T>(
  pool: string,
  run: Git,
  work: () => Promise<T>
): Promise<{ readonly value: T } | undefined> => {
  const fd = await taken(`${pool}.lock`, shareWhenFree);
  try {
    if (!(await isThere(pool))) {
      return;
    }
    const value = await work();
    if ((await hasManyPacks(pool)) && tryLock(fd)) {
      await repack(pool, run);
    }
    return { value };
  } finally {
    unlock(fd);
  }
};

/** `work` with a share of pool `source.pool` ({@link withPool}), made first when it is not there ({@link makePool}). */
const withPoolMade = async <T>(
  source: PoolSource,
  run: Git,
  work: () => Promise<T>
): Promise<T> => {
  for (;;) {
    const done = await withPool(source.pool, run, work);
    if (done) {
      return done.value;
    }
    const fd = await taken(`${source.pool}.lock`, lockWhenFree);
    try {
      if (!(await isThere(source.pool))) {
        await makePool(source, run);
      }
    } finally {
      unlock(fd);
    }
  }
};

/** Every ref of `pool` and what it is at. */
const refsOf = (pool: string, run: Git): Promise<string> =>
  run(pool, "for-each-ref", "--format=%(refname) %(objectname)");

/** `fetch`, which writes refs of `pool`, run again where it failed and another moved a ref of the pool meanwhile: git refuses to write a ref that is not where it read it. */
const besideOthers = async <T>(
  pool: string,
  run: Git,
  fetch: () => Promise<T>
): Promise<T> => {
  for (;;) {
    const before = await refsOf(pool, run);
    try {
      return await fetch();
    } catch (error) {
      if ((await refsOf(pool, run)) === before) {
        throw error;
      }
    }
  }
};

/**
 * `work` in the turn of whoever fills pool `pool` first, for as long as it
 * holds no branch: several cuts of a repository new to this machine download
 * it once. Its own lock file, which nothing else waits on.
 */
const fillingFirst = async <T>(
  pool: string,
  run: Git,
  work: () => Promise<T>
): Promise<T> => {
  if (await run(pool, "for-each-ref", "--count=1", "refs/remotes")) {
    return await work();
  }
  const fd = await taken(`${pool}.first`, lockWhenFree);
  try {
    return await work();
  } finally {
    unlock(fd);
  }
};

/** Pool `pool` told its `origin`, where an earlier build made it for a stage clone and told it none. */
const nameOrigin = async (
  { origin, pool }: PoolSource,
  run: Git
): Promise<void> => {
  const named = (): Promise<string> =>
    run(pool, "config", "remote.origin.url").catch(() => "");
  if ((await named()) !== origin) {
    await run(pool, "config", "remote.origin.url", origin).catch(
      async (error: unknown) => {
        // Another cut may be telling it the same.
        if ((await named()) !== origin) {
          throw error;
        }
      }
    );
  }
};

/**
 * Pool `source.pool` brought up to date for a cut, made first when it is not
 * there ({@link withPoolMade}): the remote's default branch fetched into it
 * from the remote ({@link fetchDefaultBranch}, `known` passed on). Answers
 * that branch and the commit it is at: the cut's base. `run` is git in the
 * pool, with the remote's credential when it is the hub's and {@link
 * poolGitEnv}.
 */
export const readyPool = (
  source: PoolSource,
  run: Git,
  known: string | undefined
): Promise<{ base: string; tip: string }> => {
  const { pool } = source;
  return withPoolMade(source, run, () =>
    fillingFirst(pool, run, async () => {
      await nameOrigin(source, run);
      const base = await besideOthers(pool, run, () =>
        fetchDefaultBranch(pool, run, known)
      );
      const tip = await run(
        pool,
        "rev-parse",
        "--verify",
        `refs/remotes/origin/${base}^{commit}`
      );
      return { base, tip };
    })
  );
};

/**
 * `refspecs` of pool `pool`'s origin fetched into it from the remote ({@link
 * withPool}). A fetch names every object by its content, so the pool takes in
 * nothing a workspace wrote. A branch gone from the remote loses its ref here
 * (a branch `a` left behind would refuse a new `a/b`), and its objects stay.
 * `run` is git in the pool, with the remote's credential and
 * {@link poolGitEnv}. Answers whether the pool is there: one that is not is
 * not made, and nothing is fetched.
 */
export const fetchIntoPool = async (
  pool: string,
  refspecs: readonly string[],
  run: Git
): Promise<boolean> =>
  (await withPool(pool, run, () =>
    besideOthers(pool, run, () =>
      run(
        pool,
        "fetch",
        "--quiet",
        "--no-tags",
        "--prune",
        "--no-write-fetch-head",
        "origin",
        ...refspecs
      )
    )
  )) !== undefined;

/**
 * What workspace `id`'s clone is about to fetch from `url`, fetched into the
 * pool it borrows from first ({@link fetchIntoPool}): the clone's own fetch
 * then finds every object there and stores none, and what one workspace's
 * fetch downloaded every other's finds. Only when `url` is the origin the cut
 * recorded, which nothing inside a boundary writes: the clone's config, which
 * its sandbox does write, brings no other repository's objects into the pool.
 * `env` is git's, with the remote's credential. Answers the pool once it
 * holds them; undefined when the clone borrows from none, or the fetch
 * failed, which the log says, with what comes of it (`otherwise`).
 */
export const poolFirst = async (
  id: string,
  url: string,
  refspecs: readonly string[],
  env: Record<string, string>,
  otherwise = "what its clone fetches did not come into its object pool first, so the clone stores what the pool lacks"
): Promise<string | undefined> => {
  try {
    const record = await createRecordOf(id);
    if (
      record?.pool &&
      isPoolPath(record.pool) &&
      record.origin === url &&
      (await fetchIntoPool(record.pool, refspecs, gitLive(poolGitEnv(env))))
    ) {
      return record.pool;
    }
  } catch (error) {
    console.warn(
      `[workspace] ${id}: ${otherwise}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * Pool `source.pool` as it stands, for a cut that starts from a checkout's
 * own HEAD rather than the remote's default branch (stage-clone.ts `cut`):
 * made first when it is not there ({@link makePool}, seeded from the
 * person's repository), and nothing fetched from the remote, so such a cut
 * reaches no network. Answers whether it holds any ref: a pool made with no
 * seed (from a workspace's clone, or a shallow or partial repository) holds
 * nothing to lend until a workspace's cut fetches into it. `run` is git in
 * the pool, with {@link poolGitEnv}.
 */
export const standingPool = (source: PoolSource, run: Git): Promise<boolean> =>
  withPoolMade(source, run, async () => {
    const ref = await run(
      source.pool,
      "for-each-ref",
      "--count=1",
      "--format=%(refname)"
    );
    return ref !== "";
  });

/**
 * A new pool, made beside its path and renamed into it once whole, so a pool
 * is never there half made: a bare repository with no template (no hooks,
 * nothing a borrower reads but objects), {@link POOL_CONFIG}, and seeded
 * from the person's repository when the source is one ({@link seedPool}).
 */
const makePool = async (
  { format, origin, pool, seed }: PoolSource,
  run: Git
): Promise<void> => {
  const making = `${pool}.making`;
  await rm(making, { recursive: true, force: true });
  await run(
    objectPoolsDir(),
    "init",
    "--quiet",
    "--bare",
    "--template=",
    ...formatFlag(format),
    making
  );
  await run(making, "config", "remote.origin.url", origin);
  for (const [key, value] of POOL_CONFIG) {
    await run(making, "config", key, value);
  }
  if (seed) {
    await seedPool(making, seed, run);
  }
  await rename(making, pool);
  console.info(
    `[workspace] an object pool is made at ${pool}${seed ? `, seeded from ${seed}` : ""}`
  );
};

/**
 * What the person's repository `repo` already fetched from its `origin`,
 * fetched into the new pool at `refs/cawco/seed/*`: the next fetch from the
 * remote then downloads only what is past it. Best effort, and only from a
 * repository that holds every object it names: a shallow one, or a partial
 * clone, whose missing objects git would go to its remote for, seeds
 * nothing, and the remote's fetch does the whole of it.
 */
const seedPool = async (pool: string, repo: string, run: Git) => {
  const shallow = await run(repo, "rev-parse", "--is-shallow-repository").catch(
    () => "true"
  );
  const partial = await run(
    repo,
    "config",
    "--get",
    "extensions.partialclone"
  ).catch(() => "");
  if (shallow !== "false" || partial) {
    console.info(
      `[workspace] the object pool ${pool} is not seeded from ${repo}: it is ${partial ? "a partial clone" : "shallow"}, so the remote's fetch brings everything`
    );
    return;
  }
  await run(
    pool,
    "fetch",
    "--quiet",
    "--no-tags",
    "--no-write-fetch-head",
    repo,
    "+refs/remotes/origin/*:refs/cawco/seed/*"
  ).catch((error: Error) =>
    console.warn(
      `[workspace] the object pool ${pool} could not be seeded from ${repo}, so the remote's fetch brings everything: ${error.message}`
    )
  );
};

/** The packs in the pack dir `dir`, by name. */
const packsIn = async (dir: string): Promise<string[]> =>
  (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".pack"));

/** git's version as `[major, minor]`, asked once. */
let gitVersion: Promise<[number, number]> | undefined;

const GIT_VERSION = /(\d+)\.(\d+)/u;

/**
 * Whether this host's git repacks geometrically (`--geometric`, git 2.32):
 * the packs too small for the progression are rolled into one, every object
 * in them kept (`pack-objects --stdin-packs`), the rest left as they are.
 */
const geometric = async (run: Git): Promise<boolean> => {
  gitVersion ??= run(objectPoolsDir(), "version").then((out) => {
    const [, major = "0", minor = "0"] = GIT_VERSION.exec(out) ?? [];
    return [Number(major), Number(minor)];
  });
  const [major, minor] = await gitVersion;
  return major > 2 || (major === 2 && minor >= 32);
};

/** Whether pool `pool` holds more than {@link MANY_PACKS} packs. */
const hasManyPacks = async (pool: string): Promise<boolean> =>
  (await packsIn(join(pool, "objects", "pack"))).length > MANY_PACKS;

/**
 * Pool `pool` repacked, every object kept: geometrically where git can, else
 * every pack into one with every unreachable object appended to it
 * (`-a -d -k`).
 */
const repack = async (pool: string, run: Git): Promise<void> => {
  await run(
    pool,
    "repack",
    "-q",
    "-d",
    ...((await geometric(run)) ? ["--geometric=2"] : ["-a", "-k"])
  );
};

/**
 * The pool every workspace's `create.json` names, and every clone set aside
 * borrows from (found-folder.ts), or nothing when a record could not be read:
 * a pool is removed only when nothing could name it.
 */
const namedPools = async (): Promise<Set<string> | undefined> => {
  const named = new Set<string>(await foundPools());
  for (const id of await readdir(workspacesDir()).catch(() => [])) {
    let record: CreateRecord | undefined;
    try {
      record = await createRecordOf(id);
    } catch (error) {
      console.warn(
        `[workspace] no object pool is reclaimed: workspace ${id}'s record could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
      return;
    }
    if (record?.pool) {
      named.add(record.pool);
    }
  }
  return named;
};

/** When `pool` last took in objects: its newest pack's time, or the pool's own with none. */
const lastFetched = async (pool: string): Promise<number> => {
  const dir = join(pool, "objects", "pack");
  const times = await Promise.all(
    (await packsIn(dir)).map(
      async (name) => (await stat(join(dir, name))).mtimeMs
    )
  );
  return Math.max((await stat(pool)).mtimeMs, ...times);
};

/**
 * At the agent's start, before any cut is served: each pool no workspace's
 * record names, whose newest pack is {@link RECLAIM_AFTER_MS} old, is
 * removed, and so is a pool its making left half made. None when any record
 * could not be read. A pool another process holds is left. Never throws.
 */
export const reclaimPools = async (): Promise<void> => {
  try {
    const named = await namedPools();
    if (!named) {
      return;
    }
    const pools = objectPoolsDir();
    for (const name of await readdir(pools).catch(() => [])) {
      const pool = join(pools, name.replace(MAKING, ""));
      if (!isPoolPath(pool) || named.has(pool)) {
        continue;
      }
      const making = name.endsWith(".making");
      if (
        !making &&
        Date.now() - (await lastFetched(pool)) < RECLAIM_AFTER_MS
      ) {
        continue;
      }
      const fd = openLockFile(`${pool}.lock`, true);
      try {
        if (!tryLock(fd)) {
          continue;
        }
        await rm(join(pools, name), { recursive: true, force: true });
        if (!making) {
          // Held: no cut opens it meanwhile, and the next makes it again.
          await rm(`${pool}.lock`, { force: true });
          await rm(`${pool}.first`, { force: true });
        }
      } finally {
        unlock(fd);
      }
      console.info(
        making
          ? `[workspace] ${join(pools, name)}, an object pool left half made, is removed`
          : `[workspace] the object pool ${pool}, which no workspace borrows from and which took in nothing for 14 days, is removed`
      );
    }
  } catch (error) {
    console.warn(
      `[workspace] the object pools no workspace borrows from could not all be looked at: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** A clone's object store, each dir of it its own (no link): what a conversion writes in. */
interface Store {
  alternates: string;
  /** Where a build before 2026-12-23 kept the packs it replaced until it had checked the clone, `objects/pack.cawco-old`: there, that conversion was cut short, and they go back. */
  aside: string;
  dotGit: string;
  pack: string;
}

/**
 * The store of the clone at `path`, when it and every dir a conversion
 * writes in is a folder of the clone's own, never a link a command in it
 * made to lead elsewhere; nothing otherwise.
 */
const storeOf = async (path: string): Promise<Store | undefined> => {
  const dotGit = join(path, ".git");
  const objects = join(dotGit, "objects");
  const info = join(objects, "info");
  const pack = join(objects, "pack");
  for (const dir of [path, dotGit, objects, info, pack]) {
    if (!(await lstat(dir).catch(() => undefined))?.isDirectory()) {
      return;
    }
  }
  return {
    aside: join(objects, "pack.cawco-old"),
    alternates: join(info, "alternates"),
    dotGit,
    pack,
  };
};

/**
 * The packs in `dir` git reads, each as its `pack-<hash>` stem: one with its
 * index beside it. One kept by a `.keep` file is whoever wrote that file's,
 * and is left out.
 */
const ownPacks = async (dir: string): Promise<string[]> => {
  const names = new Set(await readdir(dir));
  return [...names]
    .filter((name) => name.startsWith("pack-") && name.endsWith(".pack"))
    .map((name) => name.slice(0, -".pack".length))
    .filter((stem) => names.has(`${stem}.idx`) && !names.has(`${stem}.keep`));
};

/** Every file of pack `stem` in `dir` removed, the pack itself first: git passes over an index whose pack is gone, so a removal cut short leaves only small files. */
const removePack = async (dir: string, stem: string): Promise<void> => {
  await rm(join(dir, `${stem}.pack`), { force: true });
  for (const name of await readdir(dir)) {
    if (name.startsWith(`${stem}.`)) {
      await rm(join(dir, name), { force: true });
    }
  }
};

/** Each workspace's conversions, queued: the last of its queue ({@link borrowFromPool}). */
const converting = makeKeyedLock<string>();

/** The workspaces whose conversion failed in this agent's life: tried again at its next start, never at every boundary start. */
const unconverted = new Set<string>();

/**
 * Workspace `ref`'s clone made to borrow from its origin's pool and keep
 * only the objects that pool lacks, in place: a clone cut before pools, with
 * a whole store of its own, or one that borrows already and whose fetches
 * stored what the pool has (890 MB a cockpit clone until 2026-12-23, when
 * they began to come into the pool first, {@link poolFirst}).
 *
 * 1. `pool` written into its `create.json`, before anything borrows;
 * 2. its alternates file written as that pool's one line;
 * 3. its packs replaced by one of the objects in them that the pool lacks
 *    ({@link dropBorrowed}).
 *
 * The clone holds every object it held before at the end of each step, so
 * one cut short leaves it whole, and the next goes on from there. Only a
 * clone with an `origin` in its record, whose dirs are its own ({@link
 * storeOf}), whose config host git runs under, and whose origin's pool is
 * already there (the first cut of that origin makes it): no network is
 * touched.
 *
 * Nothing may run in the clone meanwhile. A boundary's cold start converts
 * it before its sandbox starts (boundary/ensure.ts); the agent's start-up
 * pass passes `idle`, asked in this workspace's turn, which names what runs
 * there and leaves the clone as it is if anything does. One at a time per
 * workspace, in the order asked. Never throws.
 */
export const borrowFromPool = (
  ref: WorkspaceRef,
  idle?: () => Promise<string | undefined>
): Promise<void> =>
  // A failure is marked inside its own turn: the next conversion of the
  // workspace reads `unconverted` as it begins.
  converting.run(ref.id, async () => {
    try {
      await convert(ref, idle);
    } catch (error) {
      unconverted.add(ref.id);
      console.warn(
        `[workspace] ${ref.id}: its clone ${ref.path} could not be made to keep only what its object pool lacks, and keeps what it holds: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  });

/** Once workspace `id`'s conversions asked for so far ({@link borrowFromPool}) have ended: what an archive waits for. A turn of its own, empty, behind them. */
export const conversionOf = (id: string): Promise<void> =>
  converting.run(id, () => Promise.resolve());

/** {@link borrowFromPool}'s one conversion. */
const convert = async (
  ref: WorkspaceRef,
  idle: (() => Promise<string | undefined>) | undefined
): Promise<void> => {
  // Only a clone (core workspace-id.ts) is a repository CawCo cut and may convert.
  if (workspaceIdKindOf(ref.id) !== "clone" || unconverted.has(ref.id)) {
    return;
  }
  const record = await createRecordOf(ref.id);
  const origin = record?.origin;
  const store = await storeOf(ref.path);
  if (!(
    record?.path &&
    origin &&
    store &&
    (await realOf(record.path)) === (await realOf(ref.path))
  )) {
    return;
  }
  const aside = await lstat(store.aside).catch(() => undefined);
  if (aside && !aside.isDirectory()) {
    throw new Error(`${store.aside} is no folder of the clone's own`);
  }
  const git = gitLive(poolGitEnv(hostEnvironment()));
  const pool =
    record.pool ??
    poolAt(await git(ref.path, "rev-parse", "--show-object-format"), origin);
  if (!(
    isPoolPath(pool) &&
    (await lstat(pool).catch(() => undefined))?.isDirectory()
  )) {
    return;
  }
  // Empty, or gone, on a clone whose record names a pool: something took the
  // line out, and git there finds nothing the pool lends without it.
  const borrows = Boolean(
    record.pool &&
    (await readFile(store.alternates, "utf8").catch(() => "")).trim()
  );
  if (borrows && !aside && (await ownPacks(store.pack)).length === 0) {
    return;
  }
  const busy = await idle?.();
  if (busy) {
    console.info(
      `[workspace] ${ref.id}: its clone is left with the packs it holds for now, as ${busy}`
    );
    return;
  }
  const problem = await repositoryConfigProblem(store.dotGit, pool);
  if (problem) {
    throw new Error(problem);
  }
  const before = await folderBytes([store.dotGit]);
  const started = Date.now();
  if (aside) {
    for (const name of await readdir(store.aside)) {
      await rename(join(store.aside, name), join(store.pack, name));
    }
    await rm(store.aside, { recursive: true });
  }
  if (!borrows) {
    await beginBorrowing(ref, store, record, pool);
  }
  if (await dropBorrowed(ref.path, store.pack, pool)) {
    // The loose objects the pool holds in a pack.
    await git(ref.path, "prune-packed", "--quiet");
    console.info(
      `[workspace] ${ref.id}: its clone ${ref.path} keeps only the objects its object pool ${pool} lacks: its .git went from ${megabytes(before)} to ${megabytes(await folderBytes([store.dotGit]))} in ${Date.now() - started} ms`
    );
  }
};

/** The clone's record made to name `pool`, then its alternates file: from here on it borrows. */
const beginBorrowing = async (
  ref: WorkspaceRef,
  store: Store,
  record: CreateRecord,
  pool: string
): Promise<void> => {
  if (record.pool) {
    console.warn(
      `[workspace] ${ref.id}: its clone ${ref.path} borrows from the object pool ${pool}, and its alternates file named nothing: the pool's line is written again`
    );
  } else {
    await writeStateFile(
      workspaceCreateFile(ref.id),
      JSON.stringify({ ...record, pool } satisfies CreateRecord)
    );
  }
  await writeStateFile(store.alternates, alternatesText(pool), {
    inPlace: true,
  });
};

/** git on this host in `dir` ({@link hostGit}), `stdin` its input: its stdout, or its stderr as the error. */
const gitFed = async (
  dir: string,
  stdin: string | Blob,
  ...args: string[]
): Promise<string> => {
  const run = await hostGit(dir, args, stdin);
  if (run.exitCode !== 0) {
    throw new Error(`git ${args[0]} failed: ${run.stderr.toString().trim()}`);
  }
  return run.text().trim();
};

/** The name of every object the packs `stems` of the clone at `path` hold, by their indexes in `pack`. */
const namesIn = async (
  path: string,
  pack: string,
  stems: readonly string[]
): Promise<string[]> => {
  const names = new Set<string>();
  for (const stem of stems) {
    const index = Bun.file(join(pack, `${stem}.idx`));
    // Each line: the object's offset in the pack, its name, its CRC.
    for (const line of (await gitFed(path, index, "show-index")).split("\n")) {
      const [, name] = line.split(" ");
      if (name) {
        names.add(name);
      }
    }
  }
  return [...names];
};

/** `git cat-file --batch-check`'s line for an object the repository lacks. */
const MISSING = " missing";

/** Those of the objects `names` that `pool` lacks. */
const lackedBy = async (
  pool: string,
  names: readonly string[]
): Promise<string[]> =>
  (
    await gitFed(
      pool,
      `${names.join("\n")}\n`,
      "cat-file",
      "--batch-check=%(objectname)"
    )
  )
    .split("\n")
    .filter((line) => line.endsWith(MISSING))
    .map((line) => line.slice(0, -MISSING.length));

/**
 * The packs in `pack`, the pack dir of the clone at `path`, replaced by one
 * of the objects in them that `pool` lacks, none when it has them all.
 * Every object is asked for by its name, reached by a ref or not, so a
 * commit a reset or a dropped stash left behind is kept like any other: what
 * goes is what the pool holds, and nothing is ever removed from a pool. The
 * new pack is whole in its place before an old one goes. A multi-pack index
 * names the packs that go, and git writes it again when it is asked. Answers
 * whether the pool held any of them: with none held, nothing is written.
 */
const dropBorrowed = async (
  path: string,
  pack: string,
  pool: string
): Promise<boolean> => {
  const stems = await ownPacks(pack);
  const held = await namesIn(path, pack, stems);
  if (held.length === 0) {
    return false;
  }
  const lacked = await lackedBy(pool, held);
  if (lacked.length === held.length) {
    return false;
  }
  const own =
    lacked.length > 0
      ? await gitFed(
          path,
          `${lacked.join("\n")}\n`,
          "pack-objects",
          "-q",
          "--delta-base-offset",
          join(pack, "pack")
        )
      : undefined;
  for (const name of await readdir(pack)) {
    if (name.startsWith("multi-pack-index")) {
      await rm(join(pack, name), { recursive: true, force: true });
    }
  }
  for (const stem of stems.filter((each) => each !== `pack-${own}`)) {
    await removePack(pack, stem);
  }
  return true;
};

/** `path` at its real path, links followed; as given when it does not exist. */
const realOf = (path: string): Promise<string> =>
  realpath(path).catch(() => path);

const megabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toFixed(1)} MB`;
