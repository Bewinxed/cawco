/**
 * A session's plan (Projects spec §5.2, "Every session's plan, in a panel"):
 * the tasks and to-dos it works on, and on a task attempt the task's
 * to-dos. One shape whatever the harness. A session keeps one only when its
 * work needs one; nothing asks it to.
 *
 * - **Steps** are links: each names a task (`tsk-12`) or a to-do of one
 *   (`tsk-12:td-3`), never words of its own (the owner, 2026-11-23: "the
 *   plan's steps should be composed from tasks and todos only"). A step's
 *   words and whether it is done are its record's, read at every read: a
 *   to-do's text and tick, a task's title and its stage (done or dropped is
 *   done). The session says which it works on (`in_progress`). The rest is
 *   Agent Client Protocol's plan entry
 *   (https://agentclientprotocol.com/protocol/v1/agent-plan: `content`,
 *   `status` "pending, in_progress, and completed", `priority`), plus
 *   `depth` for nesting by indent. Every write replaces the list whole, as
 *   ACP has it: "the Client must replace the current plan completely".
 *
 * - **The person's changes** ({@link PlanEdit}): a step reworded, added,
 *   removed, commented on, ticked or moved, recorded on the plan as a
 *   {@link PlanChange} in their words, and told to whoever the plan answers
 *   to (hub plan-changes.ts): the session itself, the session that delegated
 *   it, or a task attempt's Caw.
 *
 * Live, a session's followers hear it as AG-UI's state events
 * (https://docs.ag-ui.com/spec/1.0/basic): a snapshot when they subscribe or
 * the plan is replaced, else an RFC 6902 JSON Patch against the last one,
 * applied in sequence. `rev` orders them: a delta is for `rev - 1`, and a
 * client holding anything else sends {@link PlanResync} for a snapshot.
 */
import { type ArtifactNeed, unparked } from "./artifact-needs";
import { shortId } from "./short-id";
import type { WaitState } from "./task-views";
import { waitTarget } from "./wait-targets";

export const PLAN_STEP_STATUSES = [
  "pending",
  "in_progress",
  "completed",
] as const;
export type PlanStepStatus = (typeof PLAN_STEP_STATUSES)[number];

export const PLAN_STEP_PRIORITIES = ["high", "medium", "low"] as const;
export type PlanStepPriority = (typeof PLAN_STEP_PRIORITIES)[number];

/** The person's comment on a step, in their words. */
export interface PlanComment {
  /** When they wrote it, ISO 8601. */
  at: string;
  text: string;
}

/** The record a step names: a task, or a to-do of one. */
export interface StepRecord {
  task: string;
  todo?: string;
}

/**
 * A note step's handle: `note-3f2a1b9c`. A note is a step that names no
 * record of the board, its words its own ({@link KeptStep.words}): what
 * `todo_write`'s `add` files for a session that has no task to put a to-do
 * on, so a session with no task can still say what it waits on (hub
 * step-waits.ts). Later writes keep it, by this handle or by the same words
 * (hub plans.ts `standingNotes`): what stands on it stays.
 */
const NOTE = /^note-[0-9a-f]{8}$/u;

/** Whether a step handle names a note ({@link NOTE}): no task or to-do of the board. */
export const isNoteStep = (handle: string): boolean => NOTE.test(handle);

const LETTER = /\p{L}/u;
const SENTENCE_END = /[.:!?]/u;

/**
 * Where the name in a note's words ends: at its first full stop, or the
 * colon after a heading, past a number that only counts it ("1. Rebase") and
 * never inside a bracket; their length where they are one sentence.
 */
const nameEnd = (words: string): number => {
  let deep = 0;
  let named = false;
  for (let at = 0; at < words.length; at += 1) {
    const char = words[at];
    named ||= LETTER.test(char);
    if (char === "(") {
      deep += 1;
    } else if (char === ")") {
      deep = Math.max(0, deep - 1);
    } else if (
      named &&
      deep === 0 &&
      SENTENCE_END.test(char) &&
      words[at + 1]?.trim() === ""
    ) {
      return at;
    }
  }
  return words.length;
};

