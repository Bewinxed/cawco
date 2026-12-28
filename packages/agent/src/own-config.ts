/**
 * Which of a harness's project config the commits of a workspace change.
 *
 * A host harness loads it at a session's start, outside any boundary: hooks,
 * plugins, servers, skills. No workspace writes it (core clone-denies.ts), and
 * no commit of one brings it into a worktree or onto origin either: a commit
 * is made from git's index, with no file written. So every commit a workspace
 * made is judged where it comes to count: before this host checks it out (a
 * workspace cut again, workspace.ts `createNow`; one put at another's commit,
 * `workspaceAt`; a landing's move, hub-command.ts), before the git door
 * sends it (hub-git.ts), and before a call to a forge's API that puts it on a
 * branch there goes (forge-judge.ts).
 *
 * What it is judged by is this host's own: origin's default branch as the
 * object pool holds it, which no session writes. A workspace's own repository
 * says nothing here of what origin holds. It lends its objects alone, read as
 * the checkout reads them, and each config file's content is held to its id.
 */
import { posix } from "node:path";
import { HARNESS_CONFIG, HARNESS_INSTRUCTIONS } from "@cawco/core/clone-denies";
import { createRecordOf, isPoolPath } from "@cawco/core/object-pool";
import { repositoryConfigProblem } from "@cawco/core/safe-git";
import { ownConfigWords } from "@cawco/core/words/own-config";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import type { Bytes } from "./byte-names";
import {
  basesOf,
  contentsOf,
  defaultTip,
  EMPTY,
  type Entry,
  type Git,
  gitWith,
  refreshDefaultBranch,
  type Tree,
  treeOf,
} from "./default-branch";
import { copyPathSync } from "./layer";
import { nameBytes } from "./text-names";
import { rootConfigPaths } from "./worktree-guard";

/** For a git that this host has write a commit's files into a workspace: each object by its own id, whatever refs the workspace has that name others for it (git-replace(1)), as the commit was judged. */
export const OWN_OBJECTS = { GIT_NO_REPLACE_OBJECTS: "1" } as const;

/** `text` as a disk may take it that tells neither letters' case nor their form apart. */
const folded = (text: string): string =>
  text.normalize("NFD").toUpperCase().toLowerCase();

/** Every folder over `path`, the outermost first, and `path` itself. */
const downTo = (path: string): string[] =>
  path.split("/").map((_, at, parts) => parts.slice(0, at + 1).join("/"));

/** Names of paths, each by its parts, by the first of them. */
type ByFirst = ReadonlyMap<string, readonly (readonly string[])[]>;

const byFirst = (names: readonly string[]): ByFirst =>
  Map.groupBy(
    names.map((name) => folded(name).split("/")),
    ([first = ""]) => first
  );

/** Whether `parts`, from `from` on, is a path of `names`, in one, or a folder over one. */
const isAt = (names: ByFirst, parts: readonly string[], from: number) =>
  names
    .get(parts[from] ?? "")
    ?.some((name) =>
      name.every(
        (part, at) => from + at >= parts.length || part === parts[from + at]
      )
    ) === true;

/** What tells a path of `names` at any depth or of `atRoot` from the root, what is in one, and a folder over one, where anything but a folder decides what is behind it. */
const tellerOf = (names: readonly string[], atRoot: readonly string[]) => {
  const anywhere = byFirst(names);
  const root = byFirst(atRoot);
  return (path: string): boolean => {
    const parts = folded(path).split("/");
    return (
      isAt(root, parts, 0) ||
      parts.some((_, from) => isAt(anywhere, parts, from))
    );
  };
};

/** What tells a path that a harness reads as config: core's `HARNESS_CONFIG` at any depth, `atRoot` from the root ({@link tellerOf}). What the commits of every workspace are judged by. */
const namesOf = (atRoot: readonly string[]) => tellerOf(HARNESS_CONFIG, atRoot);

