/**
 * A project's Home read off its tasks (KnowledgeHome): each task is a
 * workstream, and Home groups them by what they want of the person now.
 *
 * - Needs you: a task that waits on the person (tasks/needs `waitsOnYou`),
 *   and each question of Caw's own; a question with one pick of a few
 *   options is answered in place, anything else opens where it is answered.
 * - Working: a task with an attempt starting or running, its phase its
 *   stage, its time since that attempt started, and the file it is on (its
 *   newest output).
 * - Recently finished: a task closed and still on the board (archiving
 *   takes it off), newest first, its verdict its attempt's headline, else
 *   why it closed; an exception said first when it was dropped or left two
 *   copies of a file to pick between.
 * - Pages: the project's decision pages, newest first.
 *
 * A deliverable is a file of the project's folder the task names as an
 * output (`outputs:`), opened by its path (`?file=`).
 */

import type { DecisionPageSummary } from "@cawco/core/decisions";
import { KEPT_BOTH_FIELD, keptFieldPaths } from "@cawco/core/kept-both";
import { questionsOf } from "@cawco/core/question";
import { decisionsWords } from "@cawco/core/words/decisions";
import { keptBothWords } from "@cawco/core/words/kept-both";
import { knowledgeWorkWords as words } from "@cawco/core/words/knowledge-work";
import type { TaskSummary } from "../../project-tasks";
import type { BlockedRequest } from "../../stores/sessions.svelte";

/** A file a workstream made, by its folder path. */
export interface Deliverable {
  /** Its name as the folder shows it, its folders left off. */
  name: string;
  path: string;
}

/** A question answered by one press on one of its options. */
interface QuickAsk {
  ask: BlockedRequest;
  options: string[];
  question: string;
}

export interface NeedsRow {
  /** When it started waiting, ms epoch. */
  at: number;
  deliverables: Deliverable[];
  key: string;
  /** What it wants, in a line: the question, or why it waits. */
  line: string;
  /** The question its press answers in place; null when it opens elsewhere. */
  quick: QuickAsk | null;
  /** Its task; null for a question of Caw's own. */
  taskId: string | null;
  title: string;
}

interface WorkingRow {
  deliverables: Deliverable[];
  /** The file it is on: its newest output. */
  file: Deliverable | null;
  key: string;
  /** Where it is: its stage, as the board names it. */
  phase: string;
  /** When its running attempt started, ms epoch; null while it waits to start. */
  since: number | null;
  taskId: string;
  title: string;
}

export interface FinishedRow {
  at: number;
  deliverables: Deliverable[];
  /** What went wrong or was left for the person, said before the verdict; null when nothing was. */
  exception: string | null;
  /**
   * The session of its newest attempt that ended, which Run again runs once
   * more (`/routines/from-session`); null when no attempt of it ended.
   */
  instanceId: string | null;
  key: string;
  taskId: string;
  title: string;
  /** What it did, in a sentence; null when it said nothing. */
  verdict: string | null;
}

interface PageRow {
  at: number;
  /** What it waits on, or where it stands. */
  line: string;
  name: string;
  /** It waits on the person's picks. */
  open: boolean;
  title: string;
}

