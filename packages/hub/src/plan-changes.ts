/**
 * The person's changes to a session's plan, and who hears them when (the
 * owner's plan model, 2026-10-20; Projects spec §5.2 "The person changes a
 * plan"). A change is applied to the plan and kept in their words
 * (plans.ts `edit`); this decides where it goes:
 *
 * - **Who hears it** ({@link receiverOf}): the session whose plan it is; a
 *   delegate's plan, the session that delegated it, which decides what
 *   reaches the delegate; a task attempt's plan, the project's Caw, who
 *   dispatched the task and decides whether to tell the attempt, start a new
 *   one, or reshape the task.
 * - **When**: a receiver mid-turn hears every change at once, the one send
 *   path a person's message takes into a busy session, which folds it in at
 *   its next step. An idle one is started by a reword, an add, a removal or
 *   a comment {@link PLAN_WAKE_QUIET_MS} after the person's last such
 *   change, every change of that window in one message; a tick or a move
 *   starts nothing and goes ahead of the receiver's next turn, whoever starts
 *   it ({@link PlanChanges.foldInto}), or in its next `todo_write` answer.
 *   Every message lists each changed plan as its records say it: read for
 *   the message, or for a note ahead of a turn, as last read; a plan the hub
 *   has not read since it started is read first and its changes go into that
 *   turn, as a busy receiver's do.
 * - **An ended receiver** (finished, archived, a delegate whose item is
 *   done) is reopened by the same send, as the person's own words reopen
 *   it. One that cannot go on, its conversation or its workspace gone, is
 *   followed by a new session in the same project and place, opening on the
 *   change, the old session's plan and its records (open-items.ts): the
 *   hub's account of where it stood, since its transcript may be what is
 *   gone (`goOnFrom`).
 *
 * The person's words go into every message verbatim, step by step.
 */

import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  PLAN_WAKE_QUIET_MS,
  PLAN_WAKING_EDITS,
  type PlanEdit,
  type PlanReceiver,
  type PlanStep,
  type SessionPlan,
} from "@cawco/core/plan";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import { shortId } from "@cawco/core/short-id";
import { unhandled } from "@cawco/core/unhandled";
import { continuedTitle } from "@cawco/core/words/relaunch";
import { Effect, type Fiber } from "effect";
import { Elysia, ElysiaStatus, t } from "elysia";
import type { DbShape } from "./db";
import type { PlanChangeRow } from "./db/session-plans";
import type { HubLifetimeShape } from "./lifetime";
import type { createOpenItems } from "./open-items";
import type { PlanChangeCalls, PlanWords } from "./plan-change-calls";
import {
  type AskedStep,
  changeLine,
  changeSaid,
  type Plans,
  planSessionOf,
  receiverKey,
  receiverOfKey,
  stepLines,
} from "./plans";
import type { AnyProblem } from "./refusal";
import type { createSpawns } from "./spawns";

/** Several of them as one message. */
const joined = (parts: readonly PlanWords[]): PlanWords => ({
  personSaid: parts.flatMap((part) => part.personSaid),
  text: parts.map((part) => part.text).join("\n\n---\n\n"),
});

/** What became of a message to a session about its plan's changes. */
export type PlanTold =
  /** Its send's uuid: a send its session's gone conversation fails is carried on ({@link PlanChanges.cannotGoOn}). */
  | { kind: "taken"; uuid: string }
  /** It cannot go on: its conversation or its workspace is gone. */
  | { kind: "ended"; reason: string }
  | { kind: "refused"; reason: string };

