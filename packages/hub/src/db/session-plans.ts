/**
 * A session's plan and its changes: its steps and the person's comments on
 * them as rows (`session_plan_steps`, `session_plan_step_comments`), put
 * together as core's `KeptStep` list for whoever reads the plan whole, and
 * queried as rows for each session's step in progress and each step's wait.
 * A step names its record; its words are read from that record (plans.ts).
 */

import {
  isNoteStep,
  type KeptStep,
  type OrphanedComments,
  type PlanComment,
  stepHandle,
  stepRecord,
} from "@cawco/core/plan";
import { OVER_STATUSES } from "@cawco/core/protocol";
import { taskTarget } from "@cawco/core/wait-targets";
import {
  and,
  asc,
  count,
  desc,
  eq,
  isNotNull,
  isNull,
  like,
  notInArray,
  or,
} from "drizzle-orm";
import type { DbCore } from "./core";
import { inArray } from "./in-array";
import {
  instances,
  planChanges,
  planWakes,
  queuedWorkItems,
  sessionPlanStepComments,
  sessionPlanSteps,
  sessionPlans,
  workItems,
} from "./schema";
import { planLinkOwner, syncTaskLinks, waitLinks } from "./task-links";
import type { Tx } from "./tx";

/**
 * A session's plan as it stands: its row, its steps with the person's
 * comments on them in order, and its orphaned comments, put together from
 * their rows.
 */
export interface StoredPlan {
  instanceId: string;
  orphanedComments: OrphanedComments[];
  steps: KeptStep[];
  updatedAt: Date;
}

/** A step as its row holds it: as the session wrote it, and whether it is done now (schema.ts `sessionPlanSteps.done`). */
type StepRow = KeptStep & { done: boolean };

/** A step not done as it stands: what every query for open steps and their waits reads. */
export const stepOpen = eq(sessionPlanSteps.done, false);

export type PlanChangeRow = typeof planChanges.$inferSelect;

export type PlanWakeRow = typeof planWakes.$inferSelect;

/** An open wait on a step of a session's plan, as step-waits.ts reads it: the step not done, the session not over. */
export interface OpenPlanWait {
  instanceId: string;
  /** The step's record (core plan.ts `stepHandle`): unique in its plan. */
  step: string;
  /** What it waits on, as a file keeps it. */
  waitsOn: string;
  /** Its deadline, an instant's handle; null: none. */
  waitsUntil: string | null;
}