/** What tells a path that a workspace whose origin only a session named has off its disk: config as {@link namesOf} tells it, and every harness's instruction files and folders at any depth (core `HARNESS_INSTRUCTIONS`). */
const withheldOf = async (workspace: WorkspaceRef) =>
  tellerOf(
    [...HARNESS_CONFIG, ...HARNESS_INSTRUCTIONS],
    await rootConfigPaths(workspace)
  );

/** Where `text`, the link `link` of a tree, leads in the tree; undefined where it leads out of it. */
const ledTo = (link: string, text: string): string | undefined => {
  if (text.startsWith("/")) {
    return;
  }
  const to = posix.normalize(posix.join(posix.dirname(link), text));
  return to === ".." || to.startsWith("../") ? undefined : to;
};

const TRAILING_SLASHES = /\/+$/u;

/** What of a tree the place `place`, a path in it by its {@link folded} name, is: all that is there or in it, and each link on the way there, with the place that one leads to with what is left of the way. */
const lookedIn = (
  { entries, links }: Tree,
  place: string
): { on: string[]; paths: string[] } => {
  const over = new Set(downTo(place));
  const on: string[] = [];
  const paths: string[] = [];
  for (const [path, text] of links) {
    const name = folded(path);
    if (over.has(name)) {
      paths.push(path);
      on.push(ledTo(path, `${text}${place.slice(name.length)}`) ?? "");
    }
  }
  for (const path of entries.keys()) {
    const name = folded(path);
    if (place === "." || name === place || name.startsWith(`${place}/`)) {
      paths.push(path);
    }
  }
  return { on, paths };
};

/** The paths of `tree` that `isNamed` tells, and those that a link among them leads to, through any others. */
const configIn = (
  tree: Tree,
  isNamed: (path: string) => boolean
): Set<string> => {
  const found = new Set<string>();
  const seen = new Set([""]);
  let paths = [...tree.entries.keys()].filter(isNamed);
  while (paths.length > 0) {
    const next: string[] = [];
    for (const path of paths.filter((one) => !found.has(one))) {
      found.add(path);
      const text = tree.links.get(path);
      const places = [text === undefined ? "" : (ledTo(path, text) ?? "")];
      for (let to = places.pop(); to !== undefined; to = places.pop()) {
        const place = folded(to).replace(TRAILING_SLASHES, "");
        if (!seen.has(place)) {
          seen.add(place);
          const { on, paths: there } = lookedIn(tree, place);
          places.push(...on);
          next.push(...there);
        }
      }
    }
    paths = next;
  }
  return found;
};

const isSame = (one: Entry | undefined, other: Entry | undefined): boolean =>
  one?.mode === other?.mode && one?.oid === other?.oid;

/** The paths of config where `tree` has what none of `trusted` has there. */
const otherwiseIn = (
  tree: Tree,
  trusted: readonly Tree[],
  isNamed: (path: string) => boolean
): string[] => {
  const paths = configIn(tree, isNamed);
  // What one of them has and the tree hasn't is taken away there.
  for (const { entries } of trusted) {
    for (const path of entries.keys()) {
      if (!tree.entries.has(path) && isNamed(path)) {
        paths.add(path);
      }
    }
  }
  return [...paths]
    .filter((path) =>
      trusted.every(
        ({ entries }) => !isSame(tree.entries.get(path), entries.get(path))
      )
    )
    .sort();
};

/** Those of `paths` to put back first: the ones config goes by name. With a link among them gone, what it led to is an ordinary file again. */
const firstOf = (
  paths: readonly string[],
  isNamed: (path: string) => boolean
): readonly string[] => {
  const named = paths.filter(isNamed);
  return named.length > 0 ? named : paths;
};

/** An object's id over its content, by git's rule: in the object format of the id `like`. */
export const idOf = (content: Buffer, like: string): string =>
  new Bun.CryptoHasher(like.length === 40 ? "sha1" : "sha256")
    .update(`blob ${content.length}\0`)
    .update(content)
    .digest("hex");

