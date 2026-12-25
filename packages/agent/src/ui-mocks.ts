/**
 * A project's mock files on this machine (core ui-mocks.ts): put in every
 * tree CawCo cuts, saved from it, and merged with what landed since. The one
 * place here that runs git for them; the git itself is ui-mocks-shell.ts's.
 *
 * - {@link checkOutUiMocks}: a tree just cut gets the files that match its
 *   commit, or the ones it, or the workspace it is cut from, last had.
 * - {@link saveUiMocks}: a tree's folders as they stand, on the hub. Only
 *   once they are is the tree one that may go ({@link unsavedUiMocks}).
 * - {@link mergeUiMocks}: saved, then merged with what the branch's line
 *   holds for the commit a landing is about to put there. The hub joins the
 *   outcome to the line once the code is on the branch (hub ui-mocks.ts).
 * - {@link stepUiMocks}: the same for a checkout no workspace is, kept in
 *   step with the commit it is on.
 *
 * The hub's copy reaches a tree through the object pool its clone borrows
 * from (object-pool.ts), so a machine cut off from the hub has what it last
 * fetched, and a clone stores only what was made in it. A repository that
 * borrows none (the person's own) takes them itself. Every read and write of
 * a workspace's files runs inside its boundary while that is up, since what
 * writes them there could lead git on the host anywhere; the host pushes
 * from the clone's store, as the git door does (hub-git.ts).
 *
 * A tree with no mock files, in a project whose hub has none, costs one look
 * at what git ignores there and one request to the hub, and nothing of it is
 * written.
 */
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { readWithin } from "@cawco/core/bounded";
import { type UiMocksRepoKey, uiMocksRepo } from "@cawco/core/hub-repo";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { recordedPool } from "@cawco/core/object-pool";
import { lastOutput } from "@cawco/core/output-tail";
import { runLive } from "@cawco/core/run-captured";
import {
  repositoryConfigProblem,
  SAFE_GIT_ENV,
  SAFE_GIT_SHELL,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { secondsOf } from "@cawco/core/time";
import {
  SNAPSHOT_OF,
  UI_MOCKS_DIR,
  type UiMocksMerge,
  type UiMocksMerged,
  type UiMocksSaved,
  type UiMocksStep,
  type UiMocksStepped,
  type UiMocksTake,
  type UiMocksTree,
  uiMocksSnapshot,
} from "@cawco/core/ui-mocks";
import { checkoutId, uiMocksAtRef } from "@cawco/core/ui-mocks-tree";
import { gitWaitWords } from "@cawco/core/words/git-waits";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { systemProgram } from "@cawco/core/workspace-needs";
import { Effect, Schema } from "effect";
import { bytesOf, holdsFiles } from "./byte-names";
import { excludeUiMocks } from "./checkout-exclude";
import { runPromise } from "./daemon-runtime";
import { basicOf, withoutCredential } from "./git/hub-credential";
import { hubGitEnv, hubRepo, isHubRemote } from "./git/hub-remote";
import { GitExited, gitLive } from "./git/run";
import { runHubCommand } from "./hub-command";
import { fetchIntoPool, hostGitVersion, poolGitEnv } from "./object-pool";
import { fromPromise } from "./rejected";
import { repoTop } from "./repo-top";
import {
  MERGES_FROM,
  readOutcome,
  type UiMocksOutcome,
  type UiMocksRun,
  uiMocksScript,
  WRITTEN_MEANWHILE,
} from "./ui-mocks-shell";
import { cloneHolding } from "./workspace-records";

/** Where {@link UiMocksRun}s of a tree run: inside its boundary, or on this host. */
type Shell = (
  script: string
) => Promise<{ code: number; stderr: string; stdout: string }>;

/** Files written in the tree between a run's reading and its writing: run again, it reads them. */
class WrittenMeanwhile extends Schema.TaggedError<WrittenMeanwhile>()(
  "WrittenMeanwhile",
  { message: Schema.String }
) {}

/** Runs of one tree take turns: a snapshot at a turn's end and a landing's merge never meet. */
const trees = makeKeyedLock<string>();

/** Fetches into one repository or pool take turns. */
const fetches = makeKeyedLock<string>();

/** The exit a run that went quiet is given: git's own for a failure, never one of its answers. */
const WENT_QUIET = 128;

/** What each tree's snapshot on the hub is, as this agent last pushed it: one unchanged is not pushed again. */
const pushed = new Map<string, string>();

/** How often a run whose files were written meanwhile is run again. Ours: each reads what was written, so a second one is rare. */
const RUNS = 5;

/** How long the hub may take to say whether it holds a repository's mock files. Ours. */
const HUB_MS = 15_000;

/** The tree's files read and written by this host, once nothing inside a boundary can write them; for as long as the run works (run-captured.ts `runLive`), so no tree waits its turn behind one that never ends. */
const onHost =
  (path: string): Shell =>
  async (script) => {
    const ended = await runLive(
      [systemProgram("sh"), "-c", `${SAFE_GIT_SHELL}${script}`],
      { cwd: path, env: { ...hostEnvironment(), ...SAFE_GIT_ENV } }
    );
    if (ended.kind === "answered") {
      const { code, signalCode, stderr, stdout } = ended.value;
      return { code: signalCode ? WENT_QUIET : code, stderr, stdout };
    }
    return {
      code: WENT_QUIET,
      stderr: gitWaitWords.gitQuiet(
        "on the mock files",
        secondsOf(ended.after)
      ),
      stdout: "",
    };
  };

/** The tree's files read and written inside workspace `ref`'s boundary. */
const inside =
  (ref: WorkspaceRef): Shell =>
  async (script) => {
    const { exitCode, stderr, stdout } = await runHubCommand(
      ref.path,
      `${SAFE_GIT_SHELL}${script}`,
      undefined,
      ref
    );
    return { code: exitCode, stderr, stdout };
  };

/** What is under way in the tree right now runs it: a workspace's boundary for its clone, this host for any other checkout. */
const shellOf = async (path: string): Promise<Shell> => {
  const clone = await cloneHolding(path);
  return clone ? inside(clone) : onHost(path);
};

/** `run` in the tree by `shell`, again while its files are written under it. */
const ran = (shell: Shell, run: UiMocksRun): Promise<UiMocksOutcome> =>
  runPromise(
    fromPromise(() => shell(uiMocksScript(run))).pipe(
      Effect.flatMap(({ code, stderr, stdout }) => {
        if (code === 0) {
          return Effect.succeed(readOutcome(stdout));
        }
        const message = lastOutput(stderr) || `exit ${code}`;
        return code === WRITTEN_MEANWHILE
          ? Effect.fail(new WrittenMeanwhile({ message }))
          : Effect.die(new Error(message));
      }),
      Effect.retry({
        times: RUNS,
        while: (error) => error._tag === "WrittenMeanwhile",
      })
    )
  );

/** An untracked path that is a folder of mock files, or CawCo's folder that may hold one. */
const FOLDER = /^((?:.*\/)?)\.cawco\/(?:ui-mocks\/.*)?$/u;

/** git's exits that are an answer: 1, its no, and 128 where a name it was asked of is not there. */
const NO = [1];
const NOT_THERE = [1, 128];

/**
 * git in the tree at `path` on this host, reading: its stdout, or undefined
 * for an exit among `none`. Any other failure throws: a tree git could not
 * read is never one with no mock files. In a workspace's clone it runs only
 * while the clone's own config is one CawCo runs git under, as every git of
 * the host's there (git/run.ts `hostGit`).
 */
const readerOf = async (path: string) => {
  const clone = await cloneHolding(path);
  const problem = clone
    ? await repositoryConfigProblem(
        join(clone.path, ".git"),
        await recordedPool(clone.id)
      )
    : undefined;
  if (problem) {
    throw new Error(`git did not run in ${path}: ${problem}`);
  }
  const git = gitLive();
  return (
    args: readonly string[],
    none: readonly number[] = []
  ): Promise<string | undefined> =>
    git(path, ...args).catch((error: unknown): undefined => {
      if (error instanceof GitExited && none.includes(error.exitCode)) {
        return;
      }
      throw error;
    });
};

type Reader = Awaited<ReturnType<typeof readerOf>>;

/** The folders of mock files in the tree at `path`, from its root: those of its toolchain roots that hold any, as git lists what it does not track, ignored or not. */
const foldersIn = async (path: string, git: Reader): Promise<string[]> => {
  const others = ["ls-files", "-z", "--others", "--directory"];
  const listed = await Promise.all([
    git([...others, "--ignored", "--exclude-standard"]),
    git([...others, "--exclude-standard"]),
  ]);
  const roots = new Set(
    listed
      .flatMap((out) => out?.split("\0") ?? [])
      .flatMap((entry) => FOLDER.exec(entry)?.[1] ?? [])
  );
  const folders = await Promise.all(
    [...roots].map(async (root) => {
      const folder = `${root}${UI_MOCKS_DIR}`;
      const there = await lstat(join(path, folder)).catch(
        unlessGone(undefined)
      );
      return there?.isDirectory() &&
        (await holdsFiles(bytesOf(join(path, folder))))
        ? [folder]
        : [];
    })
  );
  return folders.flat().sort();
};

/** What the tree at `path` has of mock files: its folders, and what they last stood at; undefined when neither, a tree none of this is about. */
const looked = async (
  path: string,
  id: string,
  git: Reader
): Promise<{ at: string | undefined; folders: string[] } | undefined> => {
  const [folders, at] = await Promise.all([
    foldersIn(path, git),
    git(["rev-parse", "--quiet", "--verify", uiMocksAtRef(id)], NO),
  ]);
  return folders.length > 0 || at ? { at, folders } : undefined;
};

/** Why this machine's git cannot save or merge mock files, or nothing. */
const oldGit = async (path: string): Promise<string | undefined> => {
  const [major, minor] = await hostGitVersion(gitLive(), path);
  const [needsMajor, needsMinor] = MERGES_FROM;
  return major > needsMajor || (major === needsMajor && minor >= needsMinor)
    ? undefined
    : uiMocksWords.oldGit(`${major}.${minor}`, MERGES_FROM.join("."));
};

/** The hub's repository of the mock files of the repository at `path`, in project `projectId`: by its root commit, as a landing names it (hub landing.ts `ready`). */
const repoKeyOf = async (
  git: Reader,
  projectId: string
): Promise<UiMocksRepoKey> => {
  const root = await git([
    "rev-list",
    "--max-parents=0",
    "--first-parent",
    "HEAD",
  ]);
  if (!root) {
    throw new Error("its repository names no first commit");
  }
  return uiMocksRepo(projectId, root);
};

/**
 * Whether the hub holds `key`'s repository, asked before git is: git tells a
 * repository that is not there from a hub that is not only in words. A hub
 * from before mock files holds none.
 */
const hubHas = async (
  key: UiMocksRepoKey
): Promise<"away" | "none" | "there"> => {
  const read = await readWithin(HUB_MS, async (signal) => {
    // Protocol 2 answers with what it speaks, not every ref it has.
    const answer = await fetch(
      `${hubRepo(key)}/info/refs?service=git-upload-pack`,
      {
        headers: {
          authorization: `Basic ${basicOf()}`,
          "git-protocol": "version=2",
        },
        signal,
      }
    );
    await answer.arrayBuffer();
    return answer.status;
  }).catch(() => undefined);
  if (read?.kind !== "answered") {
    return "away";
  }
  switch (read.value) {
    case 200:
      return "there";
    case 404:
      return "none";
    default:
      return "away";
  }
};

/** What the hub holds of a repository's mock files, as this machine has it: a line's tip and a tree's snapshot, in objects the tree's git reads. */
interface OnHub {
  /** `away`: the hub did not answer, and these are from the last time it did. */
  reach: "away" | "none" | "there";
  snapshot: string | null;
  tip: string | null;
}

/**
 * {@link OnHub} for the tree at `path`, workspace `id`'s, fetched into the
 * pool its clone borrows from, or into the repository itself when it borrows
 * none. Each project's under names of its own, since one origin may be in
 * two.
 */
const onHub = async (
  { id, path }: { id: string; path: string },
  key: UiMocksRepoKey,
  want: { branch: string; snapshotOf?: string }
): Promise<OnHub> => {
  const reach = await hubHas(key);
  if (reach === "none") {
    return { reach, snapshot: null, tip: null };
  }
  const pool = await recordedPool(id);
  const under = `refs/cawco/ui-mocks/hub/${key.projectId}.${key.root}/`;
  const line = `${under}heads/${want.branch}`;
  const snapshot = want.snapshotOf && `${under}ws/${want.snapshotOf}`;
  const store = pool ?? path;
  if (reach === "there") {
    const url = hubRepo(key);
    // A pattern: one that matches nothing is no failure, as a name is.
    const refspecs = [
      `+refs/heads/*:${under}heads/*`,
      ...(want.snapshotOf
        ? [`+${uiMocksSnapshot(want.snapshotOf)}*:${snapshot}*`]
        : []),
    ];
    const env = hubGitEnv(url);
    const brought = pool
      ? await fetchIntoPool(pool, refspecs, gitLive(poolGitEnv(env)), url)
      : await fetches.run(path, async () => {
          await gitLive(env)(
            path,
            "fetch",
            "--quiet",
            "--no-tags",
            "--prune",
            "--no-write-fetch-head",
            url,
            ...refspecs
          );
          return true;
        });
    if (!brought) {
      throw new Error(`the object pool ${pool} is gone`);
    }
  }
  const inStore = await readerOf(store);
  const read = async (ref: string | undefined): Promise<string | null> =>
    (ref &&
      (await inStore(
        ["rev-parse", "--quiet", "--verify", `${ref}^{commit}`],
        NO
      ))) ||
    null;
  return { reach, snapshot: await read(snapshot), tip: await read(line) };
};

/** `commit` made tree `id`'s snapshot on the hub, sent from the store of the repository at `path`. */
const push = async (
  { id, path }: { id: string; path: string },
  key: UiMocksRepoKey,
  commit: string
): Promise<void> => {
  if (pushed.get(id) === commit) {
    return;
  }
  const clone = await cloneHolding(path);
  const problem = clone
    ? await repositoryConfigProblem(
        join(clone.path, ".git"),
        await recordedPool(clone.id)
      )
    : undefined;
  if (problem) {
    throw new Error(problem);
  }
  const url = hubRepo(key);
  await gitLive(hubGitEnv(url))(
    path,
    "push",
    "--quiet",
    "--no-verify",
    "--force",
    url,
    `${commit}:${uiMocksSnapshot(id)}`
  );
  pushed.set(id, commit);
};

/** `error` in one line, with no credential in it. */
const said = (error: unknown): string =>
  withoutCredential(error instanceof Error ? error.message : String(error))
    .trim()
    .replaceAll(/\s*\n\s*/gu, " ");

/** The tree's folders snapshotted by `shell`: the commit to have on the hub and the repository there, or the answer that there is none, or none that can be made. */
const snapshotted = async (
  { id, path, projectId }: UiMocksTree,
  shell: () => Promise<Shell>
): Promise<UiMocksSaved | { commit: string; key: UiMocksRepoKey }> => {
  if (!(await lstat(path).catch(unlessGone(undefined)))) {
    return { kind: "none" };
  }
  const git = await readerOf(path);
  const found = await looked(path, id, git);
  if (!(found && (projectId || found.folders.length > 0))) {
    return { kind: "none" };
  }
  if (!projectId) {
    return { kind: "kept", why: uiMocksWords.noProject(found.folders) };
  }
  const old = await oldGit(path);
  if (old) {
    return { kind: "kept", why: old };
  }
  await excludeUiMocks(path);
  const { commit, own } = await ran(await shell(), {
    does: "snapshot",
    folders: found.folders,
    id,
  });
  return own && commit
    ? { commit, key: await repoKeyOf(git, projectId) }
    : { kind: "none" };
};

/** {@link saveUiMocks}, its files read by `shell`, in the tree's turn: whatever fails is why they are still here alone. */
const saved = async (
  tree: UiMocksTree,
  shell: () => Promise<Shell>
): Promise<UiMocksSaved> => {
  let snapshot: Awaited<ReturnType<typeof snapshotted>>;
  try {
    snapshot = await snapshotted(tree, shell);
  } catch (error) {
    return { kind: "kept", why: uiMocksWords.unread(said(error)) };
  }
  if ("kind" in snapshot) {
    return snapshot;
  }
  const { commit, key } = snapshot;
  try {
    await push(tree, key, commit);
  } catch (error) {
    return {
      kind: "kept",
      why:
        (await hubHas(key)) === "away"
          ? uiMocksWords.hubAway
          : uiMocksWords.unpushed(said(error)),
    };
  }
  return { kind: "saved" };
};

/**
 * {@link CONTROL_UI_MOCKS_SAVE}: the tree's mock files as they stand, on the
 * hub. A tree with no change of its own to them has nothing to save. Never
 * throws: what kept them here is the answer.
 */
export const saveUiMocks = (tree: UiMocksTree): Promise<UiMocksSaved> =>
  trees.run(tree.id, () => saved(tree, () => shellOf(tree.path)));

/**
 * {@link saveUiMocks} of a workspace whose boundary is closed, read by this
 * host, right before its clone goes: why the hub does not hold its mock files
 * and where they are, or nothing when none is only here. `forGood`, whether
 * a later try can end otherwise: a machine whose git is too old, or a
 * session in no project, has them carried off with a discard.
 */
export const unsavedUiMocks = (
  tree: UiMocksTree
): Promise<{ folders: string[]; forGood: boolean; why: string } | undefined> =>
  trees.run(tree.id, async () => {
    // The clone goes on the hub's word, asked now, not on what this agent
    // remembers sending it.
    pushed.delete(tree.id);
    const outcome = await saved(tree, async () => onHost(tree.path));
    if (outcome.kind !== "kept") {
      return;
    }
    const forGood = !tree.projectId || (await oldGit(tree.path)) !== undefined;
    return {
      // What a discard carries off as it lies: only one no later try saves.
      folders: forGood
        ? (await foldersIn(tree.path, await readerOf(tree.path))).map(
            (folder) => `${folder}/`
          )
        : [],
      forGood,
      why: outcome.why,
    };
  });

/** Where a tree's mock files come from: the line of `branch`, or first the snapshots of workspace `from`, whole when that is the tree itself. */
interface GivenFrom {
  branch: string;
  from?: string;
}

/** {@link checkOutUiMocks}, which may throw, in the tree's turn, its files written by `shell`. */
const given = async (
  { id, path }: UiMocksTree,
  projectId: string,
  { branch, from }: GivenFrom,
  shell: () => Promise<Shell>
): Promise<void> => {
  const git = await readerOf(path);
  const key = await repoKeyOf(git, projectId);
  const { reach, snapshot, tip } = await onHub({ id, path }, key, {
    branch,
    ...(from ? { snapshotOf: from } : {}),
  });
  if (reach === "away") {
    console.warn(
      `[ui-mocks] ${id}: the hub did not answer, so its mock files are as this machine last had them${tip || snapshot ? "" : ", which is none"}`
    );
  }
  if (!(snapshot || tip)) {
    return;
  }
  const old = await oldGit(path);
  if (old) {
    throw new Error(old);
  }
  await excludeUiMocks(path);
  const [folders, head] = await Promise.all([
    foldersIn(path, git),
    git(["rev-parse", "--verify", "HEAD"]),
  ]);
  const { at } = await ran(await shell(), {
    again: from === id,
    commit: head ?? "HEAD",
    does: "check out",
    folders,
    id,
    snapshot,
    tip,
  });
  console.info(
    `[ui-mocks] ${id}: ${at ? `its mock files are those of ${at}` : "its commit has no mock files outside git"}`
  );
};

/**
 * A tree just cut, with nothing running in it, given the mock files of the
 * commit it is on: the snapshot of workspace `from` when it is cut from that
 * one, whole when it is the same workspace again (`from` its own id), else
 * what the line of `branch` holds for the commit. A repository with none on
 * the hub gets none. A hub that does not answer leaves what this machine
 * last fetched. Never throws: a cut stands without them, the log says why,
 * and its landing brings them.
 */
export const checkOutUiMocks = async (
  tree: UiMocksTree,
  from: GivenFrom,
  shell: () => Promise<Shell> = async () => onHost(tree.path)
): Promise<void> => {
  const { id, path, projectId } = tree;
  if (!projectId) {
    return;
  }
  await trees
    .run(id, () => given(tree, projectId, from, shell))
    .catch((error: unknown) =>
      console.warn(
        `[ui-mocks] ${id}: its mock files were not put in ${path}, and its landing brings them: ${said(error)}`
      )
    );
};

/** {@link checkOutUiMocks} for a workspace moved to another's commit while its boundary runs: the newest snapshot of `from` for that commit, else the line's. */
export const moveUiMocks = (
  tree: UiMocksTree,
  branch: string,
  from: string
): Promise<void> =>
  checkOutUiMocks(tree, { branch, from }, () => shellOf(tree.path));

/** {@link CONTROL_UI_MOCKS_TAKE}: {@link moveUiMocks} once more, for a tree another workspace's work is judged in. Throws when it could not: the files there are not that work's. */
export const takeUiMocks = async (
  tree: UiMocksTree,
  from: UiMocksTake
): Promise<void> => {
  const { id, path, projectId } = tree;
  if (projectId) {
    await trees.run(id, () =>
      given(tree, projectId, from, () => shellOf(path))
    );
  }
};

/** What a merge of `outcome`, on the hub now, answers: conflicted, nothing new, or ready to join. */
const mergedOf = (
  { commit, conflict, line, own }: UiMocksOutcome,
  key: UiMocksRepoKey,
  tip: string | null
): UiMocksMerged => {
  if (conflict) {
    return { kind: "conflict", ...conflict };
  }
  return own && commit
    ? { commit, kind: "ready", line, root: key.root, tip }
    : { kind: "none" };
};

/** A merge's look at the tree and the hub: what there is to merge, or its answer when there is nothing, or no way. */
const toMerge = async (
  { id, path, projectId }: UiMocksTree,
  branch: string
): Promise<
  | { answer: UiMocksMerged }
  | { folders: string[]; key: UiMocksRepoKey; tip: string | null }
> => {
  const git = await readerOf(path);
  const found = await looked(path, id, git);
  if (!projectId) {
    return {
      answer: found?.folders.length
        ? { kind: "kept", why: uiMocksWords.noProject(found.folders) }
        : { kind: "none" },
    };
  }
  const key = await repoKeyOf(git, projectId);
  const { reach, tip } = await onHub({ id, path }, key, { branch });
  if (!(found || tip)) {
    return { answer: { kind: "none" } };
  }
  const old = await oldGit(path);
  if (old) {
    return {
      answer: found ? { kind: "kept", why: old } : { kind: "none" },
    };
  }
  if (reach === "away") {
    throw new Error(
      `the hub did not answer for the mock files of ${path}, so nothing was merged. Try again.`
    );
  }
  await excludeUiMocks(path);
  return { folders: found?.folders ?? [], key, tip };
};

/**
 * {@link CONTROL_UI_MOCKS_MERGE}: the tree's mock files saved, then merged
 * with those the branch's line holds for commit `onto`, on the hub as its
 * snapshot. What the line held is read before the merge, so the hub joins
 * the outcome only to the line as it was read ({@link UiMocksReady} `tip`).
 */
export const mergeUiMocks = (
  tree: UiMocksTree,
  { branch, onto, place }: UiMocksMerge
): Promise<UiMocksMerged> =>
  trees.run(tree.id, async () => {
    const has = await toMerge(tree, branch);
    if ("answer" in has) {
      return has.answer;
    }
    const { folders, key, tip } = has;
    const outcome = await ran(await shellOf(tree.path), {
      does: "merge",
      folders,
      id: tree.id,
      onto,
      place,
      tip,
    });
    if (outcome.commit && (outcome.own || outcome.conflict)) {
      await push(tree, key, outcome.commit);
    }
    return mergedOf(outcome, key, tip);
  });

/** The branch of `origin` a checkout's code goes to: its branch's upstream, else the remote's default one. */
const branchOf = async (git: Reader): Promise<string | undefined> => {
  const named = await Promise.all([
    git(["rev-parse", "--symbolic-full-name", "@{upstream}"], NOT_THERE),
    git(["symbolic-ref", "refs/remotes/origin/HEAD"], NOT_THERE),
  ]);
  return named.map((ref) => REMOTE_BRANCH.exec(ref ?? "")?.[1]).find(Boolean);
};

const REMOTE_BRANCH = /^refs\/remotes\/origin\/(?!HEAD$)(.+)$/u;

/**
 * The commit of `branch` on `origin` the checkout's code is on already: its
 * HEAD is in the branch as fetched now, and it has changed no tracked file.
 * Undefined while its code is only here, or `origin` does not answer.
 */
const landedOn = async (
  top: string,
  branch: string,
  git: Reader
): Promise<string | undefined> => {
  if (await git(["status", "--porcelain", "--untracked-files=no"])) {
    return;
  }
  const origin = await git(["remote", "get-url", "origin"]);
  const ref = `refs/remotes/origin/${branch}`;
  const fetched = await gitLive(
    origin && isHubRemote(origin) ? hubGitEnv(origin) : hostEnvironment()
  )(
    top,
    "fetch",
    "--quiet",
    "--no-tags",
    "--no-write-fetch-head",
    "origin",
    `+refs/heads/${branch}:${ref}`
  ).then(
    () => true,
    () => false
  );
  if (!fetched) {
    return;
  }
  const holds = await git(["merge-base", "--is-ancestor", "HEAD", ref], NO);
  return holds === undefined ? undefined : await git(["rev-parse", ref]);
};

/** The mock files of the checkout at `top`, for whoever shows what it changed: its folders, and the line's commit its own are a change of; null for the first a project has. */
export interface UiMocksHere {
  base: string | null;
  folders: string[];
}

/** {@link UiMocksHere} of the checkout at `top`; undefined for one with none. */
export const uiMocksHere = async (
  top: string
): Promise<UiMocksHere | undefined> => {
  const clone = await cloneHolding(top);
  const git = await readerOf(top);
  const found = await looked(top, clone?.id ?? (await checkoutId(top)), git);
  if (!found) {
    return;
  }
  // Snapshots alone name a tree: the newest without is the line's.
  const base = found.at
    ? await git([
        "log",
        "-1",
        "--format=%H",
        "--invert-grep",
        `--grep=^${SNAPSHOT_OF}: `,
        found.at,
      ])
    : undefined;
  return { base: base || null, folders: found.folders };
};

/** The mock files on disk told to the index `$GIT_INDEX_FILE` names, as git's own untracked files are for a diff of them. */
export const uiMocksAdded = ({ folders }: UiMocksHere): string =>
  `git --literal-pathspecs ls-files -z --others -- ${folders.map(shellQuote).join(" ")} | git --literal-pathspecs add --intent-to-add --force --ignore-errors --pathspec-from-file=- --pathspec-file-nul >/dev/null 2>&1`;

/**
 * The mock files the checkout at `top` changed since the line's it was given
 * ({@link UiMocksHere}), by path from its root: git's status says nothing of
 * them, being ignored. `run` runs a script of git's wherever the tree may be
 * read; none are said where that failed.
 */
export const uiMocksChanged = async (
  top: string,
  run: (script: string) => Promise<{ exitCode: number; stdout: string }>
): Promise<string[]> => {
  const mocks = await uiMocksHere(top);
  if (!mocks) {
    return [];
  }
  const { exitCode, stdout } = await run(
    [
      `cd ${shellQuote(top)} || exit`,
      `index=$(mktemp "\${TMPDIR:-/tmp}/cawco-index.XXXXXX") || exit`,
      "trap 'rm -f \"$index\"' EXIT",
      'rm -f "$index"; export GIT_INDEX_FILE="$index"',
      uiMocksAdded(mocks),
      `base=${mocks.base ?? "$(git hash-object -t tree /dev/null)"}`,
      'git diff --name-only -z --no-ext-diff --no-relative "$base" --',
    ].join("\n")
  );
  return exitCode === 0 ? stdout.split("\0").filter(Boolean) : [];
};

/**
 * {@link CONTROL_UI_MOCKS_STEP}: a checkout CawCo cut no workspace of, given
 * the mock files of the commit it is on, and its own saved and merged with
 * them. Its changes join the line once its code is on the branch: a checkout
 * nobody lands from has only that to go by. They are merged for the join
 * with the line as its branch on `origin` has it, which the checkout itself
 * may be behind.
 */
export const stepUiMocks = async ({
  path,
  projectId,
}: UiMocksStep): Promise<UiMocksStepped> => {
  const nothing: UiMocksStepped = { landed: null, merged: { kind: "none" } };
  const top = await repoTop(path);
  if (!top) {
    return nothing;
  }
  const git = await readerOf(top);
  const [branch, head] = await Promise.all([
    branchOf(git),
    // Nothing on a branch with no commit yet.
    git(["rev-parse", "--quiet", "--verify", "HEAD"], NO),
  ]);
  if (!(branch && head)) {
    return nothing;
  }
  const tree: UiMocksTree = {
    id: await checkoutId(top),
    path: top,
    projectId,
  };
  const here = await mergeUiMocks(tree, { branch, onto: head, place: true });
  if (here.kind !== "ready") {
    return { landed: null, merged: here };
  }
  const code = await landedOn(top, branch, git);
  if (!code) {
    return { landed: null, merged: here };
  }
  const merged =
    code === head
      ? here
      : await mergeUiMocks(tree, { branch, onto: code, place: false });
  return { landed: { branch, code }, merged };
};