export interface SessionPlansDb {
  /** Marks changes told (`at`, by the message `sent` to a session), or reaching no one (`undelivered`). */
  readonly closePlanChanges: (
    ids: readonly string[],
    outcome: { at: Date; sent?: string } | { undelivered: string }
  ) => void;
  /**
   * Takes the waits that ended off a session's steps, each step by its
   * record and only while it still waits on what ended (a write since that
   * named another wait keeps it), and keeps the send that tells the session
   * of those it took (`wake`, from the steps taken; null: none to send), in
   * the same transaction: so a crash between the two loses no wake
   * (step-waits.ts). The steps whose wait it took off.
   */
  readonly endPlanWaits: (
    instanceId: string,
    ended: readonly Pick<OpenPlanWait, "step" | "waitsOn">[],
    wake: (taken: readonly string[]) => Omit<PlanWakeRow, "instanceId"> | null
  ) => string[];
  /**
   * Keeps whether each of a session's steps is done now, by step
   * (plans.ts `readHeld`); whether that moved any.
   */
  readonly markPlanSteps: (
    instanceId: string,
    done: ReadonlyMap<string, boolean>
  ) => boolean;
  /** Every open wait of every session not over (step-waits.ts's start), or one session's. */
  readonly openPlanWaits: (instanceId?: string) => OpenPlanWait[];
  /** The wakes not handed to the send path yet, oldest first. */
  readonly owedPlanWakes: () => PlanWakeRow[];
  /** A plan's latest `limit` changes, oldest first. */
  readonly planChangesOf: (
    instanceId: string,
    limit: number
  ) => PlanChangeRow[];
  /** The sessions not over whose plan has a step on task `task` or a to-do of it; with none named, on any task. */
  readonly planSessionsNaming: (task?: string) => string[];
  /** A session's steps as they stand: `completed` when done now, else the session's word, `pending` where that was `completed`. */
  readonly planSteps: (instanceId: string) => KeptStep[];
  /** How many plan steps not done, in sessions not over, wait on `target` (as a file keeps it): a condition checks while one does. */
  readonly planStepsWaiting: (target: string) => number;
  /** How many open waits a session's plan holds: what a turn's end, a hold and a push read. */
  readonly planWaitsOpen: (instanceId: string) => number;
  /** A wake the send path holds a record of now: it is owed no more. */
  readonly planWakeSent: (id: string) => void;
  /** Keeps one change the person made to a session's plan (plan-changes.ts). */
  readonly putPlanChange: (row: PlanChangeRow) => void;
  /** Replaces a session's own steps whole; `orphanedComments` given, those too. */
  readonly putSessionSteps: (
    instanceId: string,
    steps: KeptStep[],
    orphanedComments?: OrphanedComments[]
  ) => void;
  /** The changes told to `receiver` by a message still on record (core `PlanChange`, `sent_uuid`). */
  readonly sentPlanChanges: (receiver: string) => PlanChangeRow[];
  /** What a session last wrote of its own plan through `todo_write` (plans.ts), each step's status its word then ({@link planSteps} says how it stands), and the person's comments on it. */
  readonly sessionPlan: (instanceId: string) => StoredPlan | undefined;
  /** The plan's own session has written its steps, or heard why a write was refused. */
  readonly settlePlanChanges: (instanceId: string) => void;
  /** A plan's changes its own session has not written its steps over since. */
  readonly unsettledPlanChanges: (instanceId: string) => PlanChangeRow[];
  /** What `receiver` is still owed, oldest first: not told, and nothing said it could not be. */
  readonly untoldPlanChanges: (receiver: string) => PlanChangeRow[];
  /** Every receiver still owed a change. */
  readonly untoldPlanReceivers: () => string[];
}

type Reader = Pick<Tx, "select">;

/** A session's steps in their order, each with the person's comments on it in theirs. */
const stepRowsOf = (tx: Reader, instanceId: string): StepRow[] => {
  const comments = new Map<string, PlanComment[]>();
  for (const row of tx
    .select()
    .from(sessionPlanStepComments)
    .where(
      and(
        eq(sessionPlanStepComments.instanceId, instanceId),
        isNotNull(sessionPlanStepComments.stepId)
      )
    )
    .orderBy(asc(sessionPlanStepComments.ord))
    .all()) {
    if (row.stepId !== null) {
      comments.set(row.stepId, [
        ...(comments.get(row.stepId) ?? []),
        { at: row.at, text: row.text },
      ]);
    }
  }
  return tx
    .select()
    .from(sessionPlanSteps)
    .where(eq(sessionPlanSteps.instanceId, instanceId))
    .orderBy(asc(sessionPlanSteps.position))
    .all()
    .map((row): StepRow => {
      const on = comments.get(row.id);
      return {
        id: row.id,
        depth: row.depth,
        status: row.status,
        done: row.done,
        ...(row.priority === null ? {} : { priority: row.priority }),
        ...(row.waitsOn === null ? {} : { waitsOn: row.waitsOn }),
        ...(row.waitsUntil === null ? {} : { waitsUntil: row.waitsUntil }),
        ...(row.words === null ? {} : { words: row.words }),
        ...(row.outcome === null ? {} : { outcome: row.outcome }),
        ...(on ? { comments: on } : {}),
      };
    });
};

/** A session's steps as it last wrote them. */
const stepsOf = (tx: Reader, instanceId: string): KeptStep[] =>
  stepRowsOf(tx, instanceId).map(({ done: _done, ...step }) => step);

