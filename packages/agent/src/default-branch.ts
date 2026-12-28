/**
 * origin's default branch as this host's object pool holds it (core
 * object-pool.ts), and how git reads a commit there: what is judged by it
 * (own-config.ts) and what is run from it
 * (harnesses/claude-repository-hooks.ts) read the same one. The agent alone
 * writes a pool, by fetching from origin, so nothing here is a workspace's
 * word: neither its files, nor its branch, nor what its own repository says
 * origin holds.
 */
import { detach } from "@cawco/core/detach";
import { createRecordOf } from "@cawco/core/object-pool";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { type ByteRan, type Bytes, runBytes } from "./byte-names";
import { hubGitEnv, isHubRemote } from "./git/hub-remote";
import { poolFirst } from "./object-pool";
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

/** origin's default branch, as the pool names it. */
const DEFAULT_BRANCH = "refs/remotes/origin/HEAD";

/** The commit origin's default branch is at in `pool`; undefined where the pool holds none. */
export const defaultTip = (pool: string): Promise<string | undefined> =>
  gitWith(pool)([
    "rev-parse",
    "--verify",
    "--quiet",
    `${DEFAULT_BRANCH}^{commit}`,
  ]).then(
    (tip) => tip.trim(),
    () => undefined
  );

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

/** origin's default branch fetched into `pool`, which workspace `id` borrows from, as it is now; one that can't be reached leaves it as last fetched, which the log says, with who goes by that copy (`goesBy`). */
export const refreshDefaultBranch = async (
  id: string,
  pool: string,
  goesBy: string
): Promise<void> => {
  const { origin } = (await createRecordOf(id)) ?? {};
  if (origin === undefined) {
    return;
  }
  const at = (await gitWith(pool)(["symbolic-ref", DEFAULT_BRANCH])).trim();
  const branch = at.slice("refs/remotes/origin/".length);
  await poolFirst(
    id,
    origin,
    [`+refs/heads/${branch}:${at}`],
    isHubRemote(origin) ? hubGitEnv(origin) : hostEnvironment(),
    `the fetch of origin's default branch failed, so ${goesBy} the copy of it last fetched`
  );
};

/** The pools whose default branch is being fetched behind a session's start. */
const refreshing = new Set<string>();

const moved = new Set<(pool: string) => void>();

/** `hear` told of each pool whose default branch {@link refreshBehind} found moved; the answer stops telling it. */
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
        for (const hear of moved) {
          hear(pool);
        }
      }
    } finally {
      refreshing.delete(pool);
    }
  };
  detach(run(), "refreshBehind");
};
