/**
 * THE WAITS A SESSION SETS ON ITS PLAN, AND THE WAKE AT THEIR END
 * (tsk-705). The one way a session wakes itself later, on every harness: a
 * step of its plan waits on something (`todo_write`'s `waitsOn`, core
 * wait-targets.ts), on a time (`within` alone), or on something with a
 * deadline beside it (`within` with `waitsOn`, the step's `waitsUntil`).
 * Every harness's own schedule tools are denied (core delegate-types.ts
 * `SCHEDULES_DENIED`), so nothing else does it.
 *
 * - **Read from the database, for every session.** The open waits are the
 *   steps not done, of sessions not over (db `openPlanWaits`), whoever has
 *   its plan open. A session's waits are read again when its steps are
 *   written ({@link StepWaits.written}), when what they wait on moves (a
 *   project's tasks or links, {@link StepWaits.taskChanged}; a page's picks
 *   or pins, {@link StepWaits.pageMoved}; a work item's end,
 *   {@link StepWaits.itemEnded}), at its turns' ends, and at the earliest
 *   date among them, one exact timer per session on the hub's lifetime,
 *   armed again as the hub starts ({@link StepWaits.start}).
 * - **A wait ends** when the one resolver (task-waits.ts) reads it settled
 *   or flagged (a run gone red, a pull request closed unmerged, a session
 *   failed, a card's page deleted), or when its deadline has passed: the
 *   first of them. A card on a page the waiting session holds itself ends
 *   with the page's Send, the person's "done", never at a pick alone.
 * - **Recorded, then sent, once.** In one transaction the ended waits come
 *   off their steps and the wake that tells of them is kept (db
 *   `endPlanWaits`, a `plan_wakes` row); only then is it sent, named by that
 *   row, and the row goes once the send path holds its record. A send the
 *   hub already holds a record of is never handed over again (sends.ts
 *   `deliverToSession`), so a row a crash left is sent at the next start
 *   and goes at most once. A wait taken off by a write since is never told.
 * - **One turn, not two.** An end whose news already reaches the session
 *   rides that message, and no wake is kept for it: a card whose page's
 *   Send goes to it ({@link StepWaits.pageSent}), a session whose report
 *   goes to it as that work item's parent. A pull request it opened is
 *   woken for all the same: the trigger router holds its events while the
 *   project's Caw is off (triggers.ts). A wake that meets a turn already
 *   running is folded into it.
 * - **The wake** is the hub's word under {@link STEP_WAIT_ORIGIN}, an
 *   own-work word (hub-words.ts): it runs while the session waits on its own
 *   work (an open step wait sets `wakesItself` as its turn ends), cold or
 *   not, and waits as a note once the person has stopped it. A session over
 *   its token cap goes on from a summary first, the wake riding its
 *   continuation's opening, as a trigger does (triggers.ts `liveOwner`). A
 *   wake reaching a session mid-turn is folded into that turn on every
 *   harness (pi and Codex steer it in, OpenCode's inbox delivers it).
 * - **Ended with the work.** A work item's session's waits end with the
 *   item and wake nothing ({@link StepWaits.endWith}): `finish_item` names
 *   each, and an item that ends otherwise takes them with it. A session
 *   that is over is woken by nothing.
 */

import type { PlanStep } from "@cawco/core/plan";
import { type InstanceRow, OVER_STATUSES } from "@cawco/core/protocol";
import { shortId } from "@cawco/core/short-id";
import type { WaitState } from "@cawco/core/task-views";
import { timeTarget, waitTarget } from "@cawco/core/wait-targets";
import { noticeWords } from "@cawco/core/words/notices";
import { type StepWaitEnd, stepWaitWords } from "@cawco/core/words/step-waits";
import { Effect, type Fiber } from "effect";
import { ElysiaStatus } from "elysia";
import type { DbShape } from "./db";
import type { WorkItemRow } from "./db/project-work";
import type { OpenPlanWait, PlanWakeRow } from "./db/session-plans";
import { STEP_WAIT_ORIGIN } from "./hub-words";
import type { HubLifetimeShape } from "./lifetime";
import type { Plans } from "./plans";
import { waitWords } from "./plans";
import { recordsProjectOf } from "./records-project";
import { sessionWord } from "./session-word";
import type { TaskEvent, Tasks } from "./tasks";