export interface PlanChangesDeps {
  /** Whether a session is in a turn now, as its last pulse said. */
  busy: (instanceId: string) => boolean;
  /** What the hub has on screen of one session follows its rows to the one it goes on as (continuations.ts). */
  cardsGoOn: (from: string, to: string) => void;
  db: Pick<
    DbShape,
    | "artifacts"
    | "atomically"
    | "carryOn"
    | "carryOwn"
    | "closePlanChanges"
    | "control"
    | "getInstancesByIds"
    | "patchInstance"
    | "project"
    | "sentPlanChanges"
    | "untoldPlanChanges"
    | "untoldPlanReceivers"
    | "workItem"
    | "workspacesNamed"
  >;
  lifetime: HubLifetimeShape;
  /** The name the fleet shows a machine by. */
  machineName: (machineId: string) => string;
  /** A session's records, as the session going on from it reads them first (open-items.ts `read`). */
  openItems: Pick<ReturnType<typeof createOpenItems>, "read">;
  plans: Plans;
  /**
   * Whether the send under this uuid was never read: still pending, or
   * failed. Asked as a session's conversation is found gone, before its
   * pending sends are failed (sends.ts `settlePending` asks its machine
   * first), so a pending one counts: it can no longer be read.
   */
  sendUnread: (uuid: string) => boolean;
  /** A session as the fleet names it. */
  sessionName: (row: InstanceRow) => string;
  /** Starts the session that goes on, as the hub's own starts are (spawns.ts `spawnFromHub`). */
  spawnFromHub: ReturnType<typeof createSpawns>["spawnFromHub"];
  /** The person's words to a session, through the one send path (`PLAN_ORIGIN`). */
  tell: (instanceId: string, words: PlanWords) => PlanTold;
  /**
   * The person's change to an attempt's plan, a trigger on its task
   * (triggers.ts): whoever is on the task hears it. Undefined once someone
   * has it or it is held, else why not.
   */
  trigger: (
    projectId: string,
    planOf: string,
    words: PlanWords
  ) => Promise<string | undefined>;
}

/** Each changed plan's steps, by its session, as a message lists them. */
type PlansRead = Map<string, readonly PlanStep[]>;

/** A session as a message names it: its link, its title the label. */
const named = (row: InstanceRow): string =>
  sessionLink(row.id, row.title || row.derivedTitle || "a session");