/** A note's words as its name, how they begin, and the rest: a session writes one as a sentence, or as a heading and a paragraph under it. */
export const noteParts = (words: string): { name: string; rest: string } => {
  const said = words.trim();
  const end = nameEnd(said);
  return { name: said.slice(0, end), rest: said.slice(end + 1).trim() };
};

/** A new note step's handle. */
export const noteHandle = (): string =>
  `note-${crypto.randomUUID().slice(0, 8)}`;

/** A to-do step's handle between its task and its to-do: `tsk-12:td-3`. */
const RECORD_JOIN = ":";

/** The step handle of a record: `tsk-12`, or `tsk-12:td-3` for a to-do. */
export const stepHandle = ({ task, todo }: StepRecord): string =>
  todo ? `${task}${RECORD_JOIN}${todo}` : task;

/** The record a step handle names ({@link stepHandle}). */
export const stepRecord = (handle: string): StepRecord => {
  const at = handle.indexOf(RECORD_JOIN);
  return at < 0
    ? { task: handle }
    : { task: handle.slice(0, at), todo: handle.slice(at + 1) };
};

/**
 * One step of a session's plan as it is kept: the record it names (its
 * handle, {@link stepHandle}), where it nests, and what the session said of
 * it. Its words and whether it is done are its record's, read as the plan
 * is ({@link PlanStep}).
 */
export interface KeptStep {
  /**
   * The person's comments on it, oldest first. A write of the session's
   * keeps them on the step naming the same record, wherever it stands; with
   * no such step they go to the plan's {@link SessionPlan.orphanedComments}.
   */
  comments?: PlanComment[];
  /** Nesting by indent: 0 for a top-level step, one more than its parent's for a sub-step. */
  depth: number;
  /** The record it names, by handle: unique in its plan. */
  id: string;
  /**
   * What came of it, in the session's words (`todo_write`'s `outcome`),
   * written with `completed`. A step done without the session's word (the
   * person's tick, a task's stage, a to-do ticked elsewhere) has none. Read
   * it with {@link PlanStep.status}: a record not done yet, or opened again,
   * leaves the step open with its outcome still on it.
   */
  outcome?: string;
  priority?: PlanStepPriority;
  /** As the session wrote it; a done record reads `completed` whatever it says. */
  status: PlanStepStatus;
  /**
   * What it waits on, set by the session (`todo_write`'s `waitsOn`, or its
   * `within` alone, a time): a task, a card, a pin, a pull request, a run,
   * a session or a date, as a task's `waits_on` keeps it
   * (wait-targets.ts), read by the hub's one resolver (hub task-waits.ts).
   * Its end (settled, flagged, or {@link waitsUntil} passed) wakes the
   * session and takes it off the step (hub step-waits.ts).
   */
  waitsOn?: string;
  /**
   * The deadline beside {@link waitsOn}, as a time target's handle keeps an
   * instant (`2026-12-01T06:00:00Z`): whichever comes first ends the wait
   * (`todo_write`'s `within` with a `waitsOn`). None on a step that waits on
   * nothing, or on a date alone.
   */
  waitsUntil?: string;
  /** A note step's own words ({@link isNoteStep}); none on a step that names a task or a to-do, whose words are its record's. */
  words?: string;
}

/** One step of a session's plan as it reads: its record's words and state with it. */
export interface PlanStep extends KeptStep, StepRecord {
  /** Its record's words: the to-do's text, or the task's title. */
  content: string;
  /** Its record is gone from the board: the task removed, or the to-do taken off it. */
  gone?: true;
  /** What it waits on ({@link KeptStep.waitsOn}) as the hub's one resolver has it now (hub task-waits.ts): on an open step alone. */
  wait?: StepWait;
}

