/**
 * The hub's copy of a project's mock files (core ui-mocks.ts), for a
 * repository whose own git keeps none of them: a bare repository beside the
 * code's (git-remote.ts serves both), made by a machine's first push to it.
 * A project with none has none here, and nothing in this module does more
 * for it than find that out.
 *
 * Machines push snapshots (`refs/ws/<tree>`) and merge them (agent
 * ui-mocks.ts). The lines (`refs/heads/<branch>`) are moved here alone, one
 * at a time, so no two landings can each leave the other's out:
 *
 * - a landing on the base ({@link UiMocks.landing}): merged with the line in
 *   the workspace before the code is pushed, joined to it in the same turn
 *   once the code is there. No push spans two repositories, so the code goes
 *   first, and the line is behind it for that moment, never ahead: a commit
 *   the line named that never landed would be found by no code commit.
 *   `refs/landing/<tree>` says so while it lasts, and a hub that stopped
 *   there finishes it as the landing runs again, or before the workspace
 *   goes ({@link UiMocks.finish});
 * - a pull request ({@link UiMocks.waits}, {@link UiMocks.pullMerged}): its
 *   snapshot waits at `refs/waiting/<item>`, and is merged here, needing no
 *   machine's tree, once the hub hears it merged. Its commit names the
 *   branch's tip on the forge then: a squash or a rebase leaves none of the
 *   request's own commits to name, and the tip is at or past each other's
 *   that joined before it.
 *
 * A workspace's snapshot stays for as long as the hub has its row, so
 * whatever a landing leaves out is there to come back to.
 */