/** Of `paths` of `tree`, those whose content, as `git` reads it, isn't what their id says. */
const mistoldIn = async (
  git: Git,
  { entries }: Tree,
  paths: Iterable<string>
): Promise<string[]> => {
  const files = [...paths].flatMap((path) => {
    const entry = entries.get(path);
    // A submodule's commit is no object of this repository.
    return entry && entry.mode !== "160000" ? [{ oid: entry.oid, path }] : [];
  });
  const contents = await contentsOf(
    git,
    files.map(({ oid }) => oid)
  );
  return files
    .filter(({ oid }) => {
      const content = contents.get(oid);
      return !content || idOf(content, oid) !== oid;
    })
    .map(({ path }) => path);
};

/** The paths of config, by those to put back first, where a commit's tree has what none of the `trusted` ones has. */
export type ConfigRule = (
  tree: Tree,
  trusted: readonly Tree[]
) => readonly string[];

/**
 * The rule the commits of `workspace` are judged by, for those that are read
 * elsewhere than in its repository. Undefined for one cut from no
 * repository, a person's own folder among them: what it sends is judged
 * nowhere.
 */
export const configRule = async (
  workspace: WorkspaceRef
): Promise<ConfigRule | undefined> => {
  const record = await createRecordOf(workspace.id);
  if (record?.origin === undefined && record?.pool === undefined) {
    return;
  }
  const isNamed = namesOf(await rootConfigPaths(workspace));
  return (tree, trusted) =>
    firstOf(otherwiseIn(tree, trusted, isNamed), isNamed);
};

/** What the commits of a workspace are judged by. */
interface Judge {
  /** git in the workspace's own repository, as a checkout there reads it. */
  clone: Git;
  isNamed: (path: string) => boolean;
  pool: string;
  /** git in the pool, with the workspace's objects after the pool's own. */
  poolFirst: Git;
}

/** The {@link Judge} of `workspace`; undefined where this host has no copy of its origin's default branch. Throws where git may not run in its repository. */
const judgeOf = async (workspace: WorkspaceRef): Promise<Judge | undefined> => {
  const record = await createRecordOf(workspace.id);
  const pool = record?.pool;
  if (!(pool && isPoolPath(pool))) {
    return;
  }
  const gitDir = `${copyPathSync(workspace.id, workspace.path)}/.git`;
  const problem = await repositoryConfigProblem(gitDir, pool);
  if (problem) {
    throw new Error(problem);
  }
  return (await defaultTip(pool))
    ? {
        clone: gitWith(gitDir),
        isNamed: namesOf(await rootConfigPaths(workspace)),
        pool,
        poolFirst: gitWith(pool, `${gitDir}/objects`),
      }
    : undefined;
};

/** What {@link judged} found: the paths, and the trees it read. */
interface Found {
  paths: string[];
  tree: Tree;
  trusted: Tree[];
}

const judged = async (judge: Judge, commit: string): Promise<Found> => {
  const bases = await basesOf(judge.pool, judge.poolFirst, commit);
  if (bases.length === 0) {
    return { paths: [], tree: EMPTY, trusted: [] };
  }
  const origin = gitWith(judge.pool);
  const tree = await treeOf(judge.clone, commit);
  const trusted = await Promise.all(bases.map((base) => treeOf(origin, base)));
  const paths = new Set(otherwiseIn(tree, trusted, judge.isNamed));
  for (const path of await mistoldIn(
    judge.clone,
    tree,
    configIn(tree, judge.isNamed)
  )) {
    paths.add(path);
  }
  return { paths: [...paths].sort(), tree, trusted };
};

