/**
 * Every session's plan (Projects spec §5.2, "Every session's plan, in a
 * panel"; shapes in core plan.ts): the tasks and to-dos it works on, and on
 * a task attempt the task's to-dos, the same for a delegate and an attempt.
 *
 * Every session's steps are CawCo's list, on every harness: written whole
 * through `todo_write`'s session scope and stored here. Each harness's own
 * list and plan mode are denied to every session (core `OWN_LIST_DENIED`),
 * so there is no other list to read. A step names a task or a to-do of its
 * session's project and nothing else ({@link readSteps}): its words and
 * whether it is done are read from that record at every read, never kept.
 * A write that completes a to-do's step ticks the to-do; a task's step is
 * done when its task's stage is. What stands on a step (a delegate, an
 * artifact, an ask) keeps the step's handle, by one rule ({@link
 * Plans.stepAt}), so a write keeps each step's: a note written again by its
 * words is the same note ({@link standingNotes}).
 *
 * The person changes a plan too ({@link Plans.edit}): each change is applied
 * to the steps here, or to the record a step names (a reword, a tick), and
 * kept as a row in their words (`plan_changes`); plan-changes.ts decides who
 * hears it and when. A write of the session's steps names every step's wait
 * whole: a step it gives none waits on nothing. What of the session's waits
 * on the person is read from Needs you on every read, never stored (core
 * `planNeedsOf`): shown on the open step whose `waitsOn` names a card or pin
 * of it, else in the plan's `needs`, and gone from both once Needs you lists
 * it no more ({@link Plans.needsMoved}).
 * The person's comments stay on the step naming the same record, wherever
 * it stands, else on the plan as orphaned comments ({@link keepComments}).
 * What the session said came of a step stays on it through its later writes
 * while the step stays done ({@link keepOutcomes}).
 * A step's wait is a task's wait (wait-targets.ts), read by the hub's one
 * resolver (task-waits.ts `settled`); its end (settled, flagged, or its
 * deadline passed) wakes the session and takes it off the step, which is
 * step-waits.ts's to do for every session, whoever reads its plan. A write
 * of the session's steps that would undo a change it has not written over
 * since is refused once, naming the change ({@link Plans.write}), and one
 * that takes a wait off a step says so.
 *
 * Live, a session's followers (stream.ts) hear the plan as AG-UI state
 * events: a `plan.snapshot` when they subscribe or ask, or when a change
 * replaces most of it; else a `plan.delta`, the RFC 6902 patch from the last
 * revision. One queue per session orders every read and send, so a snapshot
 * and the deltas after it never cross.
 */
import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  isNoteStep,
  type KeptStep,
  noteHandle,
  type OrphanedComments,
  type PlanChange,
  type PlanComment,
  type PlanDelta,
  type PlanEdit,
  type PlanReceiver,
  type PlanSnapshot,
  type PlanStep,
  planNeedsOf,
  type SessionPlan,
  type StepThing,
  stepAt,
  stepHandle,
  stepRecord,
  stepWaitsFor,
} from "@cawco/core/plan";
import type { InstanceRow } from "@cawco/core/protocol";
import { artifactLink, stepLink } from "@cawco/core/references";
import { shortId } from "@cawco/core/short-id";
import { unhandled } from "@cawco/core/unhandled";
import { waitTarget } from "@cawco/core/wait-targets";
import { planWords } from "@cawco/core/words/plan";
import { stepWaitWords } from "@cawco/core/words/step-waits";
import { Effect } from "effect";
import { Elysia, ElysiaStatus, problem } from "elysia";
import { createPatch } from "rfc6902";
import type { DbShape } from "./db";
import type { PlanChangeRow } from "./db/session-plans";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import { overTurns } from "./next-turn";
import { recordsProjectOf } from "./records-project";
import { isProblem } from "./refusal";
import {
  sessionActor,
  type TaskActor,
  type TaskEvent,
  type Tasks,
  type TaskWords,
  YOU_ACTOR,
} from "./tasks";

export interface PlansDeps {
  /** The session a wait's session goes on in now, by the id it was written with (sends.ts `continuationNow`). */
  continuationNow: (instanceId: string) => string;
  db: Pick<
    DbShape,
    | "artifacts"
    | "getInstancesByIds"
    | "markPlanSteps"
    | "planChangesOf"
    | "planSessionsNaming"
    | "planSteps"
    | "putPlanChange"
    | "putSessionSteps"
    | "sessionPlan"
    | "settlePlanChanges"
    | "unsettledPlanChanges"
    | "workItem"
  >;
  /** The hub's lifetime: every read, write and send of a plan runs on it, so the hub's close ends each at its next wait. */
  lifetime: Pick<HubLifetimeShape, "fork" | "run">;
  /** Needs you as it stands (artifacts/lane.ts `now`): what of a session's waits on the person, derived, never stored. */
  needs: () => readonly ArtifactNeed[];
  /** Fans a plan frame out to the session's followers (stream.ts). */
  publish: (instanceId: string, message: PlanSnapshot | PlanDelta) => void;
  /**
   * A session's steps were written, and read whole: what stands on them
   * (its delegates, its artifacts) is placed again ({@link Plans.stepAt}).
   * Called before its followers hear the plan.
   */
  stepsWritten: (instanceId: string) => void;
  tasks: Pick<Tasks, "todos" | "update" | "waitStates" | "words">;
  /** A session's steps were written whole, or one was done or opened again elsewhere: step-waits.ts reads their waits again. */
  waitsWritten: (instanceId: string) => void;
}

interface Held {
  plan: SessionPlan;
  rev: number;
}

/** Plans whose read begins in one turn of the loop. */
// @limit measured: beside a first follow of 307 plans, a heartbeat waits at most 6 to 137 ms at 2 a turn, 8 to 110 at 8, 12 to 101 at 32, 348 to 524 with no bound (build-box, load 10 to 90, 2026-12-25)
const PLANS_A_TURN = 8;

/** How many of a plan's latest changes it carries, for the panel's acknowledgements. */
const CHANGES_SHOWN = 20;

/**
 * A step as the session writes it (`todo_write`): the record it names, its
 * `waitsOn` the whole of what it waits on, none when left out. Comments are
 * the person's: never written.
 */
type WrittenStep = Omit<KeptStep, "comments">;

/**
 * A step as `todo_write` hands it over: named by its handle (`id`), a note's
 * with `add` its new words; or `add` alone, new words, a to-do's on `task`,
 * or a note's own where there is none. {@link Plans.write} gives each its
 * record.
 */
export type AskedStep = Omit<WrittenStep, "id" | "words"> &
  (
    | { add?: string; id: string; task?: undefined }
    | { add: string; id?: undefined; task?: string }
  );

/** Words as they are compared: one written again on other lines, or spaced otherwise, says the same. */
const sameWords = (words: string): string => words.trim().replace(/\s+/gu, " ");

/**
 * The notes of `before` that `asked` writes again by their words alone, by
 * each step's place in `asked`: a note keeps its handle through a write that
 * repeats its words, so what stands on it (the person's comments, its
 * outcome, a delegate) stays. Each note goes to one step, and never to one
 * that another step names by its handle.
 */