export const createPlanChanges = (deps: PlanChangesDeps) => {
  const { db, plans } = deps;
  /** One quiet window per receiver: its fiber, waiting out the quiet, re-armed by each waking change. */
  const quiet = new Map<string, Fiber.Fiber<void>>();
  /** Ends `key`'s quiet window, if one is open, before it delivers. */
  const stopQuiet = (key: string): void => {
    quiet.get(key)?.interruptUnsafe();
    quiet.delete(key);
  };
  /** Each receiver's deliveries, one at a time and in order. */
  const turns = makeKeyedLock();

  const rowOf = (instanceId: string) => planSessionOf(db, instanceId);

  /** `opening` and `row`'s records (open-items.ts), the session going on from it reads first; the problem of a read that fails. */
  const goOnOpening = async (row: InstanceRow, opening: string) => {
    const open = await deps.openItems.read(row.id);
    if (open instanceof ElysiaStatus) {
      return open;
    }
    return `${opening}\n\n${open}`;
  };

  /** The folder a session goes on in from `row`: its own, or its project's checkout on its machine once its workspace is archived (a host-scope one's folder is the machine's own, there all the same). */
  const goOnCwd = (row: InstanceRow) => {
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
    return workspace?.state === "archived" && !workspace.host
      ? db
          .project(row.projectId ?? "")
          ?.places.find(
            (place) =>
              place.kind === "checkout" && place.machineId === row.machineId
          )?.path
      : row.cwd;
  };

  /**
   * The session that goes on from one that cannot: in its project, on its
   * machine, in its folder (its project's checkout there when its workspace
   * is gone), on its harness and model, under its parent, with all it had;
   * opening on `opening` and the old session's records. Its id; the problem
   * of its start or of a read of the old session's records, else throws why
   * it could not start.
   */
  const goOnFrom = async (
    row: InstanceRow,
    { personSaid, text: opening }: PlanWords
  ) => {
    const cwd = goOnCwd(row);
    if (!cwd) {
      throw new Error(
        `its workspace is gone, and its project has no checkout on ${deps.machineName(row.machineId)}`
      );
    }
    // Read before anything of it moves to the session that goes on.
    const opened = await goOnOpening(row, opening);
    if (typeof opened !== "string") {
      return opened;
    }
    const instanceId = crypto.randomUUID();
    const spawned = await deps.spawnFromHub(
      row.machineId,
      {
        instanceId,
        cwd,
        harness: row.harness,
        ...(row.model ? { model: row.model } : {}),
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...(row.parentInstanceId
          ? { parent: { instanceId: row.parentInstanceId } }
          : {}),
        title: continuedTitle(deps.sessionName(row)),
        spawnedBy: { instanceId: row.id },
      },
      "mainline",
      // It goes on with the row's work, as whoever started that.
      row.origin ?? "person",
      row.permissionMode ?? undefined,
      undefined,
      row
    );
    if (spawned instanceof ElysiaStatus) {
      return spawned;
    }
    // Whoever directs the row directs what it goes on in, which directs what
    // the row did, and has its plan, its reach grants and all else it had no
    // more use for (db `carryOn`). What is sent to the row goes there.
    db.atomically(() => {
      db.control.goesOnAs(row.id, instanceId);
      db.control.handOverAll(row.id, instanceId);
      db.carryOwn(row.id, instanceId);
      db.carryOn(row.id, instanceId);
      db.patchInstance(row.id, { continuedInto: instanceId });
    });
    deps.cardsGoOn(row.id, instanceId);
    const told = deps.tell(instanceId, { personSaid, text: opened });
    if (told.kind !== "taken") {
      throw new Error(told.reason);
    }
    return instanceId;
  };

  /**
   * Who hears a change to `row`'s plan: a task attempt's, whoever is on its
   * task (the trigger router, triggers.ts); a delegate's, the session that
   * delegated it; any other, the session.
   */
  const receiverOf = (row: InstanceRow): PlanReceiver => {
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    if (item?.taskId && item.projectId) {
      return { kind: "caw", projectId: item.projectId };
    }
    if (item && row.parentInstanceId) {
      return { kind: "session", instanceId: row.parentInstanceId };
    }
    return { kind: "session", instanceId: row.id };
  };

  /** The session that runs a receiver now: the session; a task's is the router's to find. */
  const sessionOfReceiver = (to: PlanReceiver): string | undefined =>
    to.kind === "session" ? to.instanceId : undefined;

  /**
   * The steps of each plan `rows` change, each read now from its records
   * (plans.ts `read`); the refusal of one that does not read.
   */
  const readPlans = async (rows: readonly PlanChangeRow[]) => {
    const read: PlansRead = new Map();
    for (const instanceId of new Set(rows.map((row) => row.instanceId))) {
      const plan = await plans.read(instanceId);
      if (plan instanceof ElysiaStatus) {
        return plan;
      }
      read.set(instanceId, plan.steps);
    }
    return read;
  };

  /**
   * The steps of each plan `rows` change as the hub last read them (plans.ts
   * `known`), for a note that cannot wait; undefined when one is not read
   * since the hub started.
   */
  const knownPlans = (rows: readonly PlanChangeRow[]) => {
    const read: PlansRead = new Map();
    for (const instanceId of new Set(rows.map((row) => row.instanceId))) {
      const steps = plans.known(instanceId);
      if (!steps) {
        return;
      }
      read.set(instanceId, steps);
    }
    return read;
  };

  /**
   * The message that tells `to` of `rows`, each plan's changes under the
   * words naming whose plan it is, then that plan as `read` holds it.
   */
  const message = (
    to: PlanReceiver,
    rows: PlanChangeRow[],
    read: PlansRead
  ): PlanWords => {
    const byPlan = new Map<string, PlanChangeRow[]>();
    for (const row of rows) {
      byPlan.set(row.instanceId, [...(byPlan.get(row.instanceId) ?? []), row]);
    }
    const parts = [...byPlan].map(([instanceId, changes]) => {
      const own = to.kind === "session" && to.instanceId === instanceId;
      const { whose, next } = own
        ? {
            whose: "your plan",
            next: "Work from it as it stands now; todo_write writes it.",
          }
        : othersPlan(to, instanceId);
      const text = [
        `The person changed ${whose}:`,
        ...changes.map((change) => `- ${changeLine(change)}`),
        "",
        `${own ? "Your plan" : "That plan"} now:`,
        stepLines(db, instanceId, read.get(instanceId) ?? []),
        "",
        next,
      ].join("\n");
      return { personSaid: changes.flatMap(changeSaid), text };
    });
    return joined(parts);
  };

  /** Whose plan another's is, as the message to its receiver names it, and what is the receiver's to decide. */
  const othersPlan = (
    to: PlanReceiver,
    instanceId: string
  ): { next: string; whose: string } => {
    const [owner] = db.getInstancesByIds([instanceId]);
    const who = owner ? named(owner) : "a session since removed";
    if (to.kind === "caw") {
      return {
        whose: `the plan of ${who}, an attempt at a task of this project`,
        next: "If you are that attempt, work from it as it stands; todo_write writes it. Else decide whether to tell it (handoff), start a new attempt, or reshape the task.",
      };
    }
    return {
      whose: `the plan of ${who}, your delegate`,
      next: "Your delegate has not heard this. Decide what reaches it (handoff).",
    };
  };

  /**
   * The session that goes on from `ended`, which cannot (its conversation or
   * workspace gone), told `said`: the changes closed as told, or as reaching
   * no one with why.
   */
  const goOn = async (
    ended: InstanceRow,
    reason: string,
    said: PlanWords,
    ids: string[]
  ): Promise<void> => {
    const unstarted = (why: string): void =>
      db.closePlanChanges(ids, {
        undelivered: `${reason}, and no new session started: ${why}`,
      });
    try {
      const next = await goOnFrom(ended, {
        ...said,
        text: `${named(ended)} cannot go on (${reason}), so this session goes on from it.\n\n${said.text}`,
      });
      if (typeof next !== "string") {
        unstarted(next.response.detail);
        return;
      }
      console.info(
        `[plan-changes] ${shortId(ended.id)} cannot go on (${reason}): the person's plan changes went to the new session ${shortId(next)}`
      );
      db.closePlanChanges(ids, { at: new Date() });
    } catch (error) {
      unstarted(error instanceof Error ? error.message : String(error));
    }
  };

  /** Each plan whose changes moved: its followers hear their new state. */
  const plansMoved = (rows: PlanChangeRow[]): void => {
    for (const instanceId of new Set(rows.map((row) => row.instanceId))) {
      plans.changed(instanceId);
    }
  };

  /** Runs `work` for `key` after whatever runs for it already; what it refused or threw goes to the hub's log. */
  const inOrder = (
    key: string,
    work: () => Promise<AnyProblem | undefined>
  ): Effect.Effect<void> => {
    const logged = (said: string) =>
      console.warn(`[plan-changes] ${key}: ${said}`);
    return turns
      .withLock(
        key,
        Effect.tryPromise({ try: () => work(), catch: (error) => error })
      )
      .pipe(
        Effect.flatMap((refused) =>
          Effect.sync(() => {
            if (refused) {
              logged(refused.response.detail);
            }
          })
        ),
        Effect.catch((error) =>
          Effect.sync(() =>
            logged(error instanceof Error ? error.message : String(error))
          )
        )
      );
  };

  /**
   * Changes to attempts' plans, each a trigger on its attempt's task
   * (triggers.ts), told before it goes so a send it makes folds none of
   * them in again (sends.ts `tellPlanFirst`); one nobody took is kept with
   * why.
   */
  const toTasks = async (
    to: Extract<PlanReceiver, { kind: "caw" }>,
    rows: PlanChangeRow[],
    read: PlansRead
  ): Promise<void> => {
    db.closePlanChanges(
      rows.map((row) => row.id),
      { at: new Date() }
    );
    for (const [planOf, changes] of Map.groupBy(
      rows,
      (row) => row.instanceId
    )) {
      const why = await deps.trigger(
        to.projectId,
        planOf,
        message(to, changes, read)
      );
      if (why !== undefined) {
        db.closePlanChanges(
          changes.map((one) => one.id),
          { undelivered: why }
        );
      }
    }
    plansMoved(rows);
  };

  /**
   * Tells `key`'s receiver every change it is owed, in one message, each
   * changed plan read first: a session through the one send path, Caw by his
   * wake. A session that cannot go on is followed by a new one
   * (`goOnFrom`); a refusal is kept on each change, in its words. A plan
   * that does not read leaves its changes owed, the refusal in the hub's log.
   */
  const deliver = (key: string): Effect.Effect<void> =>
    inOrder(key, async () => {
      stopQuiet(key);
      const read = await readPlans(db.untoldPlanChanges(key));
      if (read instanceof ElysiaStatus) {
        return read;
      }
      // Read again after the reads: a note ahead of a turn may have told
      // some meanwhile, and a change to a plan not read here waits for the
      // next delivery or note.
      const rows = db
        .untoldPlanChanges(key)
        .filter((row) => read.has(row.instanceId));
      if (rows.length === 0) {
        return;
      }
      const to = receiverOfKey(key);
      const ids = rows.map((row) => row.id);
      const words = message(to, rows, read);
      if (to.kind === "caw") {
        await toTasks(to, rows, read);
        return;
      }
      const told = deps.tell(to.instanceId, words);
      switch (told.kind) {
        case "taken":
          db.closePlanChanges(ids, { at: new Date(), sent: told.uuid });
          break;
        case "refused":
          db.closePlanChanges(ids, { undelivered: told.reason });
          break;
        case "ended": {
          const ended = rowOf(to.instanceId);
          if (ended instanceof ElysiaStatus) {
            return ended;
          }
          await goOn(ended, told.reason, words, ids);
          break;
        }
        default:
          unhandled("outcome", told);
      }
      plansMoved(rows);
    });

  /** Starts (again) `key`'s quiet window: its changes go once the person has been quiet that long. */
  const arm = (key: string): void => {
    stopQuiet(key);
    // Out of the map as it wakes, so nothing ends it once it delivers: the
    // delivery's own turn is what keeps a second one from starting.
    const window = deps.lifetime.fork(
      "plan wake quiet",
      Effect.sleep(PLAN_WAKE_QUIET_MS).pipe(
        Effect.andThen(
          Effect.sync(() => {
            if (quiet.get(key) === window) {
              quiet.delete(key);
            }
          })
        ),
        Effect.andThen(deliver(key))
      )
    );
    quiet.set(key, window);
  };

  /**
   * What `instanceId` is owed of its plans' changes, as words a note ahead
   * of its next turn carries, the changes then told: a session's own.
   * Undefined when it is owed nothing, or when a plan they change is not
   * read since the hub started: those are read and told now ({@link
   * deliver}), into the turn this note would have gone ahead of.
   */
  const foldInto = (instanceId: string): PlanWords | undefined => {
    const keys = [receiverKey({ kind: "session", instanceId })];
    const words: PlanWords[] = [];
    for (const key of keys) {
      const rows = db.untoldPlanChanges(key);
      if (rows.length === 0) {
        continue;
      }
      const read = knownPlans(rows);
      if (!read) {
        deps.lifetime.fork("plan changes read for a turn", deliver(key));
        continue;
      }
      stopQuiet(key);
      words.push(message(receiverOfKey(key), rows, read));
      db.closePlanChanges(
        rows.map((one) => one.id),
        { at: new Date() }
      );
      plansMoved(rows);
    }
    return words.length > 0 ? joined(words) : undefined;
  };

  return {
    receiverOf,
    foldInto,

    /**
     * The person's change to `instanceId`'s plan: applied and kept, then
     * told by the rules above. Answers the plan as it now stands.
     */
    async edit(instanceId: string, edit: PlanEdit) {
      const row = rowOf(instanceId);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const to = receiverOf(row);
      const own = to.kind === "session" && to.instanceId === row.id;
      const change = await plans.edit(row, edit, to, !own);
      if (change instanceof ElysiaStatus) {
        return change;
      }
      const key = receiverKey(to);
      const running = sessionOfReceiver(to);
      if (running && deps.busy(running)) {
        await deps.lifetime.run(deliver(key));
      } else if (PLAN_WAKING_EDITS.has(edit.kind)) {
        arm(key);
      }
      return await plans.read(instanceId);
    },

    /**
     * `todo_write`'s session scope (plans.ts `write`), its answer carrying
     * what the session is owed of its plans' changes, those then told.
     */
    async written(row: InstanceRow, steps: AskedStep[]) {
      const plan = await plans.write(row, steps);
      if (plan instanceof ElysiaStatus) {
        return plan;
      }
      const heard = foldInto(row.id);
      const answered: SessionPlan & { personChanged?: string } = heard
        ? { ...plan, personChanged: heard.text }
        : plan;
      return answered;
    },

    /**
     * `instanceId` cannot go on: starting it found its conversation gone,
     * so what it was sent and never read never will be. The changes whose
     * message it never read go on to a new session from it, as a change to
     * a session known to have ended does.
     */
    cannotGoOn(instanceId: string, reason: string): void {
      const key = receiverKey({ kind: "session", instanceId });
      deps.lifetime.fork(
        "plan changes carried on",
        inOrder(key, async () => {
          const rows = db
            .sentPlanChanges(key)
            .filter((row) => row.sentUuid && deps.sendUnread(row.sentUuid));
          if (rows.length === 0) {
            return;
          }
          const ended = rowOf(instanceId);
          if (ended instanceof ElysiaStatus) {
            return ended;
          }
          const read = await readPlans(rows);
          if (read instanceof ElysiaStatus) {
            return read;
          }
          await goOn(
            ended,
            reason,
            message(receiverOfKey(key), rows, read),
            rows.map((row) => row.id)
          );
          plansMoved(rows);
        })
      );
    },

    /**
     * At the hub's start: a quiet window the last process left open goes on,
     * for each receiver still owed a change that starts it.
     */
    resume(): void {
      for (const key of db.untoldPlanReceivers()) {
        if (
          db
            .untoldPlanChanges(key)
            .some((row) => PLAN_WAKING_EDITS.has(row.kind))
        ) {
          arm(key);
        }
      }
    },
  } satisfies PlanChangeCalls & { [member: string]: unknown };
};

