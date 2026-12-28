/**
 * The commits of a repository on a forge, read on this host with git, which
 * every forge speaks: from an object pool (object-pool.ts), which holds what
 * this host fetched from the repository and no session writes, so an id there
 * names what it names on the forge. A workspace's origin is read in the pool
 * its clone borrows; the clone's own objects are its session's to write, and
 * are not asked. Any other repository has a pool made for it, as a clone of it
 * would. A commit the pool lacks is fetched into it by its id.
 */
import { createRecordOf, isPoolPath, poolAt } from "@cawco/core/object-pool";
import { repoIdentity } from "@cawco/core/protocol";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import {
  basesOf,
  defaultTip,
  gitRan,
  gitWith,
  refreshDefaultBranch,
  type Standing,
  treeOf,
  trustFetched,
} from "./default-branch";
import { oldHistoryIn } from "./git/old-history";
import { gitLive } from "./git/run";
import { hostGitEnv } from "./hub-git";
import { fetchIntoPool, poolGitEnv, readyPool } from "./object-pool";

/** git in a pool that reaches the pool's origin, with this host's own credential. */
const reachingGit = async () => gitLive(poolGitEnv(await hostGitEnv()));

/** The commits of the repository that `pool`, which holds its default branch, is of. */
const commitsIn = (pool: string) => {
  const git = gitWith(pool);
  /** The commit that `oid`, a commit's id or a tag's, is in the pool. */
  const held = (oid: string): Promise<string | undefined> =>
    git(["rev-parse", "--verify", "--quiet", `${oid}^{commit}`]).then(
      (commit) => commit.trim(),
      () => undefined
    );
  /** {@link held}, fetched where the pool lacks it; undefined where origin gives none. */
  const commitOf = async (oid: string): Promise<string | undefined> => {
    const commit = await held(oid);
    if (commit !== undefined) {
      return commit;
    }
    try {
      await fetchIntoPool(pool, [oid], await reachingGit());
    } catch (error) {
      console.warn(
        `[forge-judge] ${oid} was not fetched into ${pool}, so no call that names it goes: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    return await held(oid);
  };
  return {
    commitOf,
    /** What `name`, a branch's, a tag's or a whole ref, is at there now: a branch before a tag. */
    refAt: async (name: string): Promise<string | undefined> => {
      const refs = name.startsWith("refs/")
        ? [name]
        : [`refs/heads/${name}`, `refs/tags/${name}`];
      const listed = await (
        await reachingGit()
      )(pool, "ls-remote", "origin", ...refs);
      // git takes each for a pattern, and lists what only ends like it too.
      const at = new Map(
        listed.split("\n").map((line) => {
          const [oid = "", ref = ""] = line.split("\t");
          return [ref, oid] as const;
        })
      );
      return refs.map((ref) => at.get(ref)).find(Boolean);
    },
    /** `commit`, or the default branch's own, and what it brings: asked too where `isChanged` on top of it. */
    standing: async (
      commit: string | undefined,
      isChanged: boolean
    ): Promise<Omit<Standing, "name">> => {
      const tip = await defaultTip(pool);
      const at = commit ?? tip;
      if (tip === undefined || at === undefined) {
        throw new Error(`${pool} no longer holds its origin's default branch`);
      }
      const bases = at === tip ? [] : await basesOf(pool, git, at);
      if (bases.length === 0 && !isChanged) {
        return { commit: at };
      }
      const [refused, tree, ...trusted] = await Promise.all([
        // Every commit of its own is asked, not the last one's files alone.
        oldHistoryIn(
          [at],
          async (args) => {
            const { code, stderr, stdout } = await gitRan(pool, args);
            return { code, err: stderr, out: stdout };
          },
          tip
        ),
        treeOf(git, at),
        ...(bases.length === 0 ? [...new Set([tip, at])] : bases).map((base) =>
          treeOf(git, base)
        ),
      ]);
      return {
        commit: at,
        own: { tree, trusted, ...(refused === undefined ? {} : { refused }) },
      };
    },
  };
};

/** What {@link commitsIn} reads. */
export type RepoCommits = ReturnType<typeof commitsIn>;

/** The port an http(s) URL names; undefined for any other, whose port says nothing of its forge's address. */
const portOf = (url: string): string | undefined => {
  const read = URL.parse(url);
  return read?.protocol.startsWith("http") ? read.port : undefined;
};

/** Whether two URLs of a repository, by any transport, are of the same one. */
const isSameRepo = (one: string, other: string): boolean => {
  const [port, otherPort] = [portOf(one), portOf(other)];
  return (
    repoIdentity(one) === repoIdentity(other) &&
    (port === undefined || otherPort === undefined || port === otherPort)
  );
};

/** The commits of a repository, and how its default branch is asked of it again: what was last fetched may be behind it. */
export interface Repo {
  commits: RepoCommits;
  refresh: () => Promise<void>;
}

/** The repository at `url` where it is `workspace`'s origin; undefined for another, or where no pool holds its default branch. */
export const originRepo = async (
  { id }: WorkspaceRef,
  url: string
): Promise<Repo | undefined> => {
  const { origin, pool } = (await createRecordOf(id)) ?? {};
  return origin &&
    isSameRepo(origin, url) &&
    pool &&
    isPoolPath(pool) &&
    (await defaultTip(pool)) !== undefined
    ? {
        commits: commitsIn(pool),
        refresh: () =>
          refreshDefaultBranch(
            id,
            pool,
            "what a call puts on its forge is judged by"
          ),
      }
    : undefined;
};

/** Any other repository, at `url`, in a pool of its own, made where there is none. Throws where git can't reach it. */
export const otherRepo = async (url: string): Promise<Repo> => {
  const pool = poolAt("sha1", url);
  const refresh = async (): Promise<void> => {
    const branch = await readyPool(
      { format: "sha1", origin: url, pool, seed: undefined },
      await reachingGit(),
      undefined
    );
    await trustFetched(pool, url, branch);
  };
  if ((await defaultTip(pool)) === undefined) {
    await refresh();
  }
  return { commits: commitsIn(pool), refresh };
};
