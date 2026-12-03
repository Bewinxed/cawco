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
 * copies with who made each: the path's, the landing's own session; the
 * sibling's, as the merge driver decided it (core kept-both.ts
 * `KeptMaker`), a session linked by its title.
 */

import type { FileToucher } from "@cawco/core/file-history";
import {
  KEPT_BOTH_TRAILER,
  type KeptMaker,
  type KeptPair,
  keptPairOf,
} from "@cawco/core/kept-both";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortSha } from "@cawco/core/short-id";
import { keptBothWords } from "@cawco/core/words/kept-both";
import { ElysiaStatus } from "elysia";
import { hubActor, type Tasks } from "./tasks";

/** The task field naming the pair a task asks about: `<path> -> <copy>`, as its trailer does. */
export const KEPT_BOTH_FIELD = "kept_both";

/** One commit's kept pairs, as a landing read them off the branch. */
export interface KeptOnCommit {
  commit: string;
  pairs: KeptPair[];
}

/** Between {@link keptBothLog}'s records, and between a record's fields. */
const RECORD = "\x1e";
const FIELD = "\x1f";

/**
 * The `git log` that lists each commit of `range` naming kept pairs: its
 * sha, then each {@link KEPT_BOTH_TRAILER} value, one record each.
 */
export const keptBothLog = (range: { from: string; to: string }): string =>
  `git log ${shellQuote(`--format=%H%x1f%(trailers:key=${KEPT_BOTH_TRAILER},valueonly,separator=%x1f)%x1e`)} ${shellQuote(`${range.from}..${range.to}`)}`;

/** {@link keptBothLog}'s output as the commits that kept pairs, oldest first. */
export const keptOnCommits = (stdout: string): KeptOnCommit[] =>
  stdout
    .split(RECORD)
    .map((record) => record.trim().split(FIELD))
    .flatMap(([commit = "", ...values]): KeptOnCommit[] => {
      const pairs = values.flatMap((value) => keptPairOf(value) ?? []);
      return commit && pairs.length > 0 ? [{ commit, pairs }] : [];
    })
    .reverse();

/** A pair as {@link KEPT_BOTH_FIELD} holds it. */
const fieldOf = (pair: KeptPair): string => `${pair.path} -> ${pair.copy}`;

/** The file's own name, its folders left off. */
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export interface KeptBothTasksDeps {
  /** Where a session opens in the dashboard, and its title as the hub has it (null for one it no longer holds). */
  readonly session: (instanceId: string) => {
    title: string | null;
    url: string;
  };
  readonly tasks: Pick<Tasks, "create" | "list" | "stages">;
}

export const createKeptBothTasks = ({ session, tasks }: KeptBothTasksDeps) => {
  /** A session as the task names it, linked. */
  const sessionToucher = (instanceId: string): FileToucher => ({
    kind: "session",
    instanceId,
    ...session(instanceId),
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
    commit: string,
    where: { instanceId: string; partOf: string | null; stage?: string }
  ): Promise<string | undefined> => {
    const made = await tasks.create(
      projectId,
      {
        title: keptBothWords.taskTitle(nameOf(pair.path)),
        description: keptBothWords.taskDescription({
          path: pair.path,
          pathBy: sessionToucher(where.instanceId),
          copy: pair.copy,
          copyBy: toucherOf(pair.maker),
          commit: shortSha(commit),
        }),
        fields: { [KEPT_BOTH_FIELD]: fieldOf(pair) },
        ...(where.stage ? { stage: where.stage } : {}),
        ...(where.partOf ? { partOf: where.partOf } : {}),
      },
      hubActor(`both copies of ${pair.path} kept in ${shortSha(commit)}`)
    );
    if (made instanceof ElysiaStatus) {
      console.warn(
        `[kept-both] ${projectId}: no task filed for ${fieldOf(pair)}: ${made.response.detail}`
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
     * `instanceId` is the session whose commits they were. Answers
     * the ids filed; a refusal is logged and the rest go on.
     */
    async file(
      projectId: string,
      kept: readonly KeptOnCommit[],
      instanceId: string,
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
      for (const { commit, pairs } of kept) {
        for (const pair of pairs.filter((one) => !open.has(fieldOf(one)))) {
          open.add(fieldOf(pair));
          const id = await fileOne(projectId, pair, commit, {
            instanceId,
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
