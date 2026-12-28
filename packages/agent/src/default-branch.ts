/**
 * origin's default branch as this host's object pool holds it (core
 * object-pool.ts), and how git reads a commit there: what is judged by it
 * (own-config.ts) and what is run from it
 * (harnesses/claude-repository-hooks.ts) read the same one. The agent alone
 * writes a pool, by fetching from origin, so nothing here is a workspace's
 * word: neither its files, nor its branch, nor what its own repository says
 * origin holds.
 *
 * WHAT ORIGIN IS, NOT WHAT IT IS CALLED. Its URL is a name, which another
 * repository can come to have. So what is fetched there is trusted
 * ({@link trustFetched}) where the forge knows the repository by the id it had
 * when this host first trusted it, whatever it is called since and whatever
 * its owner did to its history; and, while the id can't be read, where the
 * branch still holds the last commit that was trusted. That much is trusted
 * for the time being: the last commit trusted under a known id is kept beside
 * it, and is gone back to should the id read as another. Otherwise the last
 * trusted commit is the default branch here, and the person says whether it
 * is the same project ({@link trustOrigin}).
 */
import { detach } from "@cawco/core/detach";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { createRecordOf, isPoolPath } from "@cawco/core/object-pool";
import type { ChangedOrigin } from "@cawco/core/origin-trust";
import { repoIdentity } from "@cawco/core/protocol";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { originTrustWords } from "@cawco/core/words/origin-trust";
import { type ByteRan, type Bytes, runBytes } from "./byte-names";
import { repositoryId } from "./forges/forge";
import { isHubRemote, originGitEnv } from "./git/hub-remote";
import { isNetworkRemote } from "./git/network-remote";
import { poolFirst } from "./object-pool";
import {
  DEFAULT_BRANCH,
  type OriginBranch,
  type PoolTrust,
  trustOf,
  writeTrust,
} from "./pool-trust";
import { textName } from "./text-names";

/** An entry of a commit's tree: its mode and its object's id. */
export interface Entry {
  mode: string;
  oid: string;
}

/** Every entry of a commit's tree that is no folder, by its path, and where each of its links leads, as the link says it. */
export interface Tree {
  entries: ReadonlyMap<string, Entry>;
  links: ReadonlyMap<string, string>;
}

/** A commit and what is asked of it before it goes on a branch. */
export interface Standing {
  /** Undefined for a repository that holds none yet. */
  commit?: string;
  /** Its repository, as `<owner>/<name>`. */
  name: string;
  /** What it brings; undefined where the default branch holds it, and nothing is changed on top of it. */
  own?: {
    /** Why it goes nowhere, whatever config it changes. */
    refused?: string;
    tree: Tree;
    /** The default branch's tree, and those of its commits that the own ones begin at. */
    trusted: readonly Tree[];
  };
}

/** A tree of nothing. */
export const EMPTY: Tree = { entries: new Map(), links: new Map() };

export type Git = (args: readonly string[], input?: Bytes) => Promise<Bytes>;

/** A run of git with the repository at `gitDir`, and the objects at `lent` after its own, however it ended; no replacement of one object by another (git-replace(1)). */
export const gitRan = (
  gitDir: string,
  args: readonly string[],
  { input, lent }: { input?: Bytes; lent?: string } = {}
): Promise<ByteRan> =>
  runBytes(
    safeGitArgv(["--no-replace-objects", `--git-dir=${gitDir}`, ...args]),
    {
      cwd: gitDir,
      env: {
        ...hostEnvironment(),
        ...SAFE_GIT_ENV,
        ...(lent === undefined
          ? {}
          : // Quoted: a colon in it would end it (git(1)).
            { GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(lent) }),
      },
      ...(input === undefined ? {} : { input }),
    }
  );

/** {@link gitRan} for what it writes: throws where it failed. */
export const gitWith =
  (gitDir: string, lent?: string): Git =>
  async (args, input) => {
    const ran = await gitRan(gitDir, args, {
      ...(input === undefined ? {} : { input }),
      ...(lent === undefined ? {} : { lent }),
    });
    if (ran.code !== 0) {
      throw new Error(
        `git ${args[0]} failed in ${gitDir}: ${ran.stderr.trim() || `exit ${ran.code}`}`
      );
    }
    return ran.stdout;
  };

/** A link's mode. */
export const LINK = "120000";
const ENTRY = /^(\d+) \w+ ([0-9a-f]+)\t/u;

/** What `git cat-file --batch` answers for the objects `oids`, by id; one that is not there is left out. */
export const contentsOf = async (
  git: Git,
  oids: Iterable<string>
): Promise<Map<string, Buffer>> => {
  const asked = [...new Set(oids)];
  const found = new Map<string, Buffer>();
  if (asked.length === 0) {
    return found;
  }
  const said = Buffer.from(
    await git(["cat-file", "--batch"], `${asked.join("\n")}\n`),
    "latin1"
  );
  let at = 0;
  for (const oid of asked) {
    const end = said.indexOf("\n", at);
    const [, , size] = said.toString("latin1", at, end).split(" ");
    at = end + 1;
    // One that is missing has no size, and nothing after it.
    if (size !== undefined) {
      found.set(oid, said.subarray(at, at + Number(size)));
      at += Number(size) + 1;
    }
  }
  return found;
};