/** What a step waits on, for who reads the plan: what it is called, where it stands, why nothing ends it but a person, and whether it is over: answered, say, while its session has yet to take the answer, which takes it off the step. */
export type StepWait = Pick<WaitState, "flag" | "label" | "settled" | "state">;

/** What stands on a step of a plan ({@link stepAt}), by what a step may name it by; empty for an ask, which no step names. */
export interface StepThing {
  /** An artifact of the session's, by its whole id. */
  artifact?: string;
  /**
   * It is over: a delegate that ended, an artifact already made. It stays on
   * its step while the plan has that step, and the work now at hand never
   * takes it.
   */
  over?: boolean;
  /** A delegate, by its session's whole id. */
  session?: string;
  /** The task a delegate is an attempt at (`tsk-12`), on the plan's own board. */
  task?: string;
}

/** Whether an open step's `waitsOn` names `thing`: a card or pin of the artifact, the delegate's session, or its task. */
export const stepWaitsFor = (
  step: Pick<KeptStep, "status" | "waitsOn">,
  { artifact, session, task }: StepThing
): boolean => {
  const target =
    step.status !== "completed" && step.waitsOn !== undefined
      ? waitTarget(step.waitsOn)
      : undefined;
  switch (target?.kind) {
    case "card":
    case "pin":
      return target.artifactId === artifact;
    case "session":
      return target.instanceId === session;
    case "task":
      return target.id === task;
    case "pr":
    case "run":
    case "time":
    case undefined:
      return false;
  }
};

/** A step as {@link stepAt} reads it: its record's words and state, never what the session last wrote of them. */
type StepRead = Pick<
  PlanStep,
  "content" | "depth" | "id" | "status" | "waitsOn"
>;

/** Whether a step's words name `thing`: a session by its handle or link (`cockpit#5a167bde`), an artifact by its link. */
const wordsName = (
  { content }: StepRead,
  { artifact, session }: StepThing
): boolean =>
  (session !== undefined &&
    (content.includes(`#${shortId(session)}`) || content.includes(session))) ||
  (artifact !== undefined && content.includes(artifact));

/** The step of `steps` that names `thing`: by its wait, else as its task's, else in its words; of several, `kept`, else the first open one. */
const stepNaming = (
  steps: readonly StepRead[],
  thing: StepThing,
  kept: string | undefined
): string | undefined => {
  for (const names of [
    (step: StepRead) => stepWaitsFor(step, thing),
    (step: StepRead) =>
      thing.task !== undefined && stepRecord(step.id).task === thing.task,
    (step: StepRead) => wordsName(step, thing),
  ]) {
    const naming = steps.filter(names);
    const step =
      naming.find((one) => one.id === kept) ??
      naming.find((one) => one.status !== "completed") ??
      naming[0];
    if (step) {
      return step.id;
    }
  }
};

/**
 * The step a session is at work on: the first in progress with none in
 * progress under it. One that waits on something is someone else's to move,
 * so it counts only when every step in progress waits.
 */
const stepAtWork = (steps: readonly StepRead[]): string | undefined => {
  const doing = steps.filter((step) => step.status === "in_progress");
  const moving = doing.filter((step) => step.waitsOn === undefined);
  const among = moving.length > 0 ? moving : doing;
  return among.find((step) => {
    const at = steps.indexOf(step);
    const next = steps.findIndex(
      (one, index) => index > at && one.depth <= step.depth
    );
    return !steps
      .slice(at + 1, next === -1 ? undefined : next)
      .some((one) => among.includes(one));
  })?.id;
};

/**
 * THE step of a session's plan `thing` stands on: what a delegate, an
 * artifact and an ask are stamped with as they happen, and what a plan
 * written later moves them to (hub plans.ts `stepAt`). In order: the step
 * that names it ({@link stepNaming}); the one it stands on (`kept`), while
 * the plan has it; the one the session is at work on ({@link stepAtWork}).
 * For a thing that is over ({@link StepThing.over}), the one it stands on
 * comes first, and the work at hand never takes it.
 *
 * A session often has several steps in progress, and names a delegate on its
 * step only in the plan it writes next, with the id `delegate` answered: the
 * step at work is a first guess, and a step that names the thing settles it.
 */