export interface StepWaitsDeps {
  /** A session over its token cap goes on from a summary, `text` riding its opening: why it could not, or nothing (server.ts `continueOwner`). */
  readonly continueWith: (
    row: InstanceRow,
    said: { name: string; note: string; text: string }
  ) => Promise<string | undefined>;
  readonly db: Pick<
    DbShape,
    | "artifacts"
    | "endPlanWaits"
    | "getInstancesByIds"
    | "openPlanWaits"
    | "owedPlanWakes"
    | "planWakeSent"
    | "workItem"
  >;
  /** The one send path (sends.ts `deliverSend`), which follows a continued session to the one its work goes on in. */
  readonly deliver: (envelope: ReturnType<typeof sessionWord>) => unknown;
  readonly lifetime: Pick<HubLifetimeShape, "fork">;
  /** Why a session is over its token cap, or nothing (server.ts `sessionOverCap`). */
  readonly overCap: (row: InstanceRow) => Promise<string | undefined>;
  /** A session's plan was changed here: its followers are told (plans.ts `changed`). */
  readonly planChanged: (instanceId: string) => void;
  /** A session's steps now, each in its record's words (plans.ts `stepsNow`). */
  readonly stepsNow: Plans["stepsNow"];
  /** THE resolver: each wait's state in a project (tasks.ts `waitStates`). */
  readonly waitStates: Tasks["waitStates"];
}

/** One wait that ended, by its step, and whether its news already reaches the session. */
interface Ended {
  end: StepWaitEnd;
  /** Its news rides a message on its way to the session: no wake is kept for it. */
  rides: boolean;
  wait: OpenPlanWait;
}

/** A wait's deadline, ms since the epoch; none when it has none, or it does not read. */
const deadlineOf = (wait: Pick<OpenPlanWait, "waitsUntil">) =>
  wait.waitsUntil ? timeTarget(wait.waitsUntil)?.at : undefined;

/** The earliest date a session's waits name in the future: a time waited on, or a deadline. */
const nextDate = (
  waits: readonly OpenPlanWait[],
  now: number
): number | undefined => {
  const dates = waits.flatMap((wait) => {
    const target = waitTarget(wait.waitsOn);
    return [
      ...(target?.kind === "time" ? [target.at] : []),
      ...(deadlineOf(wait) === undefined ? [] : [deadlineOf(wait) ?? 0]),
    ].filter((at) => at > now);
  });
  return dates.length > 0 ? Math.min(...dates) : undefined;
};