/** The tree of `commit` as `git` reads it. */
export const treeOf = async (git: Git, commit: string): Promise<Tree> => {
  const entries = new Map<string, Entry>();
  for (const line of (await git(["ls-tree", "-r", "-z", commit])).split("\0")) {
    const read = ENTRY.exec(line);
    if (read) {
      const [whole, mode = "", oid = ""] = read;
      const path = textName(Buffer.from(line.slice(whole.length), "latin1"));
      entries.set(path, { mode, oid });
    }
  }
  const linked = [...entries].filter(([, { mode }]) => mode === LINK);
  const texts = await contentsOf(
    git,
    linked.map(([, { oid }]) => oid)
  );
  return {
    entries,
    links: new Map(
      linked.map(([path, { oid }]) => [
        path,
        textName(texts.get(oid) ?? Buffer.alloc(0)),
      ])
    ),
  };
};

/** The commit origin's default branch is trusted at in `pool`; undefined where the pool holds none. */
export const defaultTip = async (pool: string): Promise<string | undefined> => {
  const trusted = await trustOf(pool);
  if (trusted) {
    return trusted.head;
  }
  return await gitWith(pool)([
    "rev-parse",
    "--verify",
    "--quiet",
    `${DEFAULT_BRANCH}^{commit}`,
  ]).then(
    (tip) => tip.trim(),
    () => undefined
  );
};

/** What ref `ref` of `pool`, a remote-tracking one, is at where that is trusted: the default branch as it is ({@link defaultTip}), any other as last fetched. Undefined for one that isn't there, or of an origin that may be another repository. */
export const landedAt = async (
  pool: string,
  ref: string
): Promise<string | undefined> => {
  const trusted = await trustOf(pool);
  if (
    ref === DEFAULT_BRANCH ||
    ref === `refs/remotes/origin/${trusted?.branch}`
  ) {
    return await defaultTip(pool);
  }
  return trusted?.changed
    ? undefined
    : await gitWith(pool)([
        "rev-parse",
        "--verify",
        "--quiet",
        `${ref}^{commit}`,
      ]).then(
        (tip) => tip.trim(),
        () => undefined
      );
};

/** One pool's trust is looked at and moved on by one at a time. */
const trusting = makeKeyedLock();

const isIn = async (
  pool: string,
  commit: string,
  head: string
): Promise<boolean> =>
  (await gitRan(pool, ["merge-base", "--is-ancestor", commit, head])).code ===
  0;

/** What `pool` trusts once `branch` was `fetched` of its `origin`, a repository its forge may know by an id. */
const weighed = async (
  pool: string,
  origin: string,
  trusted: PoolTrust,
  fetched: OriginBranch
): Promise<PoolTrust> => {
  const { changed, ...kept } = trusted;
  const { known } = kept;
  const { id } = fetched;
  const confirmed = known?.id ?? kept.id;
  const asked = {
    ...fetched,
    // Said to be another by its id, it stays so while that can't be read.
    ...(id === undefined && changed?.id !== undefined
      ? { id: changed.id }
      : {}),
    origin: repoIdentity(origin),
  };
  if (id !== undefined && confirmed !== undefined) {
    return id === confirmed ? fetched : { ...(known ?? kept), changed: asked };
  }
  const isHeld = asked.id === id && (await isIn(pool, kept.head, fetched.head));
  if (!isHeld) {
    return { ...kept, changed: asked };
  }
  const before =
    known ?? (kept.id === undefined ? undefined : { ...kept, id: kept.id });
  return {
    ...fetched,
    ...(id === undefined && before ? { known: before } : {}),
  };
};

/**
 * What `branch`, the default one of `pool`'s `origin`, was fetched at, trusted
 * from now on where origin is the repository it was; the branch and commit
 * that are trusted then. Where it may be another, the last one trusted under
 * its known id is, and the person is told (hub changed-origins.ts). The first
 * there is trusted as it is, and so is a repository of the hub's or a
 * folder's, whose address nobody else can come to have.
 */