export const stepAt = (
  steps: readonly StepRead[],
  thing: StepThing,
  kept?: string
): string | undefined => {
  const stands = steps.some((step) => step.id === kept) ? kept : undefined;
  return thing.over
    ? (stands ?? stepNaming(steps, thing, kept))
    : (stepNaming(steps, thing, kept) ?? stands ?? stepAtWork(steps));
};

/**
 * The plan's own needs: what of a session waits on the person, exactly its
 * items in Needs you (artifact-needs.ts `unparked`, which the hub's
 * artifacts/needs.ts reads from questions.ts: an open card or design
 * graph's pick), in its order, that no open step's
 * `waitsOn` names a card or pin of ({@link stepWaitsFor}), by artifact
 * id. One a step names shows on that step. Derived on every read, never
 * stored: a page whose every question is answered, taken or withdrawn, or
 * deleted, is never named. The plan panel and Needs you say one thing.
 */
export const planNeedsOf = (
  session: string,
  steps: readonly Pick<KeptStep, "status" | "waitsOn">[],
  needs: readonly ArtifactNeed[]
): string[] =>
  unparked(needs)
    .filter(
      (need) =>
        need.instanceId === session &&
        !steps.some((one) => stepWaitsFor(one, { artifact: need.artifactId }))
    )
    .map((need) => need.artifactId);

/** The person's comments on a step no write of the session's has kept: the step's record, and the comments. */
export interface OrphanedComments {
  comments: PlanComment[];
  /** The record of the step they were written on, by handle ({@link stepHandle}). */
  step: string;
}

/** The person's changes to a plan, by what they do. */
export const PLAN_EDIT_KINDS = [
  "reword",
  "add",
  "remove",
  "comment",
  "tick",
  "move",
] as const;
export type PlanEditKind = (typeof PLAN_EDIT_KINDS)[number];

/**
 * The changes that start an idle session (a change to the work); a tick or a
 * move is recorded and heard on its next turn.
 */
export const PLAN_WAKING_EDITS: ReadonlySet<PlanEditKind> = new Set([
  "reword",
  "add",
  "remove",
  "comment",
]);

/**
 * How long after the person's last waking change an idle session is started,
 * all the changes of that window going as one message (the owner's pick,
 * 2026-10-20: "starts it working 3 seconds after your last edit").
 */
export const PLAN_WAKE_QUIET_MS = 3000;

/**
 * A person's change to a session's plan, as `POST /api/instances/:id/plan/edits`
 * takes it. A reword rewords the step's record (a to-do's text, a task's
 * title); a tick ticks a to-do, and a task's step follows its stage.
 */
export type PlanEdit =
  | { kind: "reword"; step: string; content: string }
  /** `step`: the record it names, by handle; `after`: the step it follows, at that step's depth; absent, the plan's end. */
  | { kind: "add"; step: string; after?: string }
  | { kind: "remove"; step: string }
  | { kind: "comment"; step: string; text: string }
  | { kind: "tick"; step: string; done: boolean }
  /** One place up (-1) or down (1) among the steps at its depth, its sub-steps with it. */
  | { kind: "move"; step: string; by: -1 | 1 };

/**
 * Who hears a change to a session's plan: the session itself, the session
 * that delegated it (a delegate's plan is its parent's to pass on), or the
 * project's Caw (a task attempt's plan: he dispatched it).
 */
export type PlanReceiver =
  { kind: "session"; instanceId: string } | { kind: "caw"; projectId: string };