export type PlanChanges = ReturnType<typeof createPlanChanges>;

const stepId = () => t.String({ minLength: 1 });
const words = () => t.String({ minLength: 1 });

/** The person's change, as the route takes it. */
const PLAN_EDIT_SCHEMA = t.Union([
  t.Object({ kind: t.Literal("reword"), step: stepId(), content: words() }),
  t.Object({
    kind: t.Literal("add"),
    step: stepId(),
    after: t.Optional(stepId()),
  }),
  t.Object({ kind: t.Literal("remove"), step: stepId() }),
  t.Object({ kind: t.Literal("comment"), step: stepId(), text: words() }),
  t.Object({ kind: t.Literal("tick"), step: stepId(), done: t.Boolean() }),
  t.Object({
    kind: t.Literal("move"),
    step: stepId(),
    by: t.Union([t.Literal(-1), t.Literal(1)]),
  }),
]);

/**
 * `POST /api/instances/:id/plan/edits`: the person's change to a session's
 * plan, answered with the plan as it now stands. The owner's alone (hub-auth
 * lists it for no session), so no agent's edit ever comes this way.
 */
export const planChangeRoutes = (changes: PlanChanges) =>
  new Elysia().post(
    "/api/instances/:id/plan/edits",
    { params: t.Object({ id: t.String() }), body: PLAN_EDIT_SCHEMA },
    ({ params, body }) => changes.edit(params.id, body)
  );