export const createStepWaits = (deps: StepWaitsDeps) => {
  const { db } = deps;
  /** Each session's timer, at the earliest date its waits name. */
  const timers = new Map<
    string,
    { at: number; fiber: Fiber.Fiber<void, never> }
  >();

  const disarm = (instanceId: string): void => {
    timers.get(instanceId)?.fiber.interruptUnsafe();
    timers.delete(instanceId);
  };

  /** The timer of a session whose waits name `at` next; none once they name no date. */
  const arm = (instanceId: string, at: number | undefined): void => {
    if (timers.get(instanceId)?.at === at) {
      return;
    }
    disarm(instanceId);
    if (at === undefined) {
      return;
    }
    const fiber = deps.lifetime.fork(
      "step wait timer",
      Effect.sleep(Math.max(0, at - Date.now())).pipe(
        Effect.andThen(
          Effect.sync(() => {
            if (timers.get(instanceId)?.at === at) {
              timers.delete(instanceId);
            }
            look(instanceId);
          })
        )
      )
    );
    timers.set(instanceId, { at, fiber });
  };

  /**
   * Whether `end` of a wait reaches `row` in a message already on its way,
   * so no wake is kept for it: its own page's Send (`sent`, the page it
   * carries), the report of a work item it is the parent of. The events of
   * a pull request it opened are no such message: the trigger router holds
   * them while its project's Caw is off, so that end is woken for.
   */
  const rides = (
    row: InstanceRow,
    wait: OpenPlanWait,
    end: StepWaitEnd,
    sent: string | undefined
  ): boolean => {
    if (end.kind === "deadline") {
      return false;
    }
    const target = waitTarget(wait.waitsOn);
    switch (target?.kind) {
      case "card":
      case "pin":
        return target.artifactId === sent;
      case "session": {
        const [waited] = db.getInstancesByIds([target.instanceId]);
        const item = waited?.workItemId
          ? db.workItem(waited.workItemId)
          : undefined;
        return item?.parentInstanceId === row.id;
      }
      case "pr":
      case "task":
      case "run":
      case "time":
      case undefined:
        return false;
    }
  };

  /**
   * How a wait stands now: ended (flagged, settled, or past its deadline),
   * or undefined while open. A card on a page the session holds itself is
   * settled only by the page's Send (`sent`), the person's "done".
   */
  const endOf = (
    row: InstanceRow,
    wait: OpenPlanWait,
    state: WaitState | undefined,
    now: number,
    sent: string | undefined
  ): StepWaitEnd | undefined => {
    if (state?.flag) {
      return { kind: "flagged", label: state.label, flag: state.flag };
    }
    const target = waitTarget(wait.waitsOn);
    const ownCard =
      target?.kind === "card" &&
      target.artifactId !== sent &&
      db.artifacts.get(target.artifactId)?.instanceId === row.id;
    if (state?.settled && !ownCard) {
      return { kind: "settled", label: state.label, state: state.state };
    }
    const deadline = deadlineOf(wait);
    if (deadline !== undefined && deadline <= now) {
      return {
        kind: "deadline",
        at: new Date(deadline).toISOString(),
        label: state?.label ?? wait.waitsOn,
        state: state?.state ?? "unknown",
      };
    }
  };

  /** The wake that tells of the ends that do not ride, as a `plan_wakes` row; null when every one rides. */
  const wakeOf = (
    ended: readonly Ended[],
    steps: readonly PlanStep[],
    taken: readonly string[]
  ): Omit<PlanWakeRow, "instanceId"> | null => {
    const told = ended.filter(
      (one) => !one.rides && taken.includes(one.wait.step)
    );
    if (told.length === 0) {
      return null;
    }
    const words = [
      stepWaitWords.wakeHead(told.length),
      ...told.map(({ wait, end }) =>
        stepWaitWords.ended(
          steps.find((step) => step.id === wait.step)?.content ?? wait.step,
          waitWords(db, wait.waitsOn),
          end
        )
      ),
      stepWaitWords.wakeTail,
    ].join("\n");
    return {
      id: crypto.randomUUID(),
      words,
      ends: told.length,
      endedAt: new Date(),
    };
  };

  /** Hands one owed wake to the send path, once; a session over goes unwoken, one over its cap goes on from a summary first. */
  const sendWake = Effect.fnUntraced(function* (wake: PlanWakeRow) {
    const [row] = db.getInstancesByIds([wake.instanceId]);
    if (!row || OVER_STATUSES.has(row.status)) {
      db.planWakeSent(wake.id);
      return;
    }
    const over = yield* Effect.promise(() => deps.overCap(row));
    if (over) {
      const refused = yield* Effect.promise(() =>
        deps.continueWith(row, {
          name: `plan waits ${shortId(wake.id)}`,
          note: noticeWords.planWaitsEnded(wake.ends),
          text: wake.words,
        })
      );
      if (refused === undefined) {
        db.planWakeSent(wake.id);
        return;
      }
      console.info(
        `[step-waits] ${shortId(row.id)} is over its cap and could not go on from a summary (${refused}): its wake goes to it as it is`
      );
    }
    const envelope = sessionWord(row, wake.words, {
      kind: "system",
      name: STEP_WAIT_ORIGIN,
      line: noticeWords.planWaitsEnded(wake.ends),
    });
    envelope.payload.message.uuid = wake.id;
    deps.deliver(envelope);
    db.planWakeSent(wake.id);
  });

  /** Every owed wake, oldest first, one after another. */
  const sendOwed = (): void => {
    const owed = db.owedPlanWakes();
    if (owed.length === 0) {
      return;
    }
    deps.lifetime.fork(
      "step waits sent",
      Effect.forEach(owed, sendWake, { discard: true })
    );
  };

  /**
   * Reads `instanceId`'s open waits: each that ended comes off its step,
   * its wake kept and sent; its timer is armed at the earliest date left.
   * `sent`: the page whose Send is on its way to it now.
   */
  const lookNow = Effect.fnUntraced(function* (
    instanceId: string,
    sent?: string
  ) {
    const waits = db.openPlanWaits(instanceId);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row || waits.length === 0) {
      disarm(instanceId);
      return;
    }
    const states = yield* Effect.promise(() =>
      deps.waitStates(
        recordsProjectOf(db, row),
        waits.map((wait) => wait.waitsOn)
      )
    );
    if (states instanceof ElysiaStatus) {
      console.warn(
        `[step-waits] ${shortId(instanceId)}: its waits did not read: ${states.response.detail}`
      );
      return;
    }
    const now = Date.now();
    const ended: Ended[] = waits.flatMap((wait, at) => {
      const end = endOf(row, wait, states[at], now, sent);
      return end ? [{ wait, end, rides: rides(row, wait, end, sent) }] : [];
    });
    if (ended.length > 0) {
      const steps: Awaited<ReturnType<Plans["stepsNow"]>> =
        yield* Effect.promise(async () => await deps.stepsNow(instanceId));
      const named = steps instanceof ElysiaStatus ? [] : steps;
      const taken = db.endPlanWaits(
        instanceId,
        ended.map(({ wait }) => wait),
        (stepsTaken) => wakeOf(ended, named, stepsTaken)
      );
      if (taken.length > 0) {
        console.info(
          `[step-waits] ${shortId(instanceId)}: ${taken.length} wait(s) on its plan ended`
        );
        deps.planChanged(instanceId);
        sendOwed();
      }
    }
    arm(instanceId, nextDate(db.openPlanWaits(instanceId), Date.now()));
  });

  const look = (instanceId: string, sent?: string): void => {
    deps.lifetime.fork("step waits read", lookNow(instanceId, sent));
  };

  /** Each session with an open wait that `which` picks, looked at again. */
  const lookWhere = (which: (wait: OpenPlanWait) => boolean): void => {
    for (const instanceId of new Set(
      db
        .openPlanWaits()
        .filter(which)
        .map((wait) => wait.instanceId)
    )) {
      look(instanceId);
    }
  };

  /**
   * `instanceId`'s open waits end with its work, unwoken: each comes off its
   * step, no wake is kept, and each is named, for `finish_item`'s answer and
   * its report.
   */
  const endWith = (instanceId: string): string[] => {
    const waits = db.openPlanWaits(instanceId);
    disarm(instanceId);
    if (waits.length === 0) {
      return [];
    }
    const taken = db.endPlanWaits(instanceId, waits, () => null);
    if (taken.length > 0) {
      deps.planChanged(instanceId);
    }
    return waits
      .filter((wait) => taken.includes(wait.step))
      .map((wait) =>
        stepWaitWords.named(wait.step, waitWords(db, wait.waitsOn))
      );
  };

  return {
    /**
     * The hub started: every wake a crash or a stop left owed is sent, and
     * every session's open waits are read, ending those that ended while it
     * was down and arming each session's timer.
     */
    start(): void {
      sendOwed();
      lookWhere(() => true);
    },

    /** `instanceId`'s steps were written (its `todo_write`, the person's edit, a continuation's copy): read again. */
    written(instanceId: string): void {
      look(instanceId);
    },

    /** A turn of `instanceId` ended: its waits are read again, so one that came back with the session is armed. */
    turnEnded(instanceId: string): void {
      look(instanceId);
    },

    /** A project's tasks, or what they wait on (a link's state), moved: each session whose records are its project looks again. */
    taskChanged(event: Pick<TaskEvent, "projectId">): void {
      const projects = new Map<string, string>();
      lookWhere((wait) => {
        let project = projects.get(wait.instanceId);
        if (project === undefined) {
          const [row] = db.getInstancesByIds([wait.instanceId]);
          project = row ? recordsProjectOf(db, row) : "";
          projects.set(wait.instanceId, project);
        }
        return project === event.projectId;
      });
    },

    /** Page `artifactId`'s picks or pins moved: each session waiting on a card or pin of it looks again. */
    pageMoved(artifactId: string): void {
      lookWhere((wait) => {
        const target = waitTarget(wait.waitsOn);
        return (
          (target?.kind === "card" || target?.kind === "pin") &&
          target.artifactId === artifactId
        );
      });
    },

    /** Page `artifactId`'s Send goes to `instanceId`: its waits on the page end with it, riding it. */
    pageSent(instanceId: string, artifactId: string): void {
      look(instanceId, artifactId);
    },

    /** A work item ended: each session waiting on its session looks again; its own session's waits end with it, unwoken. */
    itemEnded(item: Pick<WorkItemRow, "instanceId">): void {
      endWith(item.instanceId);
      lookWhere((wait) => {
        const target = waitTarget(wait.waitsOn);
        return (
          target?.kind === "session" && target.instanceId === item.instanceId
        );
      });
    },

    endWith,
  };
};

export type StepWaits = ReturnType<typeof createStepWaits>;
