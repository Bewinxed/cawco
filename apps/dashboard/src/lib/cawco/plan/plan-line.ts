/**
 * A session's plan as the tasks its card draws (PlanGraph): core's groups
 * (core plan.ts `planGroups`), each step with what is known of it now: how it
 * stands (core plan-standing.ts), the questions open on it, the sessions it
 * was given to, and what it waits on that no line of the graph says. Read
 * from what the page already holds (plan-read.svelte.ts), each thing from
 * the record that has it; what no record says is not said.
 */
import {
  isNoteStep,
  noteParts,
  type PlanPart,
  type PlanStep,
  planGroups,
  type SessionPlan,
} from "@cawco/core/plan";
import {
  type SessionStanding,
  STANDINGS,
  type Standing,
  sessionsOn,
  standingOver,
  stepInHand,
  stepStanding,
} from "@cawco/core/plan-standing";
import type { WorkItemSummary } from "@cawco/core/protocol";
import type { TaskSummary, TaskWait } from "@cawco/core/task-views";
import {
  type WaitTarget,
  waitHandle,
  waitTarget,
} from "@cawco/core/wait-targets";
import { changingWords } from "@cawco/core/words/changing";
import { capitalised } from "@cawco/core/words/helpers";
import { taskLinkWords } from "@cawco/core/words/task-links";
import type { WorkItemState } from "@cawco/core/work-items";
import { isAsk, type WaitingRow } from "../waiting/rows";

/** A session on a step: at work on it now, or the last one, where that failed or was stopped. */
export interface PlanWorker {
  /** What it waits on the person for, as asked; null while nothing of it is open. */
  asked: string | null;
  /** How it ended, and why in a sentence, empty where nobody said; null while it is on it. */
  ended: { how: "failed" | "stopped"; why: string } | null;
  /** Why its session runs no turn, in the hub's words: its place in line, its account's limit, its machine's pause, its landing; null while nothing holds it. */
  held: string | null;
  /** The session. */
  id: string;
  /** What its delegate was called as it was handed over: one that waits to start has no session to name it yet. Null where only its task says it. */
  title: string | null;
}

/** Where a press on what a step waits on goes: a task beside the conversation, an artifact in its panel, or an address. */
type HoldOpens =
  | { kind: "artifact"; at: { card: string } | { pin: number }; id: string }
  | { kind: "session"; id: string }
  | { kind: "task"; step: string }
  | { kind: "url"; url: string };

/** Something a step waits on that neither a line nor a question says. */
export interface PlanHold {
  key: string;
  /** What of its words is the name of what it waits for; null for a time. */
  name: string | null;
  /** Null for a time. */
  opens: HoldOpens | null;
  words: string;
}

/** One step, with what is known of it now. */
interface PlanPiece {
  /** The questions on it, open with the person or being worked on for them. */
  asks: WaitingRow[];
  /** The session has begun it, by its own word. */
  begun: boolean;
  holds: PlanHold[];
  /** Its step's handle, which a chip names (`data-plan-row`). */
  id: string;
  /** What it is called: a note by how its words begin (core plan.ts `noteParts`). */
  name: string;
  /** What the board has it as: a note's words are all there is of it, and one that is gone opens nothing either. */
  record: "gone" | "note" | "task" | "todo";
  /** The rest of a note's words; empty for any other. */
  rest: string;
  /** How it stands by itself. */
  standing: Standing;
  /** The sessions on it. */
  workers: PlanWorker[];
}

/** A step under its task. */
export interface PlanTodo extends PlanPiece {
  /** How far in it stands under its task: 0 for its task's own. */
  depth: number;
  /** The plan names it, not its task's file alone. */
  planned: boolean;
}

export interface PlanTask extends PlanPiece {
  /** How it stands with what is under it. */
  stands: Standing;
  /** What stands under it, in the plan's order. */
  todos: PlanTodo[];
  /** The plan's open tasks it waits on, by id. */
  waits: string[];
}

/** The most finished tasks that stand by name while others are open: more say how many. */
export const NAMED_RUN = 3;