/** A plan's orphaned comments: a group wherever the words they were written on change, in their order. */
const orphansOf = (tx: Reader, instanceId: string): OrphanedComments[] => {
  const groups: OrphanedComments[] = [];
  for (const row of tx
    .select()
    .from(sessionPlanStepComments)
    .where(
      and(
        eq(sessionPlanStepComments.instanceId, instanceId),
        isNull(sessionPlanStepComments.stepId)
      )
    )
    .orderBy(asc(sessionPlanStepComments.ord))
    .all()) {
    const step = row.orphanStep ?? "";
    const comment = { at: row.at, text: row.text };
    const last = groups.at(-1);
    if (last?.step === step) {
      last.comments.push(comment);
    } else {
      groups.push({ step, comments: [comment] });
    }
  }
  return groups;
};

/** What a session's steps wait on, each once, in the list's order. */
const waitsOf = (tx: Reader, instanceId: string): string[] => [
  ...new Set(
    tx
      .select({ waitsOn: sessionPlanSteps.waitsOn })
      .from(sessionPlanSteps)
      .where(
        and(
          eq(sessionPlanSteps.instanceId, instanceId),
          isNotNull(sessionPlanSteps.waitsOn)
        )
      )
      .orderBy(asc(sessionPlanSteps.position))
      .all()
      .flatMap((row) => (row.waitsOn === null ? [] : [row.waitsOn]))
  ),
];

/** Open waits: on steps not done now, in sessions not over; one session's, or every one's. */
const openWaitsOf = (tx: Reader, instanceId?: string): OpenPlanWait[] =>
  tx
    .select({
      instanceId: sessionPlanSteps.instanceId,
      step: sessionPlanSteps.id,
      waitsOn: sessionPlanSteps.waitsOn,
      waitsUntil: sessionPlanSteps.waitsUntil,
    })
    .from(sessionPlanSteps)
    .innerJoin(instances, eq(instances.id, sessionPlanSteps.instanceId))
    .where(
      and(
        isNotNull(sessionPlanSteps.waitsOn),
        stepOpen,
        notInArray(instances.status, [...OVER_STATUSES]),
        instanceId === undefined
          ? undefined
          : eq(sessionPlanSteps.instanceId, instanceId)
      )
    )
    .orderBy(asc(sessionPlanSteps.instanceId), asc(sessionPlanSteps.position))
    .all()
    .flatMap((row) =>
      row.waitsOn === null ? [] : [{ ...row, waitsOn: row.waitsOn }]
    );

/** Its waits on pull requests and Actions runs are its plan's link rows, as a task's are its file's. */
const syncPlanLinks = (tx: Tx, instanceId: string): void => {
  const projectId = tx
    .select({ projectId: instances.projectId })
    .from(instances)
    .where(eq(instances.id, instanceId))
    .get()?.projectId;
  if (projectId) {
    syncTaskLinks(
      tx,
      projectId,
      planLinkOwner(instanceId),
      waitLinks(waitsOf(tx, instanceId))
    );
  }
};

/**
 * Replaces a session's steps whole with `steps` and the person's comments
 * on them, its orphaned comments with `orphaned` (kept as they are when
 * not given), and its link rows with what the steps wait on. Its plan's
 * row is made when it has none. A step says whether it is done when it comes
 * from a row; one written new is done by its word until the plan is read.
 */