/** The id of the commit `rev` names in the workspace's repository; undefined for what names none. */
const commitOf = (judge: Judge, rev: string): Promise<string | undefined> =>
  judge
    .clone([
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${rev}^{commit}`,
    ])
    .then(
      (id) => id.trim(),
      () => undefined
    );

/**
 * The harness project config that the commits `revs` of `workspace` change,
 * by path: every name of core's `HARNESS_CONFIG` at any depth and in any
 * letter case, and every path the clone's root is denied (the placed skills
 * and memory among them). A link there, or in place of a folder over it,
 * counts as well, and so does what it leads to: what is behind it is config,
 * whatever its name.
 *
 * A path counts where the commit has what neither origin's default branch
 * nor any commit of it that the workspace's own begin at has there, taken
 * away or put. The net change is what counts: one a later commit puts back is
 * none. What any other branch of origin holds is not known to be anyone's but
 * a workspace's. Asked once more of origin before anything is found.
 *
 * Undefined where this host has no copy of origin's default branch.
 */
const ownConfigChanges = async (
  workspace: WorkspaceRef,
  revs: readonly string[]
): Promise<string[] | undefined> => {
  const judge = await judgeOf(workspace);
  if (!judge) {
    return;
  }
  const changed = new Set<string>();
  let isFresh = false;
  for (const rev of revs) {
    const commit = await commitOf(judge, rev);
    if (commit === undefined) {
      throw new Error(`"${rev}" is no commit of workspace ${workspace.id}`);
    }
    let { paths } = await judged(judge, commit);
    if (paths.length > 0 && !isFresh) {
      isFresh = true;
      await refreshDefaultBranch(
        workspace.id,
        judge.pool,
        "what its commits change is judged by"
      );
      ({ paths } = await judged(judge, commit));
    }
    for (const path of firstOf(paths, judge.isNamed)) {
      changed.add(path);
    }
  }
  return [...changed].sort();
};

/**
 * Why the commits `revs` of `workspace` go nowhere: they change harness
 * project config ({@link ownConfigChanges}), or this host can't tell though
 * it cut the workspace from an origin. Undefined for commits that may go.
 */
export const configRefusal = async (
  workspace: WorkspaceRef,
  revs: readonly string[]
): Promise<string | undefined> => {
  const own = await ownConfigChanges(workspace, revs);
  if (own) {
    return own.length > 0 ? ownConfigWords.refused(own) : undefined;
  }
  // A stage's clone and a folder's view have no origin on record, and no session's harness starts at a commit there.
  const record = await createRecordOf(workspace.id);
  return record?.origin === undefined ? undefined : ownConfigWords.unknown;
};

/**
 * What each of `names`, the sources of a push of `workspace`, is by its id
 * in the workspace's repository, so that what is judged is what goes; or why
 * none of them goes ({@link configRefusal}). Commits are judged, and tags of
 * them. A workspace with no origin on record has no ids and no refusal.
 * Throws for a name git finds nothing by there, and where git can't answer.
 */
export const pushJudged = async (
  workspace: WorkspaceRef,
  names: readonly string[]
): Promise<{ ids: ReadonlyMap<string, string> } | { refused: string }> => {
  const ids = new Map<string, string>();
  if (names.length === 0) {
    return { ids };
  }
  const judge = await judgeOf(workspace);
  const commits: string[] = [];
  if (judge) {
    for (const name of names) {
      const id = (
        await judge.clone(["rev-parse", "--verify", "--end-of-options", name])
      ).trim();
      ids.set(name, id);
      const kind = await judge.clone(["cat-file", "-t", `${id}^{}`]);
      if (kind.trim() === "commit") {
        commits.push(id);
      }
    }
    if (commits.length === 0) {
      return { ids };
    }
  }
  const refused = await configRefusal(workspace, commits);
  return refused === undefined ? { ids } : { refused };
};

/** An entry of a tree as `git update-index --index-info` takes it; one of mode 0 is none, by an id as long as `commit`'s. */
const indexInfo = (
  commit: string,
  path: string,
  { mode, oid }: Entry = { mode: "0", oid: "0".repeat(commit.length) }
): Bytes => `${mode} ${oid}\t${nameBytes(path).toString("latin1")}\0`;

/** What of config a checkout has other than its commit does. */
export interface LaidConfig {
  /** The arguments and the input that have git's index say so; undefined where there is none. */
  index: { args: readonly string[]; input: Bytes } | undefined;
  /** `putBack`: as origin's default branch has it. `withheld`: not on the disk, and in no change git shows. */
  is: "putBack" | "withheld";
  paths: readonly string[];
}
const AS_COMMITTED: LaidConfig = {
  index: undefined,
  is: "putBack",
  paths: [],
};

/**
 * What a checkout of `commit` in `workspace` leaves off the disk: every path
 * of harness config and every instruction file a harness loads
 * ({@link withheldOf}), where only a session named its origin (core
 * object-pool.ts `foreign`), since then its default branch is nobody's word
 * for what a harness loads or follows. The commits keep it, so nothing of it
 * is taken away from the repository. Undefined for any other workspace.
 */
export const configWithheld = async (
  workspace: WorkspaceRef,
  commit: string
): Promise<LaidConfig | undefined> => {
  if (!(await createRecordOf(workspace.id))?.foreign) {
    return;
  }
  const judge = await judgeOf(workspace);
  if (!judge) {
    throw new Error(noDefaultBranch(workspace));
  }
  const { entries } = await treeOf(judge.clone, commit);
  const paths = [...entries.keys()].filter(await withheldOf(workspace)).sort();
  return paths.length === 0
    ? AS_COMMITTED
    : {
        index: {
          args: ["--skip-worktree", "--stdin"],
          input: paths
            .map((path) => `${nameBytes(path).toString("latin1")}\0`)
            .join(""),
        },
        is: "withheld",
        paths,
      };
};

/** Those of `paths` that `workspace` has only in its commits ({@link configWithheld}): harness config and instruction files; none for a workspace that isn't held so. */
export const withheldAmong = async (
  workspace: WorkspaceRef,
  paths: readonly string[]
): Promise<string[]> => {
  if (paths.length === 0 || !(await createRecordOf(workspace.id))?.foreign) {
    return [];
  }
  return paths.filter(await withheldOf(workspace));
};

const noDefaultBranch = ({ id }: WorkspaceRef): string =>
  `this machine has no copy of the default branch that workspace ${id} is cut from`;

/**
 * What a checkout of `commit` in `workspace`, just cut, has in place of the
 * config that its own commits change: each such path as origin's default
 * branch has it, or gone, as `git update-index -z --index-info` takes them.
 * What a link among them led to stays as it is once that one is gone
 * ({@link firstOf}). None where nothing of it is changed, or there is
 * no `commit`: the workspace begins at the default branch.
 */
export const configPutBack = async (
  workspace: WorkspaceRef,
  commit: string | undefined
): Promise<LaidConfig> => {
  if (commit === undefined) {
    return AS_COMMITTED;
  }
  const judge = await judgeOf(workspace);
  if (!judge) {
    throw new Error(noDefaultBranch(workspace));
  }
  const found = await judged(judge, commit);
  if (found.paths.length === 0) {
    return AS_COMMITTED;
  }
  const [tip = EMPTY] = found.trusted;
  const entries = new Map(found.tree.entries);
  const links = new Map(found.tree.links);
  const put = new Map<string, Entry | undefined>();
  for (let left = found.paths; left.length > 0;) {
    for (const path of firstOf(left, judge.isNamed)) {
      const entry = tip.entries.get(path);
      const link = tip.links.get(path);
      put.set(path, entry);
      if (entry) {
        entries.set(path, entry);
      } else {
        entries.delete(path);
      }
      if (link === undefined) {
        links.delete(path);
      } else {
        links.set(path, link);
      }
    }
    left = otherwiseIn({ entries, links }, found.trusted, judge.isNamed);
  }
  const gone = [...put].filter(([, entry]) => !entry);
  const back = [...put].filter(([, entry]) => entry);
  return {
    index: {
      args: ["--index-info"],
      input: [...gone, ...back]
        .map(([path, entry]) => indexInfo(commit, path, entry))
        .join(""),
    },
    is: "putBack",
    paths: [...put.keys()].sort(),
  };
};