const standingNotes = (
  before: readonly KeptStep[],
  asked: readonly AskedStep[]
): Map<number, string> => {
  const named = new Set(asked.flatMap((step) => step.id ?? []));
  const free = before.filter(
    (step) => isNoteStep(step.id) && !named.has(step.id)
  );
  const notes = new Map<number, string>();
  for (const [index, step] of asked.entries()) {
    if (step.id !== undefined || step.task !== undefined) {
      continue;
    }
    const at = free.findIndex(
      (one) => sameWords(one.words ?? "") === sameWords(step.add)
    );
    const [note] = at === -1 ? [] : free.splice(at, 1);
    if (note) {
      notes.set(index, note.id);
    }
  }
  return notes;
};

/**
 * The person's comments through a write of the session's steps: each old
 * step's, and each orphaned one's, go to the new step naming the same
 * record, wherever it stands; those whose record no new step names are the
 * plan's orphaned comments.
 */
const keepComments = (
  before: readonly KeptStep[],
  orphaned: readonly OrphanedComments[],
  written: readonly WrittenStep[]
): { orphaned: OrphanedComments[]; steps: KeptStep[] } => {
  const byRecord = new Map<string, PlanComment[]>();
  for (const { step, comments } of [
    ...orphaned,
    ...before.map((one) => ({ step: one.id, comments: one.comments })),
  ]) {
    if (comments?.length) {
      byRecord.set(step, [...(byRecord.get(step) ?? []), ...comments]);
    }
  }
  const steps = written.map((step): KeptStep => {
    const comments = byRecord.get(step.id);
    byRecord.delete(step.id);
    return comments
      ? {
          ...step,
          comments: comments.toSorted((a, b) => a.at.localeCompare(b.at)),
        }
      : step;
  });
  return {
    steps,
    orphaned: [...byRecord].map(([step, comments]) => ({ step, comments })),
  };
};

/**
 * Whether a step the session had completed (`old`) is still done as it
 * writes its steps again: a to-do by its tick, whatever the write says (one
 * written open unticks nothing); a note by its own status, before and now; a
 * task by its stage or the session's word, since its stage may move later.
 */
const stillDone = (
  old: KeptStep,
  written: WrittenStep,
  read: PlanStep
): boolean => {
  if (read.todo) {
    return read.status === "completed";
  }
  if (isNoteStep(old.id)) {
    return old.status === "completed" && written.status === "completed";
  }
  return read.status === "completed" || written.status === "completed";
};

/**
 * Whether each of a plan's kept steps is done now, as `read`, the plan read
 * whole from its records, has them ({@link stillDone}): what each step's row
 * keeps (db `markPlanSteps`), the one place the hub reads it from. A step
 * whose record is gone is done by the session's word alone.
 */
const doneNow = (
  kept: readonly KeptStep[],
  read: readonly PlanStep[]
): Map<string, boolean> => {
  const now = new Map(read.map((step) => [step.id, step]));
  return new Map(
    kept.flatMap((step) => {
      const stands = now.get(step.id);
      if (!stands) {
        return [];
      }
      const done = stands.gone
        ? step.status === "completed"
        : stillDone(step, step, stands);
      return [[step.id, done] as const];
    })
  );
};

/**
 * What came of each step, through a write that leaves it out: the outcome
 * the step naming the same record had, while it is done still
 * ({@link stillDone}). One opened again since is new work, so its old
 * outcome goes. `read`: the written steps as their records stand before the
 * write ticks any.
 */
const keepOutcomes = (
  before: readonly KeptStep[],
  written: readonly WrittenStep[],
  read: readonly PlanStep[]
): WrittenStep[] => {
  const had = new Map(before.map((step) => [step.id, step]));
  const now = new Map(read.map((step) => [step.id, step]));
  return written.map((step) => {
    const old = had.get(step.id);
    const stands = now.get(step.id);
    return !step.outcome &&
      old?.outcome &&
      stands &&
      stillDone(old, step, stands)
      ? { ...step, outcome: old.outcome }
      : step;
  });
};

/** A task as a plan reads it, or null once it is gone from the board. */
type TaskRead = TaskWords | null;

/**
 * The tasks `handles` name in `projectId`, each read once: null for one the
 * board has no more; the refusal of a read that failed otherwise.
 */
const readTasks = Effect.fnUntraced(function* (
  tasks: Pick<Tasks, "words">,
  projectId: string,
  handles: readonly string[]
) {
  const read = new Map<string, TaskRead>();
  const named = handles
    .filter((one) => !isNoteStep(one))
    .map((one) => stepRecord(one).task);
  if (named.length === 0) {
    return read;
  }
  const found = yield* Effect.promise(() => tasks.words(projectId, named));
  if (found instanceof ElysiaStatus && found.status !== 404) {
    return found;
  }
  for (const name of named) {
    // A project the hub has no more holds none of them.
    const task = found instanceof ElysiaStatus ? found : found.get(name);
    if (task instanceof ElysiaStatus && task.status !== 404) {
      return task;
    }
    read.set(name, task instanceof ElysiaStatus ? null : (task ?? null));
  }
  return read;
});

/**
 * A kept step read whole from its record (`tasks`, {@link readTasks}): a
 * to-do's text and tick, a task's title and stage (done or dropped is
 * done); else the session's word, in progress or not. A record gone from
 * the board says so, the session's word kept. A note is its own words and
 * the session's word ({@link isNoteStep}).
 */
const readStep = (
  tasks: ReadonlyMap<string, TaskRead>,
  step: KeptStep
): PlanStep => {
  const record = stepRecord(step.id);
  if (isNoteStep(step.id)) {
    return { ...step, ...record, content: step.words ?? step.id };
  }
  const said = step.status === "in_progress" ? "in_progress" : "pending";
  const task = tasks.get(record.task) ?? null;
  const todo = record.todo
    ? task?.todos.find((one) => one.id === record.todo)
    : undefined;
  const gone = !task || (record.todo !== undefined && !todo);
  if (gone) {
    return {
      ...step,
      ...record,
      status: said,
      content: planWords.gone(step.id),
      gone: true,
    };
  }
  const done = todo
    ? todo.done
    : task.kind === "done" || task.kind === "dropped";
  return {
    ...step,
    ...record,
    status: done ? "completed" : said,
    content: todo ? todo.text : task.title,
  };
};

/** A plan's kept steps read whole from their records ({@link readStep}), or the refusal of a read. */
const readSteps = Effect.fnUntraced(function* (
  tasks: Pick<Tasks, "words">,
  projectId: string,
  steps: readonly KeptStep[]
) {
  const read = yield* readTasks(
    tasks,
    projectId,
    steps.map((step) => step.id)
  );
  return read instanceof ElysiaStatus
    ? read
    : steps.map((step) => readStep(read, step));
});

/** The receiver's key, as `plan_changes.receiver` holds it. */
export const receiverKey = (to: PlanReceiver): string =>
  to.kind === "session" ? `session:${to.instanceId}` : `caw:${to.projectId}`;