const writeSteps = (
  tx: Tx,
  instanceId: string,
  steps: readonly (KeptStep & Partial<Pick<StepRow, "done">>)[],
  orphaned?: readonly OrphanedComments[]
): void => {
  const updatedAt = new Date();
  tx.insert(sessionPlans)
    .values({ instanceId, updatedAt })
    .onConflictDoUpdate({
      target: sessionPlans.instanceId,
      set: { updatedAt },
    })
    .run();
  const orphans = orphaned ?? orphansOf(tx, instanceId);
  tx.delete(sessionPlanStepComments)
    .where(eq(sessionPlanStepComments.instanceId, instanceId))
    .run();
  tx.delete(sessionPlanSteps)
    .where(eq(sessionPlanSteps.instanceId, instanceId))
    .run();
  if (steps.length > 0) {
    tx.insert(sessionPlanSteps)
      .values(
        steps.map((step, position) => ({
          instanceId,
          position,
          id: step.id,
          depth: step.depth,
          status: step.status,
          done: step.done ?? step.status === "completed",
          priority: step.priority ?? null,
          waitsOn: step.waitsOn ?? null,
          waitsUntil: step.waitsUntil ?? null,
          words: step.words ?? null,
          outcome: step.outcome ?? null,
        }))
      )
      .run();
  }
  const comments = [
    ...steps.flatMap((step) =>
      (step.comments ?? []).map((comment) => ({
        stepId: step.id,
        orphanStep: null,
        ...comment,
      }))
    ),
    ...orphans.flatMap((group) =>
      group.comments.map((comment) => ({
        stepId: null,
        orphanStep: group.step,
        ...comment,
      }))
    ),
  ];
  if (comments.length > 0) {
    tx.insert(sessionPlanStepComments)
      .values(
        comments.map((comment, ord) => ({
          instanceId,
          ord,
          stepId: comment.stepId,
          orphanStep: comment.orphanStep,
          at: comment.at,
          text: comment.text,
        }))
      )
      .run();
  }
  syncPlanLinks(tx, instanceId);
};

/** A step's handle with its task by its number in `taskIds`; undefined when that task is not among them. A note step names no task. */
const stepNow = (
  handle: string,
  taskIds: ReadonlyMap<string, string>
): string | undefined => {
  if (isNoteStep(handle)) {
    return handle;
  }
  const { task, todo } = stepRecord(handle);
  const now = taskIds.get(task);
  return now && stepHandle(todo ? { task: now, todo } : { task: now });
};

/**
 * The plans of `sessions`, whose project folded into another (db/projects.ts
 * `foldProject`): each step, wait and change names its task by its number
 * there (`taskIds`). A step whose task did not come goes, the person's
 * comments on it kept among the plan's orphaned ones and its delegates on
 * no step; a wait on one ends at its deadline alone.
 */
export const foldPlans = (
  tx: Tx,
  sessions: readonly string[],
  taskIds: ReadonlyMap<string, string>
): void => {
  const waitNow = ({ waitsOn, ...step }: StepRow): StepRow => {
    const now =
      waitsOn && taskTarget(waitsOn) === waitsOn
        ? (taskIds.get(waitsOn) ?? step.waitsUntil)
        : waitsOn;
    return now ? { ...step, waitsOn: now } : step;
  };
  for (const instanceId of sessions) {
    for (const change of tx
      .select({ id: planChanges.id, step: planChanges.step })
      .from(planChanges)
      .where(eq(planChanges.instanceId, instanceId))
      .all()) {
      const step = stepNow(change.step, taskIds);
      if (step && step !== change.step) {
        tx.update(planChanges)
          .set({ step })
          .where(eq(planChanges.id, change.id))
          .run();
      }
    }
    // The delegates that stand on its steps, started and queued.
    for (const items of [workItems, queuedWorkItems]) {
      for (const item of tx
        .select({ id: items.id, step: items.step })
        .from(items)
        .where(eq(items.parentInstanceId, instanceId))
        .all()) {
        const step = item.step && (stepNow(item.step, taskIds) ?? null);
        if (step !== item.step) {
          tx.update(items).set({ step }).where(eq(items.id, item.id)).run();
        }
      }
    }
    const steps = stepRowsOf(tx, instanceId);
    const orphans = orphansOf(tx, instanceId);
    if (steps.length + orphans.length === 0) {
      continue;
    }
    writeSteps(
      tx,
      instanceId,
      steps.flatMap((step) => {
        const id = stepNow(step.id, taskIds);
        return id ? [waitNow({ ...step, id })] : [];
      }),
      [
        ...orphans.map(({ comments, step }) => ({
          comments,
          step: stepNow(step, taskIds) ?? step,
        })),
        ...steps.flatMap(({ comments, id }) =>
          comments && !stepNow(id, taskIds) ? [{ comments, step: id }] : []
        ),
      ]
    );
  }
};