/** A person's change, recorded on the plan in their words and told to its receiver. */
export interface PlanChange {
  /** When the person made it, ISO 8601. */
  at: string;
  id: string;
  kind: PlanEditKind;
  /** The step it changed (the step added, for `add`). */
  step: string;
  to: PlanReceiver;
  /** When it went to {@link to} in a message, ISO 8601; absent while it waits. */
  toldAt?: string;
  /** Why it reached no one, when nothing could take it. */
  undelivered?: string;
  /** The step's words before the change; for `add`, the step it follows ("" at the top). */
  was: string;
  /**
   * The person's words: the new words, the added step, the comment; `done` or
   * `not done` for a tick; `up` or `down` for a move; "" for a removal.
   */
  words: string;
}

/** One to-do of a task file (`## To-dos`), as a task read parses it. */
export interface TaskTodo {
  /** Nesting: 0 for a top-level to-do. */
  depth: number;
  done: boolean;
  /** Its marker, `td-3`; null on a to-do written without one. */
  id: string | null;
  /** Its position: `2` the second top-level to-do, `2.1` that one's first child. */
  path: string;
  /** The task it was promoted to (`tsk-152`), when its line ends in `→ #152`. */
  promoted: string | null;
  /** The words after the box and marker, without the promoted link. */
  text: string;
}

/** How far a task's to-dos have got: ticked, of all. */
export const todoProgress = (
  todos: readonly Pick<TaskTodo, "done">[]
): { done: number; total: number } => ({
  done: todos.filter((todo) => todo.done).length,
  total: todos.length,
});

/**
 * What `GET /api/instances/:id/plan` answers, and what the live frames keep
 * a client's copy equal to.
 */
export interface SessionPlan {
  /** The person's latest changes to it, newest last. */
  changes?: PlanChange[];
  /**
   * The plan's own needs: each artifact of the session's in Needs you, by
   * id, that no open step's `waitsOn` names ({@link planNeedsOf}). One a
   * step names shows on that step. Absent when there are none.
   */
  needs?: string[];
  /** The person's step comments whose step's words are gone from the list, oldest step first. Absent when none. */
  orphanedComments?: OrphanedComments[];
  /** CawCo's list: `todo_write`'s session scope, on every harness. */
  steps: PlanStep[];
  /** On a task attempt: the task. */
  taskId?: string;
  /** On a task attempt: the task's to-dos, nested and ticked as its file has them. */
  todos?: TaskTodo[];
}

/**
 * Rows written flat with a nesting depth (a plan's steps, a task file's
 * to-dos), as the tree they are: each hangs under the nearest row before it
 * that stands one level up.
 */
export const treeOf = <N extends { children: N[] }>(
  rows: readonly { depth: number; node: N }[]
): N[] => {
  const roots: N[] = [];
  const open: { depth: number; node: N }[] = [];
  for (const row of rows) {
    while (open.length > 0 && (open.at(-1)?.depth ?? 0) >= row.depth) {
      open.pop();
    }
    (open.at(-1)?.node.children ?? roots).push(row.node);
    open.push(row);
  }
  return roots;
};

/** A step under a task of a plan. */
export interface PlanPart {
  /** How far in it stands under its task: 0 for its task's own. */
  depth: number;
  /** The plan names it; else it is one of the attempt's task's to-dos its plan leaves out. */
  planned: boolean;
  step: PlanStep;
}

/** A plan's task, as its card lists it, with what stands under it. */
export interface PlanGroup {
  /** Its record says it is done; one the plan doesn't name, once all of it here is. */
  done: boolean;
  /** Its step; none where only to-dos of it are on the plan. */
  head: PlanStep | null;
  /** Its step's handle, or its task's. */
  id: string;
  parts: PlanPart[];
}

interface StepNode {
  children: StepNode[];
  step: PlanStep;
}

const partsUnder = (nodes: readonly StepNode[], depth: number): PlanPart[] =>
  nodes.flatMap(({ children, step }) => [
    { depth, planned: true, step },
    ...partsUnder(children, depth + 1),
  ]);

/** To-do `todo` of `task` as a step no plan wrote. */
const todoStep = (task: string, todo: TaskTodo): PlanStep => ({
  content: todo.text,
  depth: todo.depth,
  id: stepHandle({ task, todo: todo.id ?? todo.path }),
  status: todo.done ? "completed" : "pending",
  task,
  todo: todo.id ?? todo.path,
});