/** A receiver key's kind, and the id after its first colon. */
const KEY_PARTS = /:(.*)/su;

/** The receiver a key names. */
export const receiverOfKey = (key: string): PlanReceiver => {
  const [kind, id = ""] = key.split(KEY_PARTS);
  return kind === "caw"
    ? { kind: "caw", projectId: id }
    : { kind: "session", instanceId: id };
};

/** A change as the plan carries it. */
const changeOf = (row: PlanChangeRow): PlanChange => ({
  id: row.id,
  kind: row.kind,
  step: row.step,
  was: row.was,
  words: row.words,
  at: row.at.toISOString(),
  to: receiverOfKey(row.receiver),
  ...(row.toldAt ? { toldAt: row.toldAt.toISOString() } : {}),
  ...(row.undelivered ? { undelivered: row.undelivered } : {}),
});

/** A step and the sub-steps under it: its place and the place past its last sub-step. */
const blockOf = (steps: PlanStep[], at: number): [number, number] => {
  const depth = steps[at]?.depth ?? 0;
  let end = at + 1;
  while (end < steps.length && (steps[end]?.depth ?? 0) > depth) {
    end += 1;
  }
  return [at, end];
};

/**
 * Whether a session's write of `steps` would undo the person's change: an
 * added step gone, a removed one back, an untick ticked again. A reword, a
 * comment or a move is never undone by it.
 */
const undoes = (
  steps: readonly { id?: string; status: KeptStep["status"] }[],
  change: PlanChangeRow
): boolean => {
  const step = steps.find((one) => one.id === change.step);
  switch (change.kind) {
    // A reword is the record's: the session's steps carry no words.
    case "reword":
      return false;
    case "add":
      return step === undefined;
    case "remove":
      return step !== undefined;
    // A completed step ticks its to-do; one written open unticks nothing.
    case "tick":
      return (
        step !== undefined &&
        change.words === "not done" &&
        step.status === "completed"
      );
    // A write keeps each step's comments by id ({@link Plans.write}), so it
    // cannot take one back.
    case "comment":
      return false;
    // The order is the session's to keep: a move is bookkeeping (Projects
    // spec §5.2 "The plan model", point 3), and the write's order stands.
    case "move":
      return false;
    default:
      unhandled("plan change", change.kind);
  }
};

/** One change as a message says it: what the person did, in their words. */
export const changeLine = (
  change: Pick<PlanChangeRow, "kind" | "was" | "words">
): string => {
  switch (change.kind) {
    case "reword":
      return `Reworded “${change.was}” to: “${change.words}”`;
    case "add":
      return change.was
        ? `Added a step after “${change.was}”: “${change.words}”`
        : `Added a step: “${change.words}”`;
    case "remove":
      return `Removed “${change.was}”`;
    case "comment":
      return `Commented on “${change.was}”: “${change.words}”`;
    case "tick":
      return change.words === "done"
        ? `Ticked “${change.was}” done`
        : `Unticked “${change.was}”: not done`;
    case "move":
      return `Moved “${change.was}” ${change.words}`;
    default:
      return `Changed “${change.was}”`;
  }
};

/** What the person wrote of {@link changeLine}'s line, as it stands there: a send's `personSaid`. A tick, a move and a removal hold none. */
export const changeSaid = ({
  kind,
  words,
}: Pick<PlanChangeRow, "kind" | "words">): string[] =>
  kind === "reword" || kind === "add" || kind === "comment"
    ? [`: “${words}”`]
    : [];

/** Each status's box, as a message lists a step. */
const BOX: Record<PlanStep["status"], string> = {
  completed: "[x]",
  in_progress: "[~]",
  pending: "[ ]",
};

/** The page a step waits on, by its link (its name the label); a page gone, said so. */
const pageNamed = (db: Pick<DbShape, "artifacts">, id: string): string => {
  const page = db.artifacts.get(id);
  return page ? artifactLink(page.id, page.title) : "a page since removed";
};

/** What a step waits on, in a message's words: a card or pin by its page's link, any other target as kept. */
export const waitWords = (
  db: Pick<DbShape, "artifacts">,
  handle: string
): string => {
  const target = waitTarget(handle);
  switch (target?.kind) {
    case "card":
      return `the person's pick on ${pageNamed(db, target.artifactId)}`;
    case "pin":
      return `pin ${target.number} on ${pageNamed(db, target.artifactId)}`;
    case "session":
      return "a session's work";
    case "task":
    case "pr":
    case "run":
    case "time":
    case undefined:
      return handle;
  }
};

/**
 * A plan's steps as a message lists them: a box per status, nested by
 * indent, each by its link (session `session`'s, its record's words the
 * label), a wait by what it waits on.
 */
export const stepLines = (
  db: Pick<DbShape, "artifacts">,
  session: string,
  steps: readonly PlanStep[]
): string =>
  steps.length === 0
    ? "(no steps)"
    : steps
        .map((step) => {
          const box = BOX[step.status];
          const wait = step.waitsOn
            ? ` (waiting on ${waitWords(db, step.waitsOn)})`
            : "";
          return `${"  ".repeat(step.depth)}- ${box} ${stepLink(session, step.id, step.content)}${wait}`;
        })
        .join("\n");

/** A change to the record a step names, as the person's edit makes it: a to-do's, or a task's title. */
type RecordChange =
  | { task: string; todos: Parameters<Tasks["todos"]>[2] }
  | { task: string; patch: { title: string } };

/** What one of the person's edits made of a plan's steps, and how its change reads. */
interface Applied {
  /** The change it makes to the record its step names, when it is a reword or a tick. */
  record?: RecordChange;
  step: string;
  steps: PlanStep[];
  /** The step's words before it; for an add, the step it follows ("" at the top). */
  was: string;
  /** The person's words (core `PlanChange.words`). */
  words: string;
}

/** Step `id` of `steps` and its place; refused when the plan has no such step. */
const placeOf = (steps: PlanStep[], id: string) => {
  const index = steps.findIndex((one) => one.id === id);
  const step = steps[index];
  if (!step) {
    return problem(404, {
      code: "plan-step-missing",
      detail: `This plan has no step ${id}: it may have changed since you opened it.`,
    });
  }
  return { index, step };
};

/** Step `id` of `steps` and where the block it heads (it and its children) starts and ends; refused when the plan has no such step. */
const blockAt = (steps: PlanStep[], id: string) => {
  const placed = placeOf(steps, id);
  if (placed instanceof ElysiaStatus) {
    return placed;
  }
  const [start, end] = blockOf(steps, placed.index);
  return { step: placed.step, start, end };
};

/** The person's words, trimmed; refused when there are none. */
const wordsOf = (given: string, what: string) => {
  const words = given.trim();
  if (!words) {
    return problem(400, {
      code: "plan-words-missing",
      detail: `${what} needs words.`,
    });
  }
  return words;
};

/** A step whose record the board has no more: nothing of its record changes. */
const goneProblem = (step: PlanStep) =>
  problem(409, {
    code: "plan-step-gone",
    detail: `${step.id} is no longer on the board, so it does not change.`,
  });