export interface Workstreams {
  finished: FinishedRow[];
  needs: NeedsRow[];
  pages: PageRow[];
  working: WorkingRow[];
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

const deliverablesOf = (task: Pick<TaskSummary, "outputs">) =>
  task.outputs.map((path) => ({ path, name: nameOf(path) }));

/** The question an ask puts, when one press on an option answers it whole. */
function quickOf(ask: BlockedRequest): QuickAsk | null {
  const questions = questionsOf(ask.request.toolName, ask.request.input);
  const [only] = questions ?? [];
  if (
    questions?.length !== 1 ||
    !only ||
    only.multiSelect === true ||
    only.options.length === 0
  ) {
    return null;
  }
  return {
    ask,
    question: only.question,
    options: only.options.map((option) => option.label),
  };
}

/** The paths an open clash task names: the file and the copy kept beside it. */
export function clashPaths(tasks: readonly TaskSummary[]): Set<string> {
  const paths = new Set<string>();
  for (const task of tasks) {
    const value = task.fields[KEPT_BOTH_FIELD];
    const pair = value ? keptFieldPaths(value) : undefined;
    if (pair && task.kind !== "done" && task.kind !== "dropped") {
      paths.add(pair.path);
      paths.add(pair.copy);
    }
  }
  return paths;
}

/** The files a running workstream is writing: its outputs. */
export const livePaths = (tasks: readonly TaskSummary[]): Set<string> =>
  new Set(
    tasks.filter((task) => task.liveAttempt).flatMap((task) => task.outputs)
  );

const pageLine = (page: DecisionPageSummary): string => {
  if (page.state === "picking") {
    return words.pageWaits(page.cards - page.picked);
  }
  if (page.state === "decided") {
    return words.pageDecided;
  }
  return page.state === "making" ? decisionsWords.makingTasks : words.pageSent;
};

export interface WorkstreamsInput {
  /** The asks a task's attempts' sessions stand on (tasks/needs `asksOf`). */
  asksOf: (task: TaskSummary) => readonly BlockedRequest[];
  /** The questions of Caw's own, the project's conversation's. */
  cawAsks: readonly BlockedRequest[];
  now: number;
  pages: readonly DecisionPageSummary[];
  /** A stage's name as the board shows it. */
  stageLabel: (name: string) => string;
  tasks: readonly TaskSummary[];
  /** The task waits on the person now (tasks/needs `waitsOnYou`). */
  waits: (task: TaskSummary) => boolean;
}

export function workstreamsOf(input: WorkstreamsInput): Workstreams {
  const { tasks, now } = input;
  const needs: NeedsRow[] = [
    ...input.cawAsks.map((ask): NeedsRow => {
      const quick = quickOf(ask);
      return {
        key: `ask:${ask.request.requestId}`,
        taskId: null,
        title: words.cawAsks,
        line: quick?.question ?? ask.request.presentation.summary,
        quick,
        deliverables: [],
        at: ask.request.raisedAt ?? now,
      };
    }),
    ...tasks.filter(input.waits).map((task): NeedsRow => {
      const asks = input.asksOf(task);
      const quick = asks.map(quickOf).find((one) => one !== null) ?? null;
      const clash = task.fields[KEPT_BOTH_FIELD];
      return {
        key: `task:${task.id}`,
        taskId: task.id,
        title: task.title,
        line:
          quick?.question ??
          asks[0]?.request.presentation.summary ??
          (clash ? keptBothWords.needsWant : input.stageLabel(task.stage)),
        quick,
        deliverables: deliverablesOf(task),
        at: asks[0]?.request.raisedAt ?? task.updatedAt,
      };
    }),
  ].sort((a, b) => b.at - a.at);
  const waiting = new Set(needs.map((row) => row.taskId));

  const working = tasks
    .filter(
      (task) => !waiting.has(task.id) && (task.liveAttempt || task.queuedStart)
    )
    .map((task): WorkingRow => {
      const deliverables = deliverablesOf(task);
      const live = task.attempts.find((attempt) => attempt.endedAt === null);
      return {
        key: `task:${task.id}`,
        taskId: task.id,
        title: task.title,
        phase: input.stageLabel(task.stage),
        since: live?.startedAt ?? null,
        file: deliverables.at(-1) ?? null,
        deliverables,
      };
    })
    .sort((a, b) => (b.since ?? now) - (a.since ?? now));

  const clashes = new Map(
    tasks.flatMap((task) => {
      const value = task.fields[KEPT_BOTH_FIELD];
      const pair = value ? keptFieldPaths(value) : undefined;
      return pair &&
        task.partOf &&
        task.kind !== "done" &&
        task.kind !== "dropped"
        ? [[task.partOf, pair.path] as const]
        : [];
    })
  );
  const finished = tasks
    .flatMap((task): FinishedRow[] => {
      let at: number | null = null;
      if (task.kind === "done") {
        at = task.completedAt;
      } else if (task.kind === "dropped") {
        at = task.droppedAt;
      }
      if (at === null || waiting.has(task.id)) {
        return [];
      }
      const clash = clashes.get(task.id);
      let exception: string | null = null;
      if (task.kind === "dropped") {
        exception = words.dropped(task.closeReason);
      } else if (clash) {
        exception = words.clash(nameOf(clash));
      }
      return [
        {
          key: `task:${task.id}`,
          taskId: task.id,
          title: task.title,
          verdict:
            task.attempts[0]?.headline ??
            (task.kind === "done" ? task.closeReason : null),
          exception,
          instanceId:
            task.attempts.find((attempt) => attempt.endedAt !== null)
              ?.instanceId ?? null,
          deliverables: deliverablesOf(task),
          at,
        },
      ];
    })
    .sort((a, b) => b.at - a.at);

  const pages = [...input.pages]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((page): PageRow => ({
      name: page.name,
      title: page.title,
      line: pageLine(page),
      open: page.state === "picking",
      at: page.updatedAt,
    }));

  return { needs, working, finished, pages };
}