/** What the page holds of a plan's session, its delegates and its project. */
export interface PlanRecords {
  /** What the person calls an artifact; undefined while its name is not known. */
  artifact: (id: string) => string | undefined;
  /** What waits on the person in the conversation, each with the step of the plan the hub stamped it with. */
  asks: readonly { row: WaitingRow; step?: string }[];
  /** How a session stands now, as its mark has it. */
  doing: (session: string) => SessionStanding;
  /** The session's delegates, live and ended, that stand on a step. */
  items: readonly WorkItemSummary[];
  now: number;
  /** The plan's own session, and whether a turn of its own runs. */
  own: { busy: boolean; id: string };
  /** What a session is called. */
  session: (id: string) => string;
  /** The project's tasks; empty while they are not read. */
  tasks: readonly TaskSummary[];
}

/** A session given a step, by either record that says so. */
interface Given {
  endedAt: number | null;
  held: string | null;
  id: string;
  startedAt: number;
  state: WorkItemState;
  title: string | null;
  why: string;
}

/** Why a live delegate's session runs no turn. */
const heldBy = (item: WorkItemSummary): string | null => {
  const words =
    item.queued?.short ??
    item.machinePaused ??
    item.stalled ??
    item.checkQueue?.short;
  return words ? capitalised(words) : null;
};

const givenByItem = (item: WorkItemSummary): Given => ({
  endedAt: item.endedAt,
  held: heldBy(item),
  id: item.instanceId,
  startedAt: item.createdAt,
  state: item.state,
  title: item.title,
  why: item.firstLines.error,
});

const givenByTask = ({ attempts }: TaskSummary): Given[] =>
  attempts.map((attempt) => ({
    endedAt: attempt.endedAt,
    held: null,
    id: attempt.instanceId,
    startedAt: attempt.startedAt,
    state: attempt.state,
    title: null,
    why: attempt.endedHow ?? "",
  }));

const workerOf = (given: Given, asks: PlanRecords["asks"]): PlanWorker => ({
  asked:
    asks.find(({ row }) => row.from?.id === given.id && !row.workedOn)?.row
      .words ?? null,
  ended:
    given.endedAt === null
      ? null
      : {
          how: given.state === "failed" ? "failed" : "stopped",
          why: given.why,
        },
  held: given.held,
  id: given.id,
  title: given.title,
});

const workerStanding = (
  worker: PlanWorker,
  doing: PlanRecords["doing"]
): SessionStanding => {
  if (worker.ended) {
    return worker.ended.how === "failed" ? "failed" : "still";
  }
  return doing(worker.id);
};

/** Whether `target` is what question `row` asks: its card. A pin on the same page is a thing of its own to wait for. */
const asksFor = (target: WaitTarget | undefined, row: WaitingRow): boolean =>
  target?.kind === "card" &&
  !isAsk(row) &&
  row.key === `${target.artifactId}/card:${target.card}`;

/** A wait for what is called `name`, in words. */
const waitingFor = (name: string): Pick<PlanHold, "name" | "words"> => ({
  name,
  words: changingWords.waitingFor(name),
});

/** What a wait's target is called, and where it opens; a time that has passed holds nothing. */
const holdOf = (
  target: WaitTarget | undefined,
  records: PlanRecords
): Omit<PlanHold, "key"> | null => {
  switch (target?.kind) {
    case "time":
      return target.at > records.now
        ? {
            name: null,
            opens: null,
            words: changingWords.waitingUntil(target.at),
          }
        : null;
    case "pr":
      return {
        opens: { kind: "url", url: target.url },
        ...waitingFor(
          `${taskLinkWords.changeRequest(target.provider)} ${target.ref}`
        ),
      };
    case "run":
      return {
        opens: { kind: "url", url: target.url },
        ...waitingFor(`${taskLinkWords.run} ${target.id}`),
      };
    case "session":
      return {
        opens: { id: target.instanceId, kind: "session" },
        ...waitingFor(records.session(target.instanceId)),
      };
    case "task":
      return {
        opens: { kind: "task", step: target.id },
        ...waitingFor(
          records.tasks.find((task) => task.id === target.id)?.title ??
            target.id
        ),
      };
    case "card":
    case "pin": {
      const name = records.artifact(target.artifactId);
      return name === undefined
        ? null
        : {
            opens: {
              at:
                target.kind === "card"
                  ? { card: target.card }
                  : { pin: target.number },
              id: target.artifactId,
              kind: "artifact",
            },
            ...waitingFor(name),
          };
    }
    case undefined:
      return null;
    default:
      return target satisfies never;
  }
};