/**
 * A plan as its tasks, in its order: each step nothing stands over, with the
 * steps under it. A to-do written with no task over it stands under its own
 * task, one task for all of its to-dos; and an attempt's task holds every
 * to-do of its file in the file's order, those its plan leaves out too. What
 * the plan's card draws and what its button counts ({@link planProgress}).
 */
export const planGroups = (
  plan: Pick<SessionPlan, "steps" | "taskId" | "todos">
): PlanGroup[] => {
  const groups: Omit<PlanGroup, "done">[] = [];
  const groupOf = (task: string) => {
    const there = groups.find((one) => one.id === task);
    if (there) {
      return there;
    }
    const made = { head: null, id: task, parts: [] };
    groups.push(made);
    return made;
  };
  for (const { children, step } of treeOf(
    plan.steps.map((one) => ({
      depth: one.depth,
      node: { children: [], step: one } as StepNode,
    }))
  )) {
    if (step.todo) {
      groupOf(step.task).parts.push(
        { depth: 0, planned: true, step },
        ...partsUnder(children, 1)
      );
      continue;
    }
    // A to-do of it may stand before it.
    const group = groupOf(step.id);
    group.head = step;
    group.parts.push(...partsUnder(children, 0));
  }
  const { taskId, todos = [] } = plan;
  if (taskId && todos.length > 0) {
    const named = new Set(plan.steps.map((step) => step.id));
    if (todos.some((todo) => !named.has(todoStep(taskId, todo).id))) {
      const group = groupOf(taskId);
      const own = new Map(group.parts.map((part) => [part.step.id, part]));
      const filed = todos.map((todo): PlanPart => {
        const step = todoStep(taskId, todo);
        const part = own.get(step.id);
        own.delete(step.id);
        return {
          depth: todo.depth,
          planned: named.has(step.id),
          step: part?.step ?? step,
        };
      });
      group.parts = [...own.values(), ...filed];
    }
  }
  return groups.map((group) => ({
    ...group,
    done: group.head
      ? group.head.status === "completed"
      : group.parts.every(({ step }) => step.status === "completed"),
  }));
};

/**
 * How far a plan has got, in what its card lists ({@link planGroups}): its
 * tasks, or, while it is one task alone, the to-dos under it.
 */
export const planProgress = (
  plan: Pick<SessionPlan, "steps" | "taskId" | "todos">
): { done: number; total: number } => {
  const groups = planGroups(plan);
  const [only] = groups;
  return groups.length === 1 && only.parts.length > 0
    ? todoProgress(
        only.parts.map(({ step }) => ({ done: step.status === "completed" }))
      )
    : todoProgress(groups);
};

/** One RFC 6902 operation (https://www.rfc-editor.org/rfc/rfc6902). */
type JsonPatchOperation =
  | { op: "add" | "replace" | "test"; path: string; value: unknown }
  | { op: "remove"; path: string }
  | { op: "copy" | "move"; from: string; path: string };

/** Hub → a session's followers: the whole plan (AG-UI STATE_SNAPSHOT). */
export interface PlanSnapshot extends SessionPlan {
  instanceId: string;
  rev: number;
  type: "plan.snapshot";
}

/** Hub → a session's followers: the change from `rev - 1` to `rev` (AG-UI STATE_DELTA). */
export interface PlanDelta {
  instanceId: string;
  patch: JsonPatchOperation[];
  rev: number;
  type: "plan.delta";
}

/**
 * Client → hub: the sessions whose plan this socket follows beside the ones
 * it streams (the app's project page), the whole set each time.
 * One newly in the set is answered with its snapshot; deltas follow.
 */
export interface PlanFollow {
  instanceIds: string[];
  type: "plan.follow";
}

/** Client → hub: "my copy has a gap; send the plan whole". */
export interface PlanResync {
  instanceId: string;
  type: "plan.resync";
}