const sessionPlan = (tx: Reader, instanceId: string) => {
  const row = tx
    .select()
    .from(sessionPlans)
    .where(eq(sessionPlans.instanceId, instanceId))
    .get();
  if (!row) {
    return;
  }
  const plan: StoredPlan = {
    ...row,
    steps: stepsOf(tx, instanceId),
    orphanedComments: orphansOf(tx, instanceId),
  };
  return plan;
};

/**
 * A session's steps start another's plan (`to`, the session that goes on
 * from `from`), with the person's comments on them, replacing `to`'s steps,
 * in the caller's transaction. The waits go with them: the session that
 * goes on holds them, and the one it went on from holds none, so one wait
 * wakes one session. Nothing when `from` has no plan to go on with, or `to`
 * has one: a hub that restarted between this and its opening carries on
 * again, and the copy `to` holds has the waits.
 */
export const copySteps = (tx: Tx, from: string, to: string): void => {
  const plan = sessionPlan(tx, from);
  if (
    !plan ||
    plan.steps.length + plan.orphanedComments.length === 0 ||
    sessionPlan(tx, to)
  ) {
    return;
  }
  const steps = stepRowsOf(tx, from);
  writeSteps(tx, to, steps, plan.orphanedComments);
  writeSteps(
    tx,
    from,
    steps.map(({ waitsOn: _on, waitsUntil: _until, ...step }) => step)
  );
};