const recordOf = (step: PlanStep): PlanPiece["record"] => {
  if (step.gone) {
    return "gone";
  }
  if (isNoteStep(step.id)) {
    return "note";
  }
  return step.todo ? "todo" : "task";
};

/** The sessions given `step`, each once, by its delegates' work items and by its task's attempts; never the plan's own, which is not under itself. */
const givenTo = (
  task: TaskSummary | undefined,
  items: readonly WorkItemSummary[],
  own: string
): Given[] => {
  const given = new Map<string, Given>();
  for (const one of [
    ...(task ? givenByTask(task) : []),
    ...items.map(givenByItem),
  ].toSorted((a, b) => a.startedAt - b.startedAt)) {
    if (one.id !== own) {
      // Its task's word for how it ended says who stopped it.
      const said = given.get(one.id)?.why;
      given.set(one.id, { ...one, why: one.why || said || "" });
    }
  }
  return [...given.values()];
};

/** What a step waits on, its own wait and its task file's: the tasks a line leads from (`drawn`), and the rest in words, but for what a question on it (`asks`) or a session on it (`given`) already shows. */
const waitsOn = (
  step: PlanStep,
  task: TaskSummary | undefined,
  {
    asks,
    drawn,
    given,
    records,
  }: {
    asks: readonly WaitingRow[];
    drawn: (task: string) => boolean;
    given: readonly Given[];
    records: PlanRecords;
  }
): { holds: PlanHold[]; waits: string[] } => {
  const settling = new Map(
    (task?.waits ?? [])
      .filter((wait) => !wait.settled)
      .map((wait) => [wait.target, wait])
  );
  const handles = [
    ...new Map(
      [...(step.waitsOn ? [step.waitsOn] : []), ...settling.keys()].map(
        (written) => {
          const target = waitTarget(written);
          const handle = target ? waitHandle(target) : written;
          return [handle, { handle, target }] as const;
        }
      )
    ).values(),
  ];
  const shown = (target: WaitTarget | undefined): boolean =>
    asks.some((row) => asksFor(target, row)) ||
    (target?.kind === "session" &&
      given.some((one) => one.id === target.instanceId));
  const wordsOf = (
    wait: TaskWait | undefined
  ): Partial<Pick<PlanHold, "name" | "words">> => {
    if (wait?.flag) {
      const { flag, label } = wait;
      return { name: label, words: taskLinkWords.blocked(label, flag) };
    }
    return wait && wait.kind !== "time" ? waitingFor(wait.label) : {};
  };
  const isDrawn = (target: WaitTarget | undefined): string[] =>
    target?.kind === "task" && drawn(target.id) ? [target.id] : [];
  return {
    holds: handles.flatMap(({ handle, target }) => {
      const hold =
        isDrawn(target).length > 0 || shown(target)
          ? null
          : holdOf(target, records);
      return hold
        ? [{ ...hold, key: handle, ...wordsOf(settling.get(handle)) }]
        : [];
    }),
    waits: [...new Set(handles.flatMap(({ target }) => isDrawn(target)))],
  };
};