export const trustFetched = (
  pool: string,
  origin: string,
  branch: string
): Promise<OriginBranch> =>
  trusting.run(pool, async () => {
    const head = (
      await gitWith(pool)([
        "rev-parse",
        "--verify",
        `refs/remotes/origin/${branch}^{commit}`,
      ])
    ).trim();
    const trusted = await trustOf(pool);
    const isNamed = isNetworkRemote(origin) && !isHubRemote(origin);
    const isTrusted =
      trusted?.head === head && trusted.branch === branch && !trusted.changed;
    if (isTrusted && (trusted.id !== undefined || !isNamed)) {
      return trusted;
    }
    // Asked after the fetch: what was fetched is of this repository, or of one before it.
    const id = isNamed ? await repositoryId(origin) : undefined;
    const fetched = { branch, head, ...(id === undefined ? {} : { id }) };
    const now: PoolTrust =
      trusted && isNamed
        ? await weighed(pool, origin, trusted, fetched)
        : fetched;
    const { changed } = now;
    if (
      changed &&
      (changed.id !== trusted?.changed?.id ||
        changed.head !== trusted?.changed?.head)
    ) {
      console.warn(
        `[default-branch] ${changed.origin} may be another repository than it was (${now.id ?? "no id"} at ${now.head}, now ${changed.id ?? "no id"} at ${changed.head}): ${pool} is at ${now.head} until the person says it is the same project`
      );
    }
    await writeTrust(pool, now);
    return now;
  });

/** The person says that what stands at an origin's address is the same project: trusted as they were told of it, or as its history has gone on since. */
export const trustOrigin = async ({
  head,
  id,
  pool,
}: ChangedOrigin): Promise<void> => {
  if (!isPoolPath(pool)) {
    throw new Error(`${pool} is no object pool`);
  }
  await trusting.run(pool, async () => {
    const { changed } = (await trustOf(pool)) ?? {};
    if (!changed) {
      return;
    }
    const { origin, ...now } = changed;
    const isTold =
      (now.id ?? null) === id &&
      (id !== null || (await isIn(pool, head, now.head)));
    if (!isTold) {
      throw new Error(originTrustWords.changedAgain);
    }
    await writeTrust(pool, now);
    console.info(
      `[default-branch] ${origin} is the same project, as the person says: ${pool} goes on at ${now.head}`
    );
  });
  tellMoved(pool);
};

/**
 * The default branch's commit in `pool`, and those of its history that the
 * own commits of `commit` begin at, as `git` reads them; none for a commit it
 * holds.
 */
export const basesOf = async (
  pool: string,
  git: Git,
  commit: string
): Promise<string[]> => {
  const tip = await defaultTip(pool);
  if (tip === undefined) {
    throw new Error(`${pool} no longer holds its origin's default branch`);
  }
  const listed = (await git(["rev-list", "--boundary", commit, "--not", tip]))
    .split("\n")
    .filter(Boolean);
  return listed.length === 0
    ? []
    : [
        ...new Set([
          tip,
          ...listed
            .filter((line) => line.startsWith("-"))
            .map((line) => line.slice(1)),
        ]),
      ];
};

/** origin's default branch fetched into `pool`, which workspace `id` borrows from, as it is now, and trusted where that is the repository it was ({@link trustFetched}); one that can't be reached leaves it as last fetched, which the log says, with who goes by that copy (`goesBy`). */
export const refreshDefaultBranch = async (
  id: string,
  pool: string,
  goesBy: string
): Promise<void> => {
  const { foreign, origin } = (await createRecordOf(id)) ?? {};
  if (origin === undefined) {
    return;
  }
  const branch =
    (await trustOf(pool))?.branch ??
    (await gitWith(pool)(["symbolic-ref", DEFAULT_BRANCH]))
      .trim()
      .slice("refs/remotes/origin/".length);
  const isFetched = await poolFirst(
    id,
    origin,
    [`+refs/heads/${branch}:refs/remotes/origin/${branch}`],
    originGitEnv(origin, foreign),
    `the fetch of origin's default branch failed, so ${goesBy} the copy of it last fetched`
  );
  if (isFetched) {
    await trustFetched(pool, origin, branch);
  }
};

/** The pools whose default branch is being fetched behind a session's start. */
const refreshing = new Set<string>();

const moved = new Set<(pool: string) => void>();

const tellMoved = (pool: string): void => {
  for (const hear of moved) {
    hear(pool);
  }
};

/** `hear` told of each pool whose default branch {@link refreshBehind} or the person's word moved; the answer stops telling it. */
export const onBranchMoved = (hear: (pool: string) => void): (() => void) => {
  moved.add(hear);
  return () => {
    moved.delete(hear);
  };
};

/** {@link refreshDefaultBranch} with nobody waiting for it: one at a time for each pool, whoever asks meanwhile. Whoever listens hears where it moved the branch ({@link onBranchMoved}). */
export const refreshBehind = (id: string, pool: string): void => {
  if (refreshing.has(pool)) {
    return;
  }
  refreshing.add(pool);
  const run = async (): Promise<void> => {
    try {
      const before = await defaultTip(pool);
      await refreshDefaultBranch(
        id,
        pool,
        "its sessions run the repository's hooks from"
      );
      if ((await defaultTip(pool)) !== before) {
        tellMoved(pool);
      }
    } finally {
      refreshing.delete(pool);
    }
  };
  detach(run(), "refreshBehind");
};