/** A reword of a step is its record's: the to-do's text, or the task's title. */
const reword = (
  steps: PlanStep[],
  edit: Extract<PlanEdit, { kind: "reword" }>
) => {
  const placed = placeOf(steps, edit.step);
  if (placed instanceof ElysiaStatus) {
    return placed;
  }
  const { step } = placed;
  if (step.gone) {
    return goneProblem(step);
  }
  const words = wordsOf(edit.content, "A step");
  if (words instanceof ElysiaStatus) {
    return words;
  }
  if (words === step.content) {
    return problem(400, {
      code: "plan-step-unchanged",
      detail: "The step reads the same as before.",
    });
  }
  // A note's words are its own: reworded on the step, no record changed.
  if (isNoteStep(step.id)) {
    const noted: Applied = {
      steps: steps.map((one) =>
        one.id === step.id ? { ...one, words, content: words } : one
      ),
      step: step.id,
      was: step.content,
      words,
    };
    return noted;
  }
  const applied: Applied = {
    steps,
    step: step.id,
    was: step.content,
    words,
    record: step.todo
      ? { task: step.task, todos: { edit: [{ todo: step.todo, text: words }] } }
      : { task: step.task, patch: { title: words } },
  };
  return applied;
};

/** A step naming `added` (read from its record), after step `after` at its depth, or at the plan's end. */
const add = (
  steps: PlanStep[],
  edit: Extract<PlanEdit, { kind: "add" }>,
  added: PlanStep
) => {
  if (steps.some((one) => one.id === added.id)) {
    return problem(409, {
      code: "plan-step-there",
      detail: `“${added.content}” is in this plan already.`,
    });
  }
  const next = [...steps];
  if (edit.after === undefined) {
    next.push({ ...added, depth: 0 });
    const last: Applied = {
      steps: next,
      step: added.id,
      was: steps.at(-1)?.content ?? "",
      words: added.content,
    };
    return last;
  }
  const placed = placeOf(steps, edit.after);
  if (placed instanceof ElysiaStatus) {
    return placed;
  }
  const { index, step: after } = placed;
  const [, end] = blockOf(steps, index);
  next.splice(end, 0, { ...added, depth: after.depth });
  const applied: Applied = {
    steps: next,
    step: added.id,
    was: after.content,
    words: added.content,
  };
  return applied;
};

const remove = (
  steps: PlanStep[],
  edit: Extract<PlanEdit, { kind: "remove" }>
) => {
  const block = blockAt(steps, edit.step);
  if (block instanceof ElysiaStatus) {
    return block;
  }
  const { step, start, end } = block;
  const next = [...steps];
  next.splice(start, end - start);
  const applied: Applied = {
    steps: next,
    step: step.id,
    was: step.content,
    words: "",
  };
  return applied;
};

const comment = (
  steps: PlanStep[],
  edit: Extract<PlanEdit, { kind: "comment" }>,
  at: Date
) => {
  const placed = placeOf(steps, edit.step);
  if (placed instanceof ElysiaStatus) {
    return placed;
  }
  const { index, step } = placed;
  const words = wordsOf(edit.text, "A comment");
  if (words instanceof ElysiaStatus) {
    return words;
  }
  const next = [...steps];
  next[index] = {
    ...step,
    comments: [...(step.comments ?? []), { at: at.toISOString(), text: words }],
  };
  const applied: Applied = {
    steps: next,
    step: step.id,
    was: step.content,
    words,
  };
  return applied;
};

/** A tick of a step is its to-do's; a task's step is done when its stage is, so it takes none. */
const tick = (steps: PlanStep[], edit: Extract<PlanEdit, { kind: "tick" }>) => {
  const placed = placeOf(steps, edit.step);
  if (placed instanceof ElysiaStatus) {
    return placed;
  }
  const { step } = placed;
  if (step.gone) {
    return goneProblem(step);
  }
  // A note is ticked on the step itself: it names no to-do.
  if (isNoteStep(step.id) && (step.status === "completed") !== edit.done) {
    const noted: Applied = {
      steps: steps.map((one) =>
        one.id === step.id
          ? { ...one, status: edit.done ? "completed" : "pending" }
          : one
      ),
      step: step.id,
      was: step.content,
      words: edit.done ? "done" : "not done",
    };
    return noted;
  }
  if (!step.todo) {
    return problem(409, {
      code: "plan-step-follows-stage",
      detail: `“${step.content}” is a task: its step is done when the task's stage is. Move the task instead.`,
    });
  }
  if ((step.status === "completed") === edit.done) {
    return problem(409, {
      code: "plan-step-ticked-already",
      detail: `“${step.content}” is ${edit.done ? "done" : "not done"} already.`,
    });
  }
  const applied: Applied = {
    steps,
    step: step.id,
    was: step.content,
    words: edit.done ? "done" : "not done",
    record: {
      task: step.task,
      todos: edit.done ? { tick: [step.todo] } : { untick: [step.todo] },
    },
  };
  return applied;
};

/** Where the step at `start` (depth `depth`) goes one place up: the start of the sibling before it. */
const siblingBefore = (
  steps: PlanStep[],
  start: number,
  depth: number
): number | undefined => {
  let before = start - 1;
  while (before >= 0 && (steps[before]?.depth ?? 0) > depth) {
    before -= 1;
  }
  return before >= 0 && (steps[before]?.depth ?? 0) === depth
    ? before
    : undefined;
};

const move = (steps: PlanStep[], edit: Extract<PlanEdit, { kind: "move" }>) => {
  const found = blockAt(steps, edit.step);
  if (found instanceof ElysiaStatus) {
    return found;
  }
  const { step, start, end } = found;
  const block = steps.slice(start, end);
  const next = [...steps];
  if (edit.by === -1) {
    const before = siblingBefore(steps, start, step.depth);
    if (before === undefined) {
      return problem(409, {
        code: "plan-step-first-at-level",
        detail: `“${step.content}” is the first step at its level.`,
      });
    }
    next.splice(start, block.length);
    next.splice(before, 0, ...block);
  } else {
    if (end >= steps.length || (steps[end]?.depth ?? 0) !== step.depth) {
      return problem(409, {
        code: "plan-step-last-at-level",
        detail: `“${step.content}” is the last step at its level.`,
      });
    }
    const [, nextEnd] = blockOf(steps, end);
    next.splice(start, nextEnd - start, ...steps.slice(end, nextEnd), ...block);
  }
  const applied: Applied = {
    steps: next,
    step: step.id,
    was: step.content,
    words: edit.by === -1 ? "up" : "down",
  };
  return applied;
};

/**
 * The person's edit applied to a plan's steps (read whole from their
 * records); refused, in words, when it names no step or changes nothing.
 * `added`: an add's step, read from its record.
 */