export const sessionPlansDb = (core: DbCore): SessionPlansDb => {
  const { db } = core;

  return {
    // One synchronous read, so no write lands between its queries.
    sessionPlan: (instanceId) => sessionPlan(db, instanceId),
    planSteps: (instanceId) =>
      stepRowsOf(db, instanceId).map(({ done, ...step }) => {
        const word = step.status === "completed" ? "pending" : step.status;
        return { ...step, status: done ? "completed" : word };
      }),
    planSessionsNaming: (task) =>
      db
        .selectDistinct({ id: sessionPlanSteps.instanceId })
        .from(sessionPlanSteps)
        .innerJoin(instances, eq(instances.id, sessionPlanSteps.instanceId))
        .where(
          and(
            task === undefined
              ? undefined
              : or(
                  eq(sessionPlanSteps.id, task),
                  like(
                    sessionPlanSteps.id,
                    `${stepHandle({ task, todo: "%" })}`
                  )
                ),
            notInArray(instances.status, [...OVER_STATUSES])
          )
        )
        .all()
        .map((row) => row.id),
    markPlanSteps: (instanceId, done) =>
      db.transaction((tx) => {
        const moved = stepRowsOf(tx, instanceId).flatMap(
          ({ done: was, id }) => {
            const now = done.get(id);
            return now === undefined || now === was ? [] : [{ id, now }];
          }
        );
        for (const { id, now } of moved) {
          tx.update(sessionPlanSteps)
            .set({ done: now })
            .where(
              and(
                eq(sessionPlanSteps.instanceId, instanceId),
                eq(sessionPlanSteps.id, id)
              )
            )
            .run();
        }
        return moved.length > 0;
      }),
    endPlanWaits: (instanceId, ended, wake) =>
      db.transaction((tx) => {
        const taken: string[] = [];
        for (const one of ended) {
          const changed = tx
            .update(sessionPlanSteps)
            .set({ waitsOn: null, waitsUntil: null })
            .where(
              and(
                eq(sessionPlanSteps.instanceId, instanceId),
                eq(sessionPlanSteps.id, one.step),
                eq(sessionPlanSteps.waitsOn, one.waitsOn)
              )
            )
            .returning({ step: sessionPlanSteps.id })
            .all();
          taken.push(...changed.map((row) => row.step));
        }
        if (taken.length === 0) {
          return taken;
        }
        tx.update(sessionPlans)
          .set({ updatedAt: new Date() })
          .where(eq(sessionPlans.instanceId, instanceId))
          .run();
        syncPlanLinks(tx, instanceId);
        const told = wake(taken);
        if (told) {
          tx.insert(planWakes)
            .values({ ...told, instanceId })
            .run();
        }
        return taken;
      }),
    openPlanWaits: (instanceId) => openWaitsOf(db, instanceId),
    planWaitsOpen: (instanceId) =>
      db
        .select({ steps: count() })
        .from(sessionPlanSteps)
        .where(
          and(
            eq(sessionPlanSteps.instanceId, instanceId),
            isNotNull(sessionPlanSteps.waitsOn),
            stepOpen
          )
        )
        .get()?.steps ?? 0,
    owedPlanWakes: () =>
      db.select().from(planWakes).orderBy(asc(planWakes.endedAt)).all(),
    planWakeSent: (id) => {
      db.delete(planWakes).where(eq(planWakes.id, id)).run();
    },
    planStepsWaiting: (target) =>
      db
        .select({ steps: count() })
        .from(sessionPlanSteps)
        .innerJoin(instances, eq(instances.id, sessionPlanSteps.instanceId))
        .where(
          and(
            eq(sessionPlanSteps.waitsOn, target),
            stepOpen,
            notInArray(instances.status, [...OVER_STATUSES])
          )
        )
        .get()?.steps ?? 0,
    putPlanChange: (row) => {
      db.insert(planChanges).values(row).run();
    },
    planChangesOf: (instanceId, limit) =>
      db
        .select()
        .from(planChanges)
        .where(eq(planChanges.instanceId, instanceId))
        .orderBy(desc(planChanges.at), desc(planChanges.id))
        .limit(limit)
        .all()
        .reverse(),
    untoldPlanChanges: (receiver) =>
      db
        .select()
        .from(planChanges)
        .where(
          and(
            eq(planChanges.receiver, receiver),
            isNull(planChanges.toldAt),
            isNull(planChanges.undelivered)
          )
        )
        .orderBy(asc(planChanges.at), asc(planChanges.id))
        .all(),
    untoldPlanReceivers: () =>
      db
        .selectDistinct({ receiver: planChanges.receiver })
        .from(planChanges)
        .where(and(isNull(planChanges.toldAt), isNull(planChanges.undelivered)))
        .all()
        .map((row) => row.receiver),
    closePlanChanges: (ids, outcome) => {
      if (ids.length === 0) {
        return;
      }
      db.update(planChanges)
        .set(
          "at" in outcome
            ? {
                toldAt: outcome.at,
                sentUuid: outcome.sent ?? null,
                undelivered: null,
              }
            : {
                undelivered: outcome.undelivered,
                toldAt: null,
                sentUuid: null,
              }
        )
        .where(inArray(planChanges.id, [...ids]))
        .run();
    },
    sentPlanChanges: (receiver) =>
      db
        .select()
        .from(planChanges)
        .where(
          and(
            eq(planChanges.receiver, receiver),
            isNotNull(planChanges.sentUuid)
          )
        )
        .orderBy(asc(planChanges.at), asc(planChanges.id))
        .all(),
    unsettledPlanChanges: (instanceId) =>
      db
        .select()
        .from(planChanges)
        .where(
          and(
            eq(planChanges.instanceId, instanceId),
            eq(planChanges.settled, false)
          )
        )
        .orderBy(asc(planChanges.at), asc(planChanges.id))
        .all(),
    settlePlanChanges: (instanceId) => {
      db.update(planChanges)
        .set({ settled: true })
        .where(
          and(
            eq(planChanges.instanceId, instanceId),
            eq(planChanges.settled, false)
          )
        )
        .run();
    },
    putSessionSteps: (instanceId, steps, orphanedComments) => {
      db.transaction((tx) => {
        writeSteps(tx, instanceId, steps, orphanedComments);
      });
    },
  };
};