import { readdir, rename, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import type { CommandResult } from "@cawco/core/commands/controls";
import {
  hubRepoSegment,
  parseHubRepoSegment,
  uiMocksRepo,
} from "@cawco/core/hub-repo";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { runLive } from "@cawco/core/run-captured";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { knowsNotControl } from "@cawco/core/session/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import { secondsOf } from "@cawco/core/time";
import {
  CODE_COMMIT,
  CONTROL_UI_MOCKS_MERGE,
  CONTROL_UI_MOCKS_SAVE,
  CONTROL_UI_MOCKS_STEP,
  CONTROL_UI_MOCKS_TAKE,
  UI_MOCKS_AUTHOR,
  type UiMocksMerged,
  type UiMocksReady,
  type UiMocksTree,
  uiMocksLine,
  uiMocksSnapshot,
} from "@cawco/core/ui-mocks";
import { gitWaitWords } from "@cawco/core/words/git-waits";
import type { MachineCall } from "./machine-answers";

/** Two changes to one mock file: the files, and git's words on each. */
export interface UiMocksConflict {
  files: string[];
  said: string;
}

/** A workspace whose landing takes its mock files with it. */
export interface UiMocksWorkspace {
  base: string;
  id: string;
  machineId: string;
  path: string;
}

/** The mock files of one landing on the base, step by step with its commits (landing.ts). */
export interface LandingMocks {
  /** The code is on the branch at `code`: what was merged for it joins its line. A conflict with one that joined meanwhile goes back to the session, its code landed. */
  readonly join: (code: string) => Promise<UiMocksConflict | undefined>;
  /** Merged with what the line holds for `onto`, in the workspace: the code commit the landing goes on top of. */
  readonly merge: (onto: string) => Promise<UiMocksConflict | undefined>;
  /** The push of `code` is next: said here first, so one cut short is finished ({@link UiMocks.finish}). */
  readonly pushing: (code: string) => Promise<void>;
  /** What became of them, for the item's report. */
  readonly report: () => Promise<UiMocksReport>;
  /** Merged and joined for a workspace whose every commit is on the branch already: a change to mock files alone, or a landing taken up again after its push. */
  readonly settle: () => Promise<UiMocksConflict | undefined>;
}

/** What a landing's report says of its mock files: those that changed as git's diffstat has them, and why any were not saved. */
export interface UiMocksReport {
  changed: string;
  joined: boolean;
  kept: string | null;
}

export interface UiMocksDeps {
  readonly call: MachineCall;
  /** `GIT_PROJECT_ROOT`: where the hub's bare repositories are (git-remote.ts). */
  readonly gitRoot: string;
}

/** A command in the workspace, as a landing runs its own (landing.ts `LandingDeps.run`). */
type Run = (cmd: string, timeoutMs: number) => Promise<CommandResult>;

const FETCH_MS = 300_000;
const READ_MS = 60_000;
/** How often a landing merges again when the line moved under it. Ours: only a pull request merging in the same moment moves one, as landings take turns. */
const TRIES = 4;
/** No ref, as `git update-ref` names one that must not be there. */
const NO_REF = "";
/** What git says of each file two changes met in, as `git merge-tree -z` prints it (git-merge-tree(1), "Informational messages"): how many paths it is about, each of them, its kind, its words. */
const mergeWords = (said: readonly string[]): string => {
  const words: string[] = [];
  for (let at = 0; at < said.length;) {
    const paths = Number.parseInt(said[at] ?? "", 10);
    if (Number.isNaN(paths)) {
      break;
    }
    words.push((said[at + paths + 2] ?? "").trimEnd());
    at += paths + 3;
  }
  return words.join("\n");
};

/** `git merge-tree --write-tree`'s exit for a merge with conflicts (git-merge-tree(1), "EXIT STATUS"). */
const CONFLICTED = 1;

const landingRef = (id: string): string => `refs/landing/${id}`;
const waitingRef = (item: string): string => `refs/waiting/${item}`;
const mergedRef = (item: string): string => `refs/merged/${item}`;
const metRef = (item: string): string => `refs/met/${item}`;

export const createUiMocks = ({ call, gitRoot }: UiMocksDeps) => {
  /** One write to a repository's lines at a time. */
  const writing = makeKeyedLock<string>();

  /** git in the bare repository `repo`, for as long as it works: its exit and what it wrote. One ended before it exited throws. */
  const tried = async (repo: string, args: readonly string[]) => {
    const ran = await runLive(safeGitArgv(["-C", repo, ...args]), {
      env: { ...process.env, ...SAFE_GIT_ENV, ...UI_MOCKS_AUTHOR },
    });
    if (ran.kind === "unanswered") {
      throw new Error(
        `${gitWaitWords.gitQuiet(String(args[0]), secondsOf(ran.after))} in ${repo}`
      );
    }
    if (ran.value.signalCode) {
      throw new Error(
        `git ${args[0]} was ended by ${ran.value.signalCode} in ${repo}`
      );
    }
    return ran.value;
  };
  /** git's yes or no, its exit 0 or 1: any other is no answer, and throws. */
  const asked = async (repo: string, ...args: string[]): Promise<boolean> => {
    const { code, stderr } = await tried(repo, args);
    if (code > 1) {
      throw new Error(`git ${args[0]} failed in ${repo}: ${stderr.trim()}`);
    }
    return code === 0;
  };
  /** {@link tried}'s stdout, trimmed; an exit but 0 throws git's words. */
  const git = async (repo: string, ...args: string[]): Promise<string> => {
    const { code, stderr, stdout } = await tried(repo, args);
    if (code !== 0) {
      throw new Error(`git ${args[0]} failed in ${repo}: ${stderr.trim()}`);
    }
    return stdout.trim();
  };
  /** The commit `ref` is at; undefined when there is none. */
  const at = async (repo: string, ref: string): Promise<string | undefined> =>
    (await asked(repo, "show-ref", "--quiet", "--verify", ref))
      ? await git(repo, "rev-parse", "--verify", `${ref}^{commit}`)
      : undefined;
  const isIn = async (
    repo: string,
    commit: string,
    line: string | undefined
  ): Promise<boolean> =>
    line !== undefined &&
    (await asked(repo, "merge-base", "--is-ancestor", commit, line));
  const treeOf = (repo: string, commit: string): Promise<string> =>
    git(repo, "rev-parse", `${commit}^{tree}`);
  const dropped = async (repo: string, ref: string): Promise<void> => {
    if (await at(repo, ref)) {
      await git(repo, "update-ref", "-d", ref);
    }
  };

  /** The mock repositories of project `projectId`: none for one that keeps its mock files in git, or has none. */
  const reposOf = async (projectId: string): Promise<string[]> => {
    const names = await readdir(gitRoot).catch(unlessGone<string[]>([]));
    return names
      .filter((name) => {
        const key = parseHubRepoSegment(name);
        return key && "uiMocks" in key && key.projectId === projectId;
      })
      .map((name) => join(gitRoot, name));
  };
  /** Each of `projectId`'s repositories that holds `ref`, with the commit it is at. */
  const holding = async (projectId: string, ref: string) => {
    const held = await Promise.all(
      (await reposOf(projectId)).map(async (repo) => ({
        commit: await at(repo, ref),
        repo,
      }))
    );
    return held.flatMap(({ commit, repo }) =>
      commit ? [{ commit, repo }] : []
    );
  };

  /** A commit of `tree` on `parents`, for code commit `code`. */
  const committed = (
    repo: string,
    tree: string,
    parents: readonly string[],
    code: string
  ): Promise<string> =>
    git(
      repo,
      "commit-tree",
      tree,
      ...parents.flatMap((parent) => ["-p", parent]),
      "-m",
      "The mock files of a landing",
      "-m",
      `${CODE_COMMIT}: ${code}`
    );

  /**
   * `ready` joined to `branch`'s line at code commit `code`. The line's new
   * commit stands on the one it was merged with, which is the newest that
   * matches the branch: one of a commit the branch no longer has (a reset, a
   * rewrite) is left out by it. That it no longer has it is `sure` only when
   * the branch was read after the line was; else a line past the one merged
   * is one that moved. `moved`: merge again.
   */
  const joined = (
    projectId: string,
    branch: string,
    ready: UiMocksReady,
    code: string,
    sure: boolean
  ): Promise<"joined" | "moved"> => {
    const repo = join(
      gitRoot,
      hubRepoSegment(uiMocksRepo(projectId, ready.root))
    );
    return writing.run(repo, async () => {
      const line = uiMocksLine(branch);
      const tip = await at(repo, line);
      if (await isIn(repo, ready.commit, tip)) {
        return "joined";
      }
      if ((tip ?? null) !== ready.tip || (ready.line !== ready.tip && !sure)) {
        return "moved";
      }
      const next = await committed(
        repo,
        await treeOf(repo, ready.commit),
        [...(ready.line ? [ready.line] : []), ready.commit],
        code
      );
      await git(repo, "update-ref", line, next, tip ?? NO_REF);
      console.log(
        `[ui-mocks] ${branch} of ${repo}: at ${next}, for ${code}, with ${ready.commit}`
      );
      return "joined";
    });
  };

  /** `ask` of a machine whose agent may not know mock files yet: it put none in any tree, so there are none of it to land. */
  const orNone = async (
    ask: Promise<UiMocksMerged>
  ): Promise<UiMocksMerged> => {
    try {
      return await ask;
    } catch (error) {
      if (knowsNotControl(error, CONTROL_UI_MOCKS_MERGE)) {
        return { kind: "none" };
      }
      throw error;
    }
  };

  /** The landing of `workspace`'s mock files for project `projectId`, item `itemId`'s, its commands run by `run`. */
  const landing = (
    workspace: UiMocksWorkspace,
    projectId: string | null,
    run: Run,
    itemId?: string
  ): LandingMocks => {
    const { base, id, machineId, path } = workspace;
    const tree: UiMocksTree = { id, path, projectId };
    let ready: UiMocksReady | undefined;
    let kept: string | null = null;
    let last: UiMocksReady | undefined;

    const merged = async (
      onto: string,
      place: boolean
    ): Promise<UiMocksConflict | undefined> => {
      ready = undefined;
      const answer = await orNone(
        call(machineId, CONTROL_UI_MOCKS_MERGE, [
          tree,
          { branch: base, onto, place },
        ])
      );
      switch (answer.kind) {
        case "conflict":
          return { files: answer.files, said: answer.said };
        case "kept":
          kept = answer.why;
          return;
        case "ready":
          ready = answer;
          return;
        case "none":
          return;
      }
    };
    /** Nothing of this landing is between its code and its mock files any more. */
    const over = async (): Promise<void> => {
      last = ready ?? last;
      ready = undefined;
      for (const repo of projectId ? await reposOf(projectId) : []) {
        await dropped(repo, landingRef(id));
        if (itemId) {
          await dropped(repo, metRef(itemId));
        }
      }
    };
    const tipOf = async (fetch: boolean): Promise<string> => {
      const target = shellQuote(`origin/${base}`);
      const read = await run(
        `${fetch ? `git fetch --quiet origin ${shellQuote(base)} && ` : ""}git rev-parse ${target}`,
        fetch ? FETCH_MS : READ_MS
      );
      if (read.exitCode !== 0) {
        throw new Error(
          `origin's ${base} could not be read for the mock files' landing: ${(read.stderr || read.stdout).trim()}`
        );
      }
      return read.stdout.trim();
    };
    /**
     * The mock files joined for code that is on the branch: merged with the
     * line as it is now, for the branch as it is now, until it stays put
     * between the two. The workspace may stand at an older commit, so what
     * is merged is not put there; a conflict is.
     */
    const settled = async (): Promise<UiMocksConflict | undefined> => {
      let onto = await tipOf(false);
      let before: string | null | undefined;
      for (let tries = 0; tries < TRIES; tries += 1) {
        const met = await merged(onto, false);
        if (met) {
          return met;
        }
        if (!(ready && projectId)) {
          await over();
          return;
        }
        const sure = before !== undefined && before === ready.tip;
        if ((await joined(projectId, base, ready, onto, sure)) === "joined") {
          await over();
          return;
        }
        before = ready.tip;
        onto = await tipOf(true);
      }
      throw new Error(
        `the mock files of ${base} moved before each of ${TRIES} tries to join them, so they wait in the workspace. Call finish_item again.`
      );
    };

    return {
      merge: (onto) => merged(onto, true),
      pushing: async (code) => {
        if (!(ready && projectId)) {
          return;
        }
        const repo = join(
          gitRoot,
          hubRepoSegment(uiMocksRepo(projectId, ready.root))
        );
        await git(
          repo,
          "update-ref",
          landingRef(id),
          await committed(
            repo,
            await treeOf(repo, ready.commit),
            [ready.commit],
            code
          )
        );
      },
      join: async (code) => {
        if (!(ready && projectId)) {
          return;
        }
        // The line was read before the push, which the branch took: whatever
        // of it the branch lacked, it lacks for good.
        if ((await joined(projectId, base, ready, code, true)) === "joined") {
          await over();
          return;
        }
        return await settled();
      },
      settle: settled,
      report: async () => ({
        joined: last !== undefined,
        kept,
        changed: last && projectId ? await changedBy(projectId, last) : "",
      }),
    };
  };

  /** `line` as it stands merged with snapshot `commit`, for code commit `code`: moved to the outcome, or left where it is by a conflict. */
  const mergedOnto = async (
    repo: string,
    line: string,
    commit: string,
    code: string
  ): Promise<UiMocksConflict | undefined> => {
    const tip = await at(repo, line);
    if (await isIn(repo, commit, tip)) {
      return;
    }
    const merge = tip
      ? await tried(repo, [
          "merge-tree",
          "--write-tree",
          "--name-only",
          "-z",
          "--allow-unrelated-histories",
          tip,
          commit,
        ])
      : { code: 0, stderr: "", stdout: await treeOf(repo, commit) };
    const [tree = "", ...rest] = merge.stdout.split("\0");
    if (merge.code === CONFLICTED) {
      // The files up to an empty name, then what git says of them.
      const end = rest.indexOf("");
      return {
        files: rest.slice(0, end),
        said: mergeWords(rest.slice(end + 1)),
      };
    }
    if (merge.code !== 0) {
      throw new Error(
        `git merge-tree failed in ${repo}: ${merge.stderr.trim()}`
      );
    }
    if (tip && tree === (await treeOf(repo, tip))) {
      return;
    }
    const next = await committed(
      repo,
      tree,
      [...(tip ? [tip] : []), commit],
      code
    );
    await git(repo, "update-ref", line, next, tip ?? NO_REF);
  };

  /** git's diffstat of what `ready` changed of the line it was merged with. */
  const changedBy = async (
    projectId: string,
    { commit, line, root }: Pick<UiMocksReady, "commit" | "line" | "root">
  ): Promise<string> => {
    const repo = join(gitRoot, hubRepoSegment(uiMocksRepo(projectId, root)));
    const from =
      line ?? (await git(repo, "hash-object", "-t", "tree", "/dev/null"));
    return await git(repo, "diff", "--stat", from, commit);
  };

  return {
    landing,

    /** Tree `tree`'s mock files as they stand, saved to the hub. Answers why they are there alone, when its machine could not. */
    save: async (
      machineId: string,
      tree: UiMocksTree
    ): Promise<string | undefined> => {
      try {
        const saved = await call(machineId, CONTROL_UI_MOCKS_SAVE, [tree]);
        if (saved.kind !== "kept") {
          return;
        }
        console.warn(
          `[ui-mocks] ${tree.id}: its mock files are in ${tree.path} alone: ${saved.why}`
        );
        return saved.why;
      } catch (error) {
        if (!knowsNotControl(error, CONTROL_UI_MOCKS_SAVE)) {
          throw error;
        }
      }
    },

    /** The checkout at `path` on `machineId`, no workspace's, brought in step with its commit and its own mock files joined when its code is on its branch. Answers a conflict met there. */
    step: async (
      machineId: string,
      path: string,
      projectId: string
    ): Promise<UiMocksConflict | undefined> => {
      try {
        const { landed, merged } = await call(
          machineId,
          CONTROL_UI_MOCKS_STEP,
          [{ path, projectId }]
        );
        if (merged.kind === "conflict") {
          return { files: merged.files, said: merged.said };
        }
        if (merged.kind === "kept") {
          console.warn(
            `[ui-mocks] ${path}: its mock files are there alone: ${merged.why}`
          );
        }
        if (merged.kind === "ready" && landed) {
          // Moved, or behind: its next turn's end reads both again.
          await joined(projectId, landed.branch, merged, landed.code, false);
        }
      } catch (error) {
        if (!knowsNotControl(error, CONTROL_UI_MOCKS_STEP)) {
          throw error;
        }
      }
    },

    /** Tree `tree` on `machineId` given workspace `from`'s mock files as they last reached the hub. */
    take: async (
      machineId: string,
      tree: UiMocksTree,
      from: { branch: string; from: string }
    ): Promise<void> => {
      try {
        await call(machineId, CONTROL_UI_MOCKS_TAKE, [tree, from]);
      } catch (error) {
        if (!knowsNotControl(error, CONTROL_UI_MOCKS_TAKE)) {
          throw error;
        }
      }
    },

    /** What tree `id` changed of the mock files `branch`'s line holds: the two commits a diff of them reads (`from` a tree of none when the line has none), any clone of the repository having both; undefined when it changed none. */
    changeOf: async (
      projectId: string,
      id: string,
      branch: string
    ): Promise<{ from: string; to: string } | undefined> => {
      const [held] = await holding(projectId, uiMocksSnapshot(id));
      if (!held) {
        return;
      }
      const { commit, repo } = held;
      const tip = await at(repo, uiMocksLine(branch));
      const shared = tip
        ? await tried(repo, ["merge-base", commit, tip])
        : undefined;
      const from =
        shared?.code === 0
          ? shared.stdout.trim()
          : await git(repo, "hash-object", "-t", "tree", "/dev/null");
      return (await asked(repo, "diff", "--quiet", from, commit))
        ? undefined
        : { from, to: commit };
    },

    /** Item `itemId`'s mock files, its workspace's newest snapshot, wait for its pull request or branch; whether it has any. */
    waits: async (
      projectId: string | null,
      workspaceId: string,
      itemId: string
    ): Promise<boolean> => {
      const held = projectId
        ? await holding(projectId, uiMocksSnapshot(workspaceId))
        : [];
      for (const { commit, repo } of held) {
        await git(repo, "update-ref", waitingRef(itemId), commit);
      }
      return held.length > 0;
    },

    /** Item `itemId`'s pull request merged: what waited for it is to join now, however often that is tried. */
    pullMerged: async (projectId: string, itemId: string): Promise<boolean> => {
      const held = await holding(projectId, waitingRef(itemId));
      for (const { commit, repo } of held) {
        await git(repo, "update-ref", mergedRef(itemId), commit);
        await dropped(repo, waitingRef(itemId));
      }
      return held.length > 0;
    },

    /** The items of `projectId` whose pull request merged and whose mock files have not joined yet. */
    owed: async (projectId: string): Promise<string[]> => {
      const under = mergedRef("");
      const listed = await Promise.all(
        (await reposOf(projectId)).map((repo) =>
          git(repo, "for-each-ref", "--format=%(refname)", under)
        )
      );
      return listed
        .flatMap((refs) => refs.split("\n"))
        .filter(Boolean)
        .map((ref) => ref.slice(under.length));
    },

    /**
     * What waited for item `itemId`'s merged pull request joined to
     * `branch`'s line, `code` the branch's tip on the forge now. A conflict
     * leaves the line, and the snapshot at the item's workspace, for its
     * session to settle there.
     */
    joinMerged: async (
      projectId: string,
      itemId: string,
      branch: string,
      code: string
    ): Promise<UiMocksConflict | undefined> => {
      for (const { commit, repo } of await holding(
        projectId,
        mergedRef(itemId)
      )) {
        const met = await writing.run(repo, () =>
          mergedOnto(repo, uiMocksLine(branch), commit, code)
        );
        if (met) {
          // Its session merges it in its workspace and lands it from there
          // ({@link UiMocks.metOnMerge}): this one is never tried again.
          await git(repo, "update-ref", metRef(itemId), commit);
          await dropped(repo, mergedRef(itemId));
          return met;
        }
        await dropped(repo, mergedRef(itemId));
      }
    },

    /** Whether item `itemId`'s pull request merged and its mock files met others on the way: its commits are on the branch, so its next landing is theirs alone. */
    metOnMerge: async (
      projectId: string | null,
      itemId: string
    ): Promise<boolean> =>
      projectId ? (await holding(projectId, metRef(itemId))).length > 0 : false,

    /** Whether tree `id` has a snapshot that neither `branch`'s line holds nor item `itemId`'s branch waits with: a change to its mock files not landed. */
    unlanded: async (
      projectId: string | null,
      id: string,
      { branch, itemId }: { branch: string; itemId: string }
    ): Promise<boolean> => {
      const held = projectId
        ? await holding(projectId, uiMocksSnapshot(id))
        : [];
      for (const { commit, repo } of held) {
        const [waits, tip] = await Promise.all([
          at(repo, waitingRef(itemId)),
          at(repo, uiMocksLine(branch)),
        ]);
        if (waits !== commit && !(await isIn(repo, commit, tip))) {
          return true;
        }
      }
      return false;
    },

    /** Whether a landing of workspace `id` stopped between its code's push and its mock files' join, or before that push. */
    unfinished: async (
      projectId: string | null,
      id: string
    ): Promise<boolean> =>
      projectId ? (await holding(projectId, landingRef(id))).length > 0 : false,

    /**
     * A landing of `workspace` cut short finished: its mock files joined when
     * the code commit it was pushing is on the branch, and let go of, saved
     * as they are, when it is not. Throws while it can't be told, or done.
     */
    finish: async (
      workspace: UiMocksWorkspace,
      projectId: string,
      run: Run
    ): Promise<UiMocksConflict | undefined> => {
      for (const { commit, repo } of await holding(
        projectId,
        landingRef(workspace.id)
      )) {
        const code = await git(
          repo,
          "log",
          "-1",
          `--format=%(trailers:key=${CODE_COMMIT},valueonly)`,
          commit
        );
        const base = shellQuote(`origin/${workspace.base}`);
        const read = await run(
          `git fetch --quiet origin ${shellQuote(workspace.base)} && { git merge-base --is-ancestor ${shellQuote(code.trim())} ${base} && echo landed || echo not; }`,
          FETCH_MS
        );
        if (read.exitCode !== 0) {
          throw new Error((read.stderr || read.stdout).trim());
        }
        if (read.stdout.trim() !== "landed") {
          await dropped(repo, landingRef(workspace.id));
          continue;
        }
        const met = await landing(workspace, projectId, run).settle();
        if (met) {
          return met;
        }
        await dropped(repo, landingRef(workspace.id));
      }
    },

    /**
     * Project `from` folded into `into` (project-merge.ts): its mock files
     * are that one's. Where both hold the same repository's, each snapshot
     * comes over, and the line of a branch only `from` has; the rest of its
     * lines stay beside them under its name, lost to no one.
     */
    folded: async (from: string, into: string): Promise<void> => {
      for (const repo of await reposOf(from)) {
        const to = join(gitRoot, `${into}${basename(repo).slice(from.length)}`);
        const both = await stat(to).catch(unlessGone(undefined));
        if (!both) {
          await rename(repo, to);
          continue;
        }
        await git(
          to,
          "fetch",
          "--quiet",
          "--no-tags",
          repo,
          "+refs/ws/*:refs/ws/*",
          "+refs/waiting/*:refs/waiting/*",
          "+refs/merged/*:refs/merged/*",
          `+refs/heads/*:refs/folded/${from}/*`
        );
        const lines = await git(
          to,
          "for-each-ref",
          "--format=%(objectname) %(refname:lstrip=3)",
          `refs/folded/${from}/`
        );
        for (const line of lines.split("\n").filter(Boolean)) {
          const [commit = "", ...branch] = line.split(" ");
          const ref = uiMocksLine(branch.join(" "));
          if (!(await at(to, ref))) {
            await git(to, "update-ref", ref, commit);
          }
        }
        await rm(repo, { force: true, recursive: true });
      }
    },

    /** Project `projectId`, deleted for good: its mock files with it. */
    forget: async (projectId: string): Promise<void> => {
      for (const repo of await reposOf(projectId)) {
        await rm(repo, { force: true, recursive: true });
      }
    },
  };
};

export type UiMocks = ReturnType<typeof createUiMocks>;