const applyEdit = (
  steps: PlanStep[],
  edit: PlanEdit,
  at: Date,
  added: PlanStep | undefined
) => {
  switch (edit.kind) {
    case "reword":
      return reword(steps, edit);
    case "add":
      return added
        ? add(steps, edit, added)
        : problem(404, {
            code: "plan-step-record-unknown",
            detail: `${edit.step} names no task or to-do on this session's board.`,
          });
    case "remove":
      return remove(steps, edit);
    case "comment":
      return comment(steps, edit, at);
    case "tick":
      return tick(steps, edit);
    case "move":
      return move(steps, edit);
    default:
      unhandled("edit", edit);
  }
};

/** A step as it is kept: its record by handle, none of the words read from it. */
const keptOf = ({
  content: _content,
  gone: _gone,
  task: _task,
  todo: _todo,
  wait: _wait,
  ...kept
}: PlanStep): KeptStep => kept;

/** The session `instanceId`, or its problem: the hub has none. */
export const planSessionOf = (
  db: Pick<DbShape, "getInstancesByIds">,
  instanceId: string
) => {
  const [row] = db.getInstancesByIds([instanceId]);
  if (!row) {
    return problem(404, {
      code: "plan-session-unknown",
      detail: "No session with that id on this hub.",
    });
  }
  return row;
};

/**
 * The waits a write of `written` takes off the steps `before` held: each
 * step whose wait the write leaves out or names otherwise, by its words
 * (`read`, the written steps as read) and what it waited on.
 */
const droppedOf = (
  before: readonly KeptStep[],
  written: readonly WrittenStep[],
  read: readonly PlanStep[]
): string[] =>
  before.flatMap((old) => {
    if (old.waitsOn === undefined || old.status === "completed") {
      return [];
    }
    const now = written.find((step) => step.id === old.id);
    if (now?.waitsOn === old.waitsOn) {
      return [];
    }
    const words = read.find((step) => step.id === old.id)?.content ?? old.id;
    return [stepWaitWords.named(words, old.waitsOn)];
  });