/** The plan's tasks in its own order, each with what stands under it. */
export function planTasks(
  plan: SessionPlan | undefined,
  records: PlanRecords
): PlanTask[] {
  if (!plan) {
    return [];
  }
  const { doing, own } = records;
  const groups = planGroups(plan);
  const byId = new Map(records.tasks.map((task) => [task.id, task]));
  const byStep = Map.groupBy(records.items, (item) => item.step ?? "");
  const openTasks = new Set(
    groups.filter((group) => !group.done).map((group) => group.id)
  );
  const open = plan.steps.filter((step) => step.status !== "completed");
  /** Each question on the one open step that waits on it, else on the one it was asked at. */
  const asksAt = Map.groupBy(
    records.asks,
    ({ row, step }) =>
      open.find((one) =>
        asksFor(one.waitsOn ? waitTarget(one.waitsOn) : undefined, row)
      )?.id ?? open.find((one) => one.id === step)?.id
  );
  const asksOn = (step: PlanStep): WaitingRow[] =>
    (asksAt.get(step.id) ?? []).map((ask) => ask.row);
  const isGiven = (step: string): boolean =>
    givenTo(byId.get(step), byStep.get(step) ?? [], own.id).some(
      (one) => one.endedAt === null
    );
  /** The step the plan's own session is at work on; an attempt that has begun none is on its task. */
  const atWork = ((): string | undefined => {
    if (!own.busy) {
      return;
    }
    return open.some((step) => step.status === "in_progress")
      ? stepInHand(plan.steps, isGiven)
      : plan.taskId;
  })();

  /** `step` as it stands, `over` the standings of the sessions on what it is part of: with none of its own, they move it. */
  const pieceOf = (
    step: PlanStep,
    over: readonly SessionStanding[],
    drawn: (task: string) => boolean
  ): { piece: PlanPiece; standings: SessionStanding[]; waits: string[] } => {
    const record = recordOf(step);
    const task = record === "task" ? byId.get(step.id) : undefined;
    const begun = step.status === "in_progress";
    const done = step.status === "completed";
    const given = done ? [] : givenTo(task, byStep.get(step.id) ?? [], own.id);
    // As the tasks are: the one that needs the person first, then what failed, then who is at work.
    const on = sessionsOn(given)
      .map((one) => workerOf(one, records.asks))
      .map((worker) => ({ at: workerStanding(worker, doing), worker }))
      .toSorted((a, b) => STANDINGS.indexOf(a.at) - STANDINGS.indexOf(b.at));
    const workers = on.map((one) => one.worker);
    const standings = on.map((one) => one.at);
    const asks = asksOn(step);
    const { holds, waits } = done
      ? { holds: [], waits: [] }
      : waitsOn(step, task, { asks, drawn, given, records });
    const moved = begun && workers.length === 0 && over.includes("moving");
    return {
      piece: {
        asks,
        begun,
        holds,
        id: step.id,
        ...(record === "note"
          ? noteParts(step.content)
          : { name: step.content, rest: "" }),
        record,
        standing: stepStanding({
          asks: asks.some((row) => !row.workedOn) || !!task?.needsYou,
          inHand: step.id === atWork || moved,
          sessions: standings,
          status: step.status,
          waits: waits.length + holds.length > 0,
        }),
        workers,
      },
      standings,
      waits,
    };
  };

  const under = (
    parts: readonly PlanPart[],
    over: readonly SessionStanding[]
  ): PlanTodo[] => {
    /** The sessions over the part read, by depth: each part's own, else those of what it stands in. */
    const overAt = [over];
    return parts.map(({ depth, planned, step }) => {
      const from = overAt[depth] ?? overAt.at(-1) ?? over;
      const { piece, standings } = pieceOf(step, from, () => false);
      overAt.length = depth + 1;
      overAt[depth + 1] = standings.length > 0 ? standings : from;
      return { ...piece, depth, planned };
    });
  };

  return groups.map(({ done, head, id, parts }): PlanTask => {
    const { piece, standings, waits } = pieceOf(
      head ?? {
        content: byId.get(id)?.title ?? id,
        depth: 0,
        id,
        status: done ? "completed" : "pending",
        task: id,
      },
      [],
      (task) => task !== id && openTasks.has(task)
    );
    const todos = under(parts, standings);
    return {
      ...piece,
      // The questions on what is under it stand at its head, so what waits on the person is read first.
      asks: [...piece.asks, ...parts.flatMap(({ step }) => asksOn(step))],
      stands: standingOver(
        piece.standing,
        todos.map((todo) => todo.standing)
      ),
      todos,
      waits,
    };
  });
}
