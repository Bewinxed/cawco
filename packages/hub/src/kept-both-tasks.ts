/**
 * Both copies kept, told to the person (tsk-587 story 50): a landing whose
 * rebase kept both copies of a binary file (core kept-both.ts, landing.ts)
 * files one task per kept pair in the item's project, in its first stage of
 * kind `you`, part of the task the item was an attempt at. Needs you lists
 * it as a task waiting on the person to pick which copy goes on
 * (needs-rows.ts, `clash`), until it is done or dropped.
 *
 * The pair is read from the landed commits' {@link KEPT_BOTH_TRAILER}s, so
 * what is filed is what reached the branch, whichever machine landed it.
 * A pair already open as a task is not filed again. The task names both
 * copies with who made each: the path's, whoever made the commit that kept
 * them (commit-makers.ts `touchers`); the sibling's, as the merge driver
 * decided it (core kept-both.ts `KeptMaker`), a session linked by its title.
 */

import type { FileToucher } from "@cawco/core/file-history";
import {
  KEPT_BOTH_FIELD,
  KEPT_BOTH_TRAILER,
  type KeptMaker,
  type KeptPair,
  keptFieldOf,
  keptPairOf,
} from "@cawco/core/kept-both";
import { referenceHref } from "@cawco/core/references";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortSha } from "@cawco/core/short-id";
import { keptBothWords } from "@cawco/core/words/kept-both";
import { ElysiaStatus } from "elysia";
import type { CommitMakers } from "./commit-makers";
import { COMMIT_FORMAT, type CommitRead, readCommits } from "./commit-read";
import { hubActor, type Tasks } from "./tasks";

/** One commit's kept pairs, as a landing read them off the branch. */
export interface KeptOnCommit {
  commit: CommitRead;
  pairs: KeptPair[];
}

/** Between the commits {@link keptBothLog} prints and the pairs they name. */
const PAIRS = "\x1c";
/** Between one commit's id and its pairs, and between those. */
const FIELD = "\x1f";

/**
 * The shell that lists each commit of `range` that names kept pairs, then,
 * after {@link PAIRS}, a line for each commit: its id and each
 * {@link KEPT_BOTH_TRAILER} value.
 */
export const keptBothLog = (range: { from: string; to: string }): string => {
  const commits = shellQuote(`${range.from}..${range.to}`);
  return `git log ${COMMIT_FORMAT} ${shellQuote(`--grep=^${KEPT_BOTH_TRAILER}: `)} ${commits} && printf '\\034' && git log ${shellQuote(`--format=%H%x1f%(trailers:key=${KEPT_BOTH_TRAILER},valueonly,separator=%x1f)`)} ${commits}`;
};

/** {@link keptBothLog}'s output as the commits that kept pairs, oldest first. */
export const keptOnCommits = (stdout: string): KeptOnCommit[] => {
  const [commits = "", lines = ""] = stdout.split(PAIRS);
  const pairsOf = new Map(
    lines.split("\n").map((line) => {
      const [sha = "", ...values] = line.split(FIELD);
      return [sha, values.flatMap((value) => keptPairOf(value) ?? [])] as const;
    })
  );
  return readCommits(commits)
    .flatMap((commit): KeptOnCommit[] => {
      const pairs = pairsOf.get(commit.sha) ?? [];
      return pairs.length > 0 ? [{ commit, pairs }] : [];
    })
    .reverse();
};

/** The file's own name, its folders left off. */
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export interface KeptBothTasksDeps {
  readonly makers: Pick<CommitMakers, "touchers">;
  /** A session's title as the hub has it; null for one it no longer holds. */
  readonly sessionTitle: (instanceId: string) => string | null;
  readonly tasks: Pick<Tasks, "create" | "list" | "stages">;
}

export const createKeptBothTasks = ({
  makers,
  sessionTitle,
  tasks,
}: KeptBothTasksDeps) => {
  /** A session as the task names it, linked. */
  const sessionToucher = (instanceId: string): FileToucher => ({
    kind: "session",
    instanceId,
    title: sessionTitle(instanceId),
    url: referenceHref("session", instanceId),
  });

  /** Who made the sibling, as the task names them. */
  const toucherOf = (maker: KeptMaker): FileToucher =>
    maker.kind === "session" ? sessionToucher(maker.instanceId) : maker;

  /** The pairs `projectId` has open as tasks; undefined when its tasks do not read. */
  const openPairs = async (
    projectId: string
  ): Promise<Set<string> | undefined> => {
    const listed = await tasks.list(projectId);
    if (listed instanceof ElysiaStatus) {
      console.warn(
        `[kept-both] ${projectId}: its tasks could not be read, so no task was filed: ${listed.response.detail}`
      );
      return;
    }
    return new Set(
      listed.tasks
        .filter((task) => task.kind !== "done" && task.kind !== "dropped")
        .flatMap((task) => task.fields[KEPT_BOTH_FIELD] ?? [])
    );
  };

  /** `projectId`'s first stage of kind `you`; undefined when it has none or its stages do not read. */
  const youStage = async (projectId: string): Promise<string | undefined> => {
    const stages = await tasks.stages(projectId);
    return stages instanceof ElysiaStatus
      ? undefined
      : stages.stages.find((one) => one.kind === "you")?.name;
  };

  /** One pair's task filed; its id, or undefined when it was refused (logged). */
  const fileOne = async (
    projectId: string,
    pair: KeptPair,
    commit: CommitRead,
    where: { by: FileToucher; partOf: string | null; stage?: string }
  ): Promise<string | undefined> => {
    const made = await tasks.create(
      projectId,
      {
        title: keptBothWords.taskTitle(nameOf(pair.path)),
        description: keptBothWords.taskDescription({
          path: pair.path,
          pathBy: where.by,
          copy: pair.copy,
          copyBy: toucherOf(pair.maker),
          commit: shortSha(commit.sha),
          projectId,
        }),
        fields: { [KEPT_BOTH_FIELD]: keptFieldOf(pair) },
        ...(where.stage ? { stage: where.stage } : {}),
        ...(where.partOf ? { partOf: where.partOf } : {}),
      },
      hubActor(`both copies of ${pair.path} kept in ${shortSha(commit.sha)}`)
    );
    if (made instanceof ElysiaStatus) {
      console.warn(
        `[kept-both] ${projectId}: no task filed for ${keptFieldOf(pair)}: ${made.response.detail}`
      );
      return;
    }
    return made.id;
  };

  return {
    /**
     * Files a task for each pair in `kept` not open as one already, in
     * `projectId`'s first stage of kind `you` (its default stage when it has
     * none), part of `partOf` when the landing was an attempt at a task.
     * Answers the ids filed; a refusal is logged and the rest go on.
     */
    async file(
      projectId: string,
      kept: readonly KeptOnCommit[],
      partOf: string | null
    ): Promise<string[]> {
      if (kept.length === 0) {
        return [];
      }
      const open = await openPairs(projectId);
      if (!open) {
        return [];
      }
      const stage = await youStage(projectId);
      const filed: string[] = [];
      // The hub's machine is no checkout of theirs: an author is named, never taken for the person.
      const by = makers.touchers(
        projectId,
        kept.map(({ commit }) => commit),
        ""
      );
      for (const [index, { commit, pairs }] of kept.entries()) {
        for (const pair of pairs.filter((one) => !open.has(keptFieldOf(one)))) {
          open.add(keptFieldOf(pair));
          const id = await fileOne(projectId, pair, commit, {
            by: by[index],
            partOf,
            ...(stage ? { stage } : {}),
          });
          if (id) {
            filed.push(id);
          }
        }
      }
      return filed;
    },
  };
};