export const createPlans = (deps: PlansDeps) => {
  const { db, lifetime } = deps;
  /** The plan each session's followers last heard, by instance. */
  const held = new Map<string, Held>();
  /** The sessions whose steps were written since their plan was last read. */
  const unplaced = new Set<string>();
  /** Each session's queue: every read and send for it runs in turn. */
  const turns = makeKeyedLock();

  /**
   * Every plan's read, given out over the loop's turns: a hub that starts, a
   * screen that follows every conversation and a task hundreds of plans name
   * each ask for hundreds at once.
   */
  const readTurn = overTurns(PLANS_A_TURN);

  const rowOf = (instanceId: string) => planSessionOf(db, instanceId);

  /**
   * An attempt's task and its to-dos, read for its plan; nothing for a
   * session that is no attempt, and no to-dos once the task is gone from the
   * board: the attempt's own steps still read.
   */
  const attemptOf = Effect.fnUntraced(function* (row: InstanceRow) {
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    if (!(item?.taskId && item.projectId)) {
      return {};
    }
    const { projectId, taskId } = item;
    const read = yield* readTasks(deps.tasks, projectId, [taskId]);
    if (read instanceof ElysiaStatus) {
      return read;
    }
    const task = read.get(taskId);
    return task ? { taskId, todos: task.todos } : { taskId };
  });

  /** The session's steps as they stand, each read whole from its record ({@link readSteps}). */
  const stepsNow = (row: InstanceRow) =>
    readSteps(
      deps.tasks,
      recordsProjectOf(db, row),
      db.sessionPlan(row.id)?.steps ?? []
    );

  /** `steps` with what each open one waits on, as the one resolver has it now (tasks.ts `waitStates`). */
  const withWaits = Effect.fnUntraced(function* (
    projectId: string,
    steps: readonly PlanStep[]
  ) {
    const waiting = steps.flatMap(({ id, status, waitsOn }) =>
      waitsOn === undefined || status === "completed" ? [] : [{ id, waitsOn }]
    );
    const states = yield* Effect.promise(() =>
      deps.tasks.waitStates(
        projectId,
        waiting.map((one) => one.waitsOn)
      )
    );
    if (states instanceof ElysiaStatus && states.status !== 404) {
      return states;
    }
    // A project the hub has no more names none of them.
    if (states instanceof ElysiaStatus) {
      return [...steps];
    }
    const waits = new Map(waiting.map(({ id }, at) => [id, states[at]]));
    return steps.map((step): PlanStep => {
      const on = waits.get(step.id);
      return on
        ? {
            ...step,
            wait: {
              flag: on.flag,
              label: on.label,
              settled: on.settled,
              state: on.state,
            },
          }
        : step;
    });
  });

  /** The plan as it stands now: the session's own steps, read from their records, and an attempt's to-dos. */
  const compute = Effect.fnUntraced(function* (row: InstanceRow) {
    const own = db.sessionPlan(row.id);
    const attempt = yield* attemptOf(row);
    if (attempt instanceof ElysiaStatus) {
      return attempt;
    }
    const projectId = recordsProjectOf(db, row);
    const read = yield* readSteps(deps.tasks, projectId, own?.steps ?? []);
    if (read instanceof ElysiaStatus) {
      return read;
    }
    const steps = yield* withWaits(projectId, read);
    if (steps instanceof ElysiaStatus) {
      return steps;
    }
    const changes = db.planChangesOf(row.id, CHANGES_SHOWN).map(changeOf);
    const needs = planNeedsOf(row.id, steps, deps.needs());
    const plan: SessionPlan = {
      steps,
      ...(needs.length > 0 ? { needs } : {}),
      ...(own?.orphanedComments.length
        ? { orphanedComments: own.orphanedComments }
        : {}),
      ...(changes.length > 0 ? { changes } : {}),
      ...attempt,
    };
    return plan;
  });

  /**
   * A write of `steps` that would undo a change the person made since the
   * session last wrote its steps: thrown, naming each and the plan as it
   * stands, or the refusal of reading it. The changes are settled either
   * way: the session has heard them, so its next write goes through.
   */
  const undoRefused = Effect.fnUntraced(function* (
    row: InstanceRow,
    steps: Parameters<typeof undoes>[0]
  ) {
    const undone = db
      .unsettledPlanChanges(row.id)
      .filter((change) => undoes(steps, change));
    db.settlePlanChanges(row.id);
    if (undone.length === 0) {
      return;
    }
    const now = yield* stepsNow(row);
    if (now instanceof ElysiaStatus) {
      return now;
    }
    throw new Error(
      `Not written: the person changed your plan since you last wrote it, and these steps would undo it:\n${undone.map((change) => `- ${changeLine(change)}`).join("\n")}\n\nYour plan as it stands now:\n${stepLines(db, row.id, now)}\n\nWrite your steps again from it: the next write goes through as you give it.`
    );
  });

  /**
   * A change to a record the person's edit makes (a to-do reworded or
   * ticked, a task retitled), as theirs; the refusal of one that did not go.
   */
  const actOn = Effect.fnUntraced(function* (
    projectId: string,
    change: RecordChange
  ) {
    const done =
      "todos" in change
        ? yield* Effect.promise(() =>
            deps.tasks.todos(projectId, change.task, change.todos, YOU_ACTOR)
          )
        : yield* Effect.promise(() =>
            deps.tasks.update(projectId, change.task, change.patch, YOU_ACTOR)
          );
    return done instanceof ElysiaStatus ? done : undefined;
  });

  /**
   * Ticks each to-do a session's write completes that is not ticked yet, as
   * the session, one commit per task; the refusal of one that did not go.
   */
  const tickCompleted = Effect.fnUntraced(function* (
    row: InstanceRow,
    projectId: string,
    steps: readonly PlanStep[],
    written: readonly WrittenStep[],
    actor: TaskActor
  ) {
    const open = new Map(
      steps.flatMap((step) =>
        step.todo && !step.gone && step.status !== "completed"
          ? [[step.id, step] as const]
          : []
      )
    );
    const ticks = Map.groupBy(
      written.flatMap((step) => {
        const read = open.get(step.id);
        return step.status === "completed" && read?.todo
          ? [{ task: read.task, todo: read.todo }]
          : [];
      }),
      (one) => one.task
    );
    if (ticks.size === 0) {
      return;
    }
    for (const [task, todos] of ticks) {
      const ticked = yield* Effect.promise(() =>
        deps.tasks.todos(
          projectId,
          task,
          { tick: todos.map((one) => one.todo) },
          actor
        )
      );
      if (ticked instanceof ElysiaStatus) {
        return ticked;
      }
    }
    console.info(
      `[plans] ${shortId(row.id)}: its plan completed ${[...ticks.values()].flat().length} to-do(s), ticked`
    );
  });

  /**
   * The to-dos `asked` adds, each on its task, one commit a task, as
   * `actor`: each step's handle, by its place in `asked`; the first refusal.
   * One whose words an open to-do of its task has already, or one of this
   * plan's, is that to-do, unless another step names it: a write sent again,
   * after a refusal or as the plan is rewritten, files nothing twice.
   */
  const fileTodos = Effect.fnUntraced(function* (
    projectId: string,
    before: readonly KeptStep[],
    asked: readonly AskedStep[],
    tasks: ReadonlyMap<string, TaskWords>,
    actor: TaskActor
  ) {
    const handles = new Map<number, string>();
    const taken = new Set(asked.flatMap((step) => step.id ?? []));
    const planned = new Set(before.map((step) => step.id));
    /** Gives each step of `wanting` the first to-do of `task` that has its words, passes `fits` and stands under no other step; the steps left without one. */
    const give = (
      wanting: readonly { index: number; words: string }[],
      task: Pick<TaskWords, "id" | "todos">,
      fits: (todo: TaskWords["todos"][number], handle: string) => boolean
    ) =>
      wanting.filter(({ index, words }) => {
        const handle = task.todos
          .flatMap((todo) => {
            const one = todo.id && stepHandle({ task: task.id, todo: todo.id });
            return one &&
              !taken.has(one) &&
              sameWords(todo.text) === sameWords(words) &&
              fits(todo, one)
              ? [one]
              : [];
          })
          .at(0);
        if (handle === undefined) {
          return true;
        }
        taken.add(handle);
        handles.set(index, handle);
        return false;
      });
    const adds = Map.groupBy(
      asked.flatMap((step, index) =>
        step.id === undefined && step.task !== undefined
          ? [{ index, task: step.task, words: step.add }]
          : []
      ),
      (one) => one.task
    );
    for (const [id, wanted] of adds) {
      const task = tasks.get(id);
      const missing = task
        ? give(
            wanted,
            task,
            (todo, handle) => !todo.done || planned.has(handle)
          )
        : wanted;
      if (missing.length === 0) {
        continue;
      }
      const filed = yield* Effect.promise(() =>
        deps.tasks.todos(
          projectId,
          id,
          { add: missing.map(({ words }) => ({ text: words })) },
          actor
        )
      );
      if (filed instanceof ElysiaStatus) {
        return filed;
      }
      const [lost] = give(missing, filed, (todo) => !todo.done);
      if (lost) {
        return problem(500, {
          code: "todo-step-add-unfiled",
          detail: `Step ${lost.index + 1}'s to-do “${lost.words}” was not found on ${id} after it was filed. Read the task (task_read) and name the to-do with todo.`,
        });
      }
    }
    return handles;
  });

  /**
   * The steps a write asks for (`asked`), each with its record: the task,
   * to-do or note it names, or for one written by its words the note or the
   * to-do that has them ({@link standingNotes}, {@link fileTodos}), else a
   * new one. Refused whole, with nothing filed, when a step names what is
   * neither on the board nor on the plan (`before`), or when the write would
   * undo the person's change ({@link undoRefused}).
   */
  const recordsOf = Effect.fnUntraced(function* (
    row: InstanceRow,
    projectId: string,
    before: readonly KeptStep[],
    asked: readonly AskedStep[]
  ) {
    const notes = standingNotes(before, asked);
    const tasks = yield* readTasks(
      deps.tasks,
      projectId,
      asked.flatMap((step) => step.id ?? step.task ?? [])
    );
    if (tasks instanceof ElysiaStatus) {
      return tasks;
    }
    const had = new Map(before.map((step) => [step.id, step]));
    const unknown = asked.flatMap((step) => {
      const { id } = step;
      if (id === undefined) {
        return step.task !== undefined && !tasks.get(step.task)
          ? [step.task]
          : [];
      }
      const there = isNoteStep(id)
        ? had.has(id)
        : !readStep(tasks, { id, depth: 0, status: "pending" }).gone;
      return there ? [] : [id];
    });
    if (unknown.length > 0) {
      return problem(400, {
        code: "todo-step-record-unknown",
        detail: `${unknown.join(", ")} ${unknown.length === 1 ? "names" : "name"} no task or to-do on your project's board, and no step of your plan. File the task first (task_create), or write new words with add. The plan you had stands.`,
      });
    }
    const undoing = yield* undoRefused(
      row,
      asked.map(({ id, status }, index) => ({
        id: id ?? notes.get(index),
        status,
      }))
    );
    if (undoing) {
      return undoing;
    }
    // Every refusal of the write is behind it: only now is a to-do filed.
    const todos = yield* fileTodos(
      projectId,
      before,
      asked,
      new Map([...tasks].flatMap(([id, task]) => (task ? [[id, task]] : []))),
      sessionActor(row)
    );
    if (todos instanceof ElysiaStatus) {
      return todos;
    }
    return asked.map((step, index): WrittenStep => {
      const { add: said, id: named, task: _task, ...rest } = step;
      const id = named ?? todos.get(index) ?? notes.get(index) ?? noteHandle();
      return isNoteStep(id)
        ? { ...rest, id, words: said ?? had.get(id)?.words ?? id }
        : { ...rest, id };
    });
  });

  const snapshotOf = (
    instanceId: string,
    { plan, rev }: Held
  ): PlanSnapshot => ({
    type: "plan.snapshot",
    instanceId,
    rev,
    ...plan,
  });

  /**
   * Reads the plan into {@link held}, in the session's turn: the one held
   * before, the one held now (the same when nothing changed), and the patch
   * between them. Each step's row keeps whether it is done as read here
   * ({@link doneNow}). Steps written since the last read have what stands on them
   * placed here ({@link PlansDeps.stepsWritten}), before any follower hears
   * of them: one that reads its delegates again at the plan's frame reads
   * where they stand now, whichever read of the plan carried the write.
   */
  const readHeld = Effect.fnUntraced(function* (row: InstanceRow) {
    const written = unplaced.delete(row.id);
    const plan = yield* compute(row);
    if (plan instanceof ElysiaStatus) {
      if (written) {
        unplaced.add(row.id);
      }
      return plan;
    }
    // Whether each step is done now, before anyone is told of the plan.
    const kept = db.sessionPlan(row.id)?.steps ?? [];
    if (db.markPlanSteps(row.id, doneNow(kept, plan.steps))) {
      deps.waitsWritten(row.id);
    }
    const before = held.get(row.id);
    const patch = before ? createPatch(before.plan, plan) : [];
    const after: Held =
      before && patch.length === 0
        ? before
        : { plan, rev: (before?.rev ?? 0) + 1 };
    held.set(row.id, after);
    if (written) {
      deps.stepsWritten(row.id);
    }
    return { after, before, patch };
  });

  /**
   * Reads the plan and tells the followers what changed: nothing, a delta
   * from the last revision, or a snapshot when the change is most of it.
   */
  const settle = (instanceId: string) =>
    turns.withLock(
      instanceId,
      Effect.gen(function* () {
        yield* Effect.promise(readTurn);
        const row = rowOf(instanceId);
        if (row instanceof ElysiaStatus) {
          return row;
        }
        const read = yield* readHeld(row);
        if (read instanceof ElysiaStatus) {
          return read;
        }
        const { after, before, patch } = read;
        if (after !== before) {
          deps.publish(
            instanceId,
            before &&
              JSON.stringify(patch).length < JSON.stringify(after.plan).length
              ? { type: "plan.delta", instanceId, rev: after.rev, patch }
              : snapshotOf(instanceId, after)
          );
        }
        return after;
      })
    );

  /**
   * Keeps a session's steps as written: their waits are read again now, and
   * what stands on them is placed by the next read ({@link readHeld}).
   */
  const putSteps = (
    instanceId: string,
    ...written: [steps: KeptStep[], orphaned?: OrphanedComments[]]
  ): void => {
    db.putSessionSteps(instanceId, ...written);
    unplaced.add(instanceId);
    deps.waitsWritten(instanceId);
  };

  /** A plan read that could not be, in the hub's log. */
  const unread = (instanceId: string, words: string) =>
    console.warn(`[plans] ${instanceId}: ${words}`);

  /** `read` of a session's plan nobody awaits: one that could not be said in the hub's log. */
  const quietly = (
    instanceId: string,
    read: Effect.Effect<unknown>
  ): Effect.Effect<void> =>
    read.pipe(
      Effect.flatMap((answer) =>
        Effect.sync(() => {
          if (isProblem(answer)) {
            unread(instanceId, answer.response.detail);
          }
        })
      ),
      Effect.catchDefect((error) =>
        Effect.sync(() =>
          unread(
            instanceId,
            error instanceof Error ? error.message : String(error)
          )
        )
      )
    );

  const settleQuietly = (instanceId: string): void => {
    lifetime.fork("plan read", quietly(instanceId, settle(instanceId)));
  };

  /** {@link Plans.edit}'s work. */
  const edited = Effect.fnUntraced(function* (
    row: InstanceRow,
    edit: PlanEdit,
    to: PlanReceiver,
    settled: boolean
  ) {
    const at = new Date();
    const projectId = recordsProjectOf(db, row);
    const current = yield* stepsNow(row);
    if (current instanceof ElysiaStatus) {
      return current;
    }
    const added =
      edit.kind === "add"
        ? yield* readSteps(deps.tasks, projectId, [
            { id: edit.step.trim(), depth: 0, status: "pending" },
          ])
        : undefined;
    if (added instanceof ElysiaStatus) {
      return added;
    }
    const named = added?.[0];
    const applied = applyEdit(
      current,
      edit,
      at,
      named && !named.gone ? named : undefined
    );
    if (applied instanceof ElysiaStatus) {
      return applied;
    }
    if (applied.record) {
      const refused = yield* actOn(projectId, applied.record);
      if (refused) {
        return refused;
      }
    }
    const { steps, step, was, words } = applied;
    const change: PlanChangeRow = {
      id: crypto.randomUUID(),
      instanceId: row.id,
      receiver: receiverKey(to),
      kind: edit.kind,
      step,
      was,
      words,
      at,
      toldAt: null,
      sentUuid: null,
      settled,
      undelivered: null,
    };
    putSteps(row.id, steps.map(keptOf));
    db.putPlanChange(change);
    const now = yield* settle(row.id);
    if (now instanceof ElysiaStatus) {
      return now;
    }
    return change;
  });

  return {
    /**
     * The session is being deleted: the plan its followers last heard goes,
     * so a follower that subscribes is answered from its row, which no
     * longer reads.
     */
    forget(instanceId: string): void {
      held.delete(instanceId);
      unplaced.delete(instanceId);
    },

    /** What `GET /api/instances/:id/plan` answers: read now, and the followers told of any change. */
    read: (instanceId: string) =>
      lifetime.run(
        settle(instanceId).pipe(
          Effect.map((settled) =>
            settled instanceof ElysiaStatus ? settled : settled.plan
          )
        )
      ),

    /**
     * A follower subscribed, or found a gap: the plan whole, to it alone,
     * in turn with every delta so none lands before it.
     */
    snapshotTo(
      instanceId: string,
      send: (message: PlanSnapshot) => void
    ): void {
      lifetime.fork(
        "plan snapshot",
        quietly(
          instanceId,
          turns.withLock(
            instanceId,
            Effect.gen(function* () {
              const known = held.get(instanceId);
              if (known) {
                send(snapshotOf(instanceId, known));
                return;
              }
              yield* Effect.promise(readTurn);
              const row = rowOf(instanceId);
              if (row instanceof ElysiaStatus) {
                return row;
              }
              const read = yield* readHeld(row);
              if (read instanceof ElysiaStatus) {
                return read;
              }
              send(snapshotOf(instanceId, read.after));
            })
          )
        )
      );
    },

    /**
     * `todo_write`'s session scope: the session's steps, replaced whole,
     * every step's `waitsOn` with them: exactly what the write names. Each
     * step names a task or a to-do of the session's project, or a note of
     * this plan; one that names none is refused, naming it. A step written
     * by its words is the note, or the to-do, that has them already
     * ({@link standingNotes}, {@link fileTodos}), else a new one, filed only
     * once nothing of the write is refused. A to-do whose step it completes
     * is ticked, as the session. The person's comments stay on the
     * step naming the same record, else on the plan ({@link keepComments});
     * an outcome the write leaves out stays on its step while that is done
     * ({@link keepOutcomes});
     * an artifact asked at work on the plan stays held by its ask (needs.ts
     * `planHolds`), whatever the steps become. A write that would undo a
     * change the person made since the session last wrote its steps is
     * refused, naming each and the plan as it stands; the next write goes
     * through, whatever it says: the session has heard them.
     */
    write: (row: InstanceRow, asked: AskedStep[]) =>
      lifetime.run(
        Effect.gen(function* () {
          const projectId = recordsProjectOf(db, row);
          const plan = db.sessionPlan(row.id);
          const before = plan?.steps ?? [];
          const stood = db.planSteps(row.id);
          const steps = yield* recordsOf(row, projectId, before, asked);
          if (steps instanceof ElysiaStatus) {
            return steps;
          }
          const read = yield* readSteps(deps.tasks, projectId, steps);
          if (read instanceof ElysiaStatus) {
            return read;
          }
          const ticked = yield* tickCompleted(
            row,
            projectId,
            read,
            steps,
            sessionActor(row)
          );
          if (ticked) {
            return ticked;
          }
          const kept = keepComments(
            before,
            plan?.orphanedComments ?? [],
            keepOutcomes(before, steps, read)
          );
          putSteps(row.id, kept.steps, kept.orphaned);
          const settled = yield* settle(row.id);
          if (settled instanceof ElysiaStatus) {
            return settled;
          }
          const droppedWaits = droppedOf(stood, steps, read);
          return droppedWaits.length > 0
            ? { ...settled.plan, droppedWaits }
            : settled.plan;
        })
      ),

    /**
     * The person's change to a session's plan, applied to its steps and kept
     * in their words, for `to`; `settled` when the plan's own session never
     * hears it. Refused, in words, when it names no step of the plan or
     * changes nothing.
     */
    edit: (...change: Parameters<typeof edited>) =>
      lifetime.run(edited(...change)),

    /**
     * The step of session `instanceId`'s plan that `thing` stands on (core
     * plan.ts `stepAt`, the one rule), `kept` the one it stands on now: what
     * a delegate, an artifact and an ask are stamped with. Undefined when it
     * stands on none. Read from the steps as last read whole; from the steps
     * as kept while the hub has not read the plan since it started.
     */
    stepAt(
      instanceId: string,
      thing: StepThing = {},
      kept?: string | null
    ): string | undefined {
      const steps =
        held.get(instanceId)?.plan.steps ??
        db.planSteps(instanceId).map((step) => ({
          ...step,
          content: step.words ?? "",
        }));
      return stepAt(steps, thing, kept ?? undefined);
    },

    /** The session's steps as they stand (db `planSteps`): an open one naming a card or pin of an artifact holds its ask (needs.ts `planHolds`). */
    steps: (instanceId: string): readonly KeptStep[] =>
      db.planSteps(instanceId),

    /**
     * The hub started: the plan of every session not over is read, so each
     * step a tick or a move reached while the hub was down stands as its
     * record does ({@link readHeld}). All are asked for at once, so they share
     * one catch-up of each board (tasks.ts `words`); their reads begin over
     * the loop's turns ({@link readTurn}).
     */
    readEvery: Effect.suspend(() =>
      Effect.forEach(
        db.planSessionsNaming(),
        (instanceId) => quietly(instanceId, settle(instanceId)),
        { concurrency: "unbounded", discard: true }
      )
    ),

    /**
     * Needs you moved (artifacts/lane.ts, as it tells every screen): each
     * followed plan whose own needs it changes is read again, so the panel
     * says what Needs you says.
     */
    needsMoved(needs: readonly ArtifactNeed[]): void {
      for (const [instanceId, { plan }] of held) {
        const now = planNeedsOf(instanceId, plan.steps, needs);
        if (!Bun.deepEquals(now, plan.needs ?? [])) {
          settleQuietly(instanceId);
        }
      }
    },

    /**
     * The session's steps as the hub last read them whole, each in its
     * record's words, kept current by every read since; undefined while the
     * hub has not read its plan since it started. What a note that goes
     * ahead of a turn lists without waiting (plan-changes.ts `foldInto`).
     */
    known(instanceId: string): PlanStep[] | undefined {
      return held.get(instanceId)?.plan.steps;
    },

    /**
     * These sessions moved (board.ts, on every write of one): a plan with a
     * step that waits for one of them, by a name it no longer has, is read
     * again.
     */
    sessionsMoved(ids: Iterable<string>): void {
      const moved = new Set(ids);
      const stale = ({ wait, waitsOn }: PlanStep): boolean => {
        const target = wait && waitsOn ? waitTarget(waitsOn) : undefined;
        if (target?.kind !== "session") {
          return false;
        }
        const now = deps.continuationNow(target.instanceId);
        const [row] = moved.has(now) ? db.getInstancesByIds([now]) : [];
        return row !== undefined && boardTitle(row) !== wait?.label;
      };
      for (const [instanceId, { plan }] of held) {
        if (plan.steps.some(stale)) {
          settleQuietly(instanceId);
        }
      }
    },

    /** The plan's followers hear its changes' new state (told, or reaching no one). */
    changed(instanceId: string): void {
      settleQuietly(instanceId);
    },

    /**
     * A project's tasks changed: an attempt's to-dos may have ticked, and a
     * task or to-do a step names may have moved, been reworded or ticked.
     * Each plan it may have moved is read again, so its steps stand as their
     * records do and name what they wait for as it is called now: every session's not over, followed or not, and any other
     * held for its followers. What its steps wait on is step-waits.ts's: a
     * wait it takes off a step reads the plan again ({@link Plans.changed}).
     */
    taskChanged(event: TaskEvent): void {
      const plans = [...held];
      const naming = new Set([
        ...db.planSessionsNaming(event.id),
        ...plans
          .filter(([, { plan }]) =>
            plan.steps.some(
              (step) =>
                step.task === (event.id ?? step.task) ||
                (step.wait !== undefined &&
                  stepWaitsFor(step, { task: event.id }))
            )
          )
          .map(([instanceId]) => instanceId),
      ]);
      const attempts = new Set(
        plans
          .filter(
            ([, { plan }]) =>
              plan.taskId && plan.taskId === (event.id ?? plan.taskId)
          )
          .map(([instanceId]) => instanceId)
      );
      /** Whether the change is of the project the session's plan, or its attempt's task, is read from. */
      const reaches = (row: InstanceRow): boolean =>
        (naming.has(row.id) && recordsProjectOf(db, row) === event.projectId) ||
        (attempts.has(row.id) &&
          !!row.workItemId &&
          db.workItem(row.workItemId)?.projectId === event.projectId);
      for (const row of db.getInstancesByIds([...naming.union(attempts)])) {
        if (reaches(row)) {
          settleQuietly(row.id);
        }
      }
    },
  };
};

export type Plans = ReturnType<typeof createPlans>;

/** `GET /api/instances/:id/plan`: the session's plan, as its followers hold it. */
export const planRoutes = (plans: Plans) =>
  new Elysia().get("/api/instances/:id/plan", ({ params }) =>
    plans.read(params.id)
  );
