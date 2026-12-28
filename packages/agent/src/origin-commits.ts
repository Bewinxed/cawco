/**
 * The commits of a workspace's origin on GitHub, read on this host: from the
 * object pool its clone borrows (object-pool.ts), which holds what this host
 * fetched from origin and no session writes, so an id there names what it
 * names on GitHub. The clone's own objects are its session's to write, and are
 * not asked. A commit the pool lacks is fetched into it by its id.
 */
import { createRecordOf, isPoolPath } from "@cawco/core/object-pool";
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
} from "./default-branch";
import { oldHistoryIn } from "./git/old-history";
import { hostGitEnv } from "./hub-git";
import { poolFirst } from "./object-pool";

/** The origin of `workspace` as this host's pool holds it; undefined where it isn't on GitHub, or there is no pool that holds its default branch. */
export const originCommits = async ({ id }: WorkspaceRef) => {
  const { origin, pool } = (await createRecordOf(id)) ?? {};
  const [host, ...path] = origin ? repoIdentity(origin).split("/") : [];
  if (
    !(origin && pool && isPoolPath(pool)) ||
    host !== "github.com" ||
    (await defaultTip(pool)) === undefined
  ) {
    return;
  }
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
    await poolFirst(
      id,
      origin,
      [oid],
      await hostGitEnv(),
      `${oid} was not fetched from origin, so no call that names it goes to GitHub`
    );
    return await held(oid);
  };
  return {
    commitOf,
    /** The default branch asked of origin again. */
    refresh: () =>
      refreshDefaultBranch(id, pool, "what a call puts on GitHub is judged by"),
    /** Its path in GitHub's API, in small letters. */
    repo: `repos/${path.join("/")}`,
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

/** What {@link originCommits} reads. */
export type OriginCommits = NonNullable<
  Awaited<ReturnType<typeof originCommits>>
>;
