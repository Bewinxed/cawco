import type { CutCommand } from "@cawco/core/commands/controls";
import { controllerOf } from "@cawco/core/controller";
import { lookUntil } from "@cawco/core/effect/poll";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type { ArrivingAsk, AsleepFrame } from "@cawco/core/frames";
import {
  CALL_REFUSED,
  CLI_OUTDATED,
  END_UNHEARD,
  FRESH_START,
  LIMIT_REACHED,
  ROOM_HELD,
} from "@cawco/core/harness";
import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
import type {
  InstanceRow,
  SessionCustody,
  TurnLeftOpen,
} from "@cawco/core/protocol";
import type { LastErrorKind } from "@cawco/core/relaunch";
import type { EndedTask } from "@cawco/core/session/controls";
import { TURN_LOST } from "@cawco/core/words/session-ends";
import { workWords } from "@cawco/core/words/work";
import { Effect } from "effect";
import { ElysiaStatus } from "elysia";
import { z } from "zod";
import type { ClosureContext } from "./closure-context";
import type { HubLineMessage } from "./compaction";
import type { PublicInstanceRow } from "./db/instances";
import type { MachineLineKind } from "./db/schema";
import { TURN_UNRECORDED } from "./db/sends";
import type { MachineLine } from "./db/session-lines";
import { outlivedAgent } from "./held-processes";
import { RESTORE_ORIGIN, TASKS_CUT_ORIGIN } from "./hub-words";
import { opensTurn } from "./keep-alive";
import { uuidOf } from "./named-uuid";
import { holdsTurn } from "./pending";
import type { createSends } from "./sends";
import { turnAskersOf } from "./turn-askers";
import { unreachable } from "./unreachable";
import { isLive } from "./work-item-state";

/** The statuses of a row that claims a process, until its machine says otherwise. */
const CLAIMS_PROCESS: ReadonlySet<InstanceRow["status"]> = new Set([
  "running",
  "starting",
  "unknown",
]);

/** A clock time as a hand-back says it: `12:09 UTC`. */
const utcClock = (at: Date): string => `${at.toISOString().slice(11, 16)} UTC`;

/** What a hand-back asks of the session it goes to. */
const CARRY_ON_CUT = "Carry on from where it stopped.";

/** What a session restored after a restart is told of the turn that restart cut. */
const restartedWords = (restartedAt: Date): string =>
  `CawCo restarted this session's process at ${utcClock(restartedAt)} while your turn was running. ${CARRY_ON_CUT}`;

/**
 * Each shell command a death or a server's stop cut, said interrupted: with
 * what it had printed when its harness kept that, else that none was kept
 * (core `CutCommand`, workWords.commandInterrupted).
 */
export const cutCommandsWords = (
  cut: readonly CutCommand[] | undefined
): string =>
  (cut ?? [])
    .map((one) =>
      workWords.commandInterrupted(
        one.command,
        one.unkept ? undefined : one.output
      )
    )
    .join("\n\n");

/** How a session's process died, as its machine says it (core `AsleepFrame.died`). */
type Died = NonNullable<AsleepFrame["died"]>;

/** That death, told to its session. */
const diedWords = ({ signal }: Died, at: Date): string =>
  `Your process ${signal ? `was killed (${signal})` : "ended"} at ${utcClock(at)}`;

const killedWords = (died: Died, killedAt: Date): string => {
  const cutWords = cutCommandsWords(died.cut);
  return `${diedWords(died, killedAt)} while your turn was running, and CawCo started it again${died.signal ? "" : `: ${died.error}`}. ${CARRY_ON_CUT}${cutWords ? `\n\n${cutWords}` : ""}`;
};

/** Why a session whose process died is not started again: `after` seconds since the last such death on `machine`, or never one CawCo starts again. */
const notRestartedWords = (
  { signal, error }: Died,
  again: { after: number; machine: string } | undefined
): string => {
  if (!again) {
    return signal
      ? `Its process was ended by ${signal} from outside CawCo.`
      : `Its process ended: ${error}.`;
  }
  return signal
    ? `Its process was ended by ${signal} from outside CawCo again, ${again.after} s after the last time, so it isn't started again: something on ${again.machine} keeps ending it.`
    : `Its process ended again, ${again.after} s after the last time, so it isn't started again: ${error}.`;
};

/**
 * The hub's line where a session started again fresh (core `FRESH_START`,
 * `relaunchOf`), as its live stream and a later read both carry it. One per
 * session: a start refused again and started once more says it once, where
 * it last happened (the row keeps that moment).
 */
export const freshStartLine = (
  row: { id: string; sessionId: string | null },
  at: number
): HubLineMessage => ({
  type: "system",
  subtype: FRESH_START,
  uuid: `fresh-start-${row.id}`,
  session_id: row.sessionId ?? "",
  timestamp: new Date(at).toISOString(),
});

/** The subtype each line its machine says about a session is drawn as. */
export const MACHINE_LINE_SUBTYPE: Record<MachineLineKind, string> = {
  limit: LIMIT_REACHED,
  outdated: CLI_OUTDATED,
  refused: CALL_REFUSED,
  room: ROOM_HELD,
  unheard: END_UNHEARD,
};

/**
 * A line its machine said about a session, as the row keeps it: a limit its
 * keeper held it to (core `LIMIT_REACHED`), its process on a Claude Code
 * other than the machine's (core `CLI_OUTDATED`), or a call its harness
 * refused with nobody asked (core `CALL_REFUSED`). The same on the live
 * stream and a later transcript read, titled by its first sentence.
 */
export const machineLine = (
  row: { sessionId: string | null },
  note: MachineLine
): HubLineMessage => ({
  type: "system",
  subtype: MACHINE_LINE_SUBTYPE[note.kind],
  uuid: note.id,
  session_id: row.sessionId ?? "",
  content: note.content,
  timestamp: new Date(note.at).toISOString(),
});

export type CutTurnsContext = Pick<
  ClosureContext,
  | "SETTLED"
  | "atLimit"
  | "cutTasksWords"
  | "db"
  | "escalateRoutedAsks"
  | "lifetime"
  | "failWithSession"
  | "losePending"
  | "machineCalls"
  | "machineName"
  | "noteAtLimit"
  | "owedMoves"
  | "pending"
  | "planChanges"
  | "processGeneration"
  | "push"
  | "registry"
  | "reportToParent"
  | "sessionAsleep"
  | "sessionName"
  | "transcripts"
  | "turnOver"
  | "turnWaiters"
> &
  Pick<ReturnType<typeof createSends>, "deliverSend" | "deliverToSession">;

/** A session's list of its background tasks (Claude Code's `background_tasks_changed`, and every other keeper harness's in its shape), each as it named it. */
const TASKS_LINE = z.object({
  subtype: z.string().optional(),
  tasks: z
    .array(
      z.object({
        ambient: z.boolean().optional(),
        description: z.string().optional(),
        task_id: z.string().optional(),
        task_type: z.string().optional(),
      })
    )
    .optional(),
  type: z.string().optional(),
});

/** A machine's own line about a session (core `MachineLineKind`): its id and its words. */
const MACHINE_LINE = z.object({ uuid: z.string(), content: z.string() });

export const createCutTurns = (ctx: CutTurnsContext) => {
  /**
   * A session's harness listed its background tasks (Claude Code's
   * `background_tasks_changed`, and any other session's commands left running
   * in the same shape, the whole list each time): kept on the
   * hub's records, ambient ones left out, so what a restart or a kill of
   * its process cuts is known after it ({@link tellCutTasks}); a held
   * session whose move waits for that work is decided again (at-limit.ts
   * `workChanged`).
   */
  const keepTasks = (instanceId: string, message: unknown): void => {
    const read = TASKS_LINE.safeParse(message);
    if (!read.success) {
      return;
    }
    const frame = read.data;
    if (
      frame.type !== "system" ||
      frame.subtype !== "background_tasks_changed" ||
      !frame.tasks
    ) {
      return;
    }
    ctx.db.sessionTasks.replace(
      instanceId,
      frame.tasks.flatMap((task) =>
        task.ambient || !task.task_id
          ? []
          : [
              {
                taskId: task.task_id,
                type: task.task_type ?? "task",
                description: task.description ?? "",
              },
            ]
      ),
      new Date()
    );
    // A held session's move may wait for exactly this work.
    ctx.atLimit.workChanged(instanceId);
  };

  /** How long the hub waits for a session's next process to come up to read what a cut task printed. */
  const CUT_OUTPUT_WAIT_MS = 60_000;

  /**
   * The last of what background task `taskId` printed, read through the
   * session's process now (the CLI's `get_task_output`, which reads a task
   * of the session's whether running or ended), as a move's ended task
   * carries it: the output, that its read went unanswered, or neither.
   */
  const cutTaskOutput = async (
    row: InstanceRow,
    taskId: string
  ): Promise<Pick<EndedTask, "output" | "outputUnread">> => {
    // Read as the hub tells a cut task's end: the hub holds the read.
    const answer = await ctx.machineCalls.readSessionProcess(
      row,
      "getTaskOutput",
      [taskId],
      { caller: "a cut task's output", signal: ctx.lifetime.signal }
    );
    switch (answer.kind) {
      case "unanswered":
        return { outputUnread: { after: answer.after } };
      case "answered": {
        const read = answer.value.ok ? answer.value.result : undefined;
        return typeof read?.output === "string" && read.output
          ? { output: read.output }
          : {};
      }
      default:
        throw unreachable(answer);
    }
  };

  /**
   * Once `instanceId`'s process is up (running), or it stopped, or `ms`
   * passed: true when it is up. Looked at now and every second after.
   */
  const untilUp = (instanceId: string, ms: number): Effect.Effect<boolean> =>
    lookUntil(
      { every: 1000, deadlineMs: ms },
      Effect.sync(() => {
        const [row] = ctx.db.getInstancesByIds([instanceId]);
        if (row?.status === "running" && ctx.registry.agent(row.machineId)) {
          return true;
        }
        if (
          !row ||
          row.status === "stopped" ||
          row.status === "discarded" ||
          row.status === "error"
        ) {
          return false;
        }
      })
    ).pipe(Effect.map((looked) => looked.kind === "found" && looked.value));

  /**
   * THE RULE THAT A CUT IS NEVER SILENT: the background tasks `row`'s
   * process was running before `before` (kept by {@link keepTasks}) went
   * with that process, cut by `how`: CawCo restarting it, or a signal
   * killing it. No harness brings one back on resume, so once its next
   * process is up the session is told each one, interrupted, its outcome
   * unknown, with the last of what it printed as that process reads it
   * ({@link cutTaskOutput}), in a message its transcript shows: the line
   * the person and the session both read. A quiet note, unless its cache is
   * warm or it was waiting on that work or holds a live work item
   * (hub-words.ts, `tasks-cut`): a cut turn handed back reads it in its
   * turn. Once: the same cut says it under one uuid. A move tells what it
   * ended its own way ({@link tellEndedByMove}).
   */
  const tellCutTasks = (
    row: { harness: HarnessKind; id: string; machineId: string },
    before: Date,
    how: string
  ): void => {
    const cut = ctx.db.sessionTasks.takeBefore(row.id, before);
    if (cut.length === 0) {
      return;
    }
    console.info(
      `[hub] ${row.id}: ${cut.length} background task(s) went with its process (${how}); it is told each, interrupted, with its output so far`
    );
    // Let go, after the step that cut them: what that step does next (the
    // cut turn handed back) goes first.
    ctx.lifetime.fork(
      "cut tasks",
      Effect.gen(function* () {
        yield* Effect.yieldNow;
        const up = yield* untilUp(row.id, CUT_OUTPUT_WAIT_MS);
        const [now] = ctx.db.getInstancesByIds([row.id]);
        const told: EndedTask[] = [];
        for (const task of cut) {
          told.push({
            taskId: task.taskId,
            type: task.type,
            description: task.description,
            ...(up && now
              ? yield* Effect.tryPromise({
                  try: () => cutTaskOutput(now, task.taskId),
                  catch: (error) => error,
                })
              : {}),
          });
        }
        const sent = ctx.deliverSend({
          verb: "send",
          machineId: now?.machineId ?? row.machineId,
          instanceId: row.id,
          payload: {
            instanceId: row.id,
            message: {
              type: "user",
              uuid: uuidOf(`${row.id}\u0000cut\u0000${before.getTime()}`),
              message: {
                role: "user",
                content: ctx.cutTasksWords(how, told, harnessName(row.harness)),
              },
              parent_tool_use_id: null,
              origin: { kind: "system", name: TASKS_CUT_ORIGIN },
            },
          },
        } satisfies HubEnvelope<"send">);
        if (sent instanceof ElysiaStatus) {
          console.warn(
            `[hub] the cut tasks were not told to their session: ${sent.response.detail}`
          );
        }
      })
    );
  };

  /**
   * A launch of `row`'s (its `init`, a register's restore, its server's
   * stop): what its last process ran in the background went with it, a turn
   * cut or not, told once its process is up ({@link tellCutTasks}).
   */
  const tellCutAtLaunch = (
    row: PublicInstanceRow | undefined,
    serverStopped?: Date
  ): void => {
    const launchedAt = serverStopped ?? row?.spawnedAt;
    if (row && launchedAt) {
      tellCutTasks(
        row,
        launchedAt,
        `CawCo restarted this session's process at ${utcClock(launchedAt)}`
      );
    }
  };

  /**
   * The send that hands a cut turn back, by a uuid its turn decides: one
   * made again for the same turn (a second register, a hub that died after
   * making it) is the same send, which sends.ts `deliverSend` hands over once.
   * The hub's own word, never a person's, so it goes into the session itself.
   * Why it did not go, in words, or nothing when it did.
   */
  const handTurnBack = (
    row: { id: string; machineId: string },
    turn: string,
    content: string
  ): string | undefined => {
    const sent = ctx.deliverToSession(
      {
        verb: "send",
        machineId: row.machineId,
        instanceId: row.id,
        payload: {
          instanceId: row.id,
          message: {
            type: "user",
            uuid: uuidOf(`${row.id}\u0000${turn}`),
            message: { role: "user", content },
            parent_tool_use_id: null,
            origin: { kind: "system", name: RESTORE_ORIGIN },
          },
        },
      } satisfies HubEnvelope<"send">,
      false
    );
    if (sent instanceof ElysiaStatus) {
      return sent.response.detail;
    }
    return sent.state === "failed"
      ? (sent.reason ?? "the send failed")
      : undefined;
  };

  /**
   * The turn of `row` a restart or a kill cut and nothing has taken up
   * since, by when it was first heard ({@link instances.turnOpenAt});
   * nothing when there is none, or when something else answers for the
   * session's next turn. How it was cut (`how`):
   * - `restored`: its process was restored after a restart. The turn ran in
   *   the launch before (older than `spawnedAt`), and the hub recorded it
   *   ({@link TURN_UNRECORDED}: a restore of a session from before it did
   *   hands nothing back). The process is up (`running` or `starting`), and
   *   a send still pending, owed or handed is its turn instead (a keep-alive
   *   ping is no turn of its own).
   * - `serverStopped`: its harness said the server its turn ran in stopped
   *   before finishing it (its result's `serverStopped`), on a session it
   *   reattached to the server running now; cut whenever it was heard, the
   *   process up, a pending send its turn instead.
   * - `killed`: its process died just now ({@link processDied}),
   *   which filed it asleep: the turn it had open, recorded, goes first,
   *   ahead of what the dead process never read.
   * And whichever way, what rules it out:
   * - the session is being ended, or is a summariser (a continuation runs
   *   those);
   * - the at-limit controller has it, or its compaction after a move, or a
   *   continuation of it is under way, or it moves account at its turn's
   *   end: those send their own word;
   * - a prompt of its harness holds its turn now (pending.ts `holdsTurn`).
   *   Any other ask waits beside it: its turn goes on, and a call that
   *   waits on the person is refused again if it makes it (asks.ts
   *   `arrived`).
   */
  const cutTurnOf = (
    row: PublicInstanceRow,
    how: "restored" | "serverStopped" | "killed"
  ): number | undefined => {
    const owned = ctx.db.ownedInstance(row.id, row.machineId);
    const open = owned?.turnOpenAt ?? null;
    const launched = row.spawnedAt?.getTime();
    const cut =
      how === "serverStopped" ||
      (open !== TURN_UNRECORDED &&
        (how === "killed" ||
          (launched !== undefined && (open ?? 0) < launched)));
    const processUp = row.status === "running" || row.status === "starting";
    if (
      open === null ||
      !cut ||
      (how === "killed" ? row.status !== "sleeping" : !processUp) ||
      (how !== "killed" && awaitsSend(row.id))
    ) {
      return undefined;
    }
    const ruledOut =
      !!owned?.endIntent ||
      row.kind === "summariser" ||
      ctx.atLimit.handling(row.id) ||
      ctx.db.atLimit.compaction(row.id) !== undefined ||
      ctx.owedMoves.has(row.id) ||
      ctx.db
        .continuationSlips()
        .some(
          (job) =>
            job.sourceInstanceId === row.id && !ctx.SETTLED.has(job.stage)
        ) ||
      ctx.pending
        .list()
        .some((ask) => ask.instanceId === row.id && holdsTurn(ask));
    return ruledOut ? undefined : open;
  };

  /**
   * Asks that went with the process that parked them and the hub does not
   * keep (server.ts `keepPrompt`): off every screen.
   */
  const goneWithProcess = (asks: readonly ArrivingAsk[]): void => {
    for (const parked of asks) {
      ctx.pending.resolve(parked.requestId ?? "", "cancelled");
    }
  };

  /** Whether a send to the session that starts a turn is still pending, owed or handed: that send is its next turn. A keep-alive ping and CawCo's quiet note are none. */
  const awaitsSend = (instanceId: string): boolean =>
    ctx.db
      .sendsIn(instanceId, ["pending"])
      .some((send) => opensTurn(send.body));

  /**
   * Hands a session restored after a restart the turn that restart cut, once
   * its process is up: one message, through the send path every message
   * takes, so it waits at the hub when the session cannot take it yet. The
   * hand-back is the session's open turn from then on: a restart before it is
   * read cuts it in its turn, and a register or a hub that sees the same cut
   * turn again sends nothing ({@link handTurnBack}).
   *
   * `serverStopped`: when its harness said the server its turn ran in had
   * stopped ({@link cutTurnOf}). A turn so cut that is not handed back ends
   * there, as the turn that result closes.
   */
  const resumeCutTurn = (
    instanceId: string,
    serverStopped?: Date,
    /** The commands the stop cut, in words ({@link cutCommandsWords}). */
    cutWords = ""
  ): void => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    tellCutAtLaunch(row, serverStopped);
    const cut = row
      ? cutTurnOf(row, serverStopped ? "serverStopped" : "restored")
      : undefined;
    const restartedAt = serverStopped ?? row?.spawnedAt;
    if (!(row && cut !== undefined && restartedAt)) {
      if (serverStopped) {
        ctx.turnOver(instanceId);
      }
      return;
    }
    const unsent = handTurnBack(
      row,
      String(cut),
      `${restartedWords(restartedAt)}${cutWords ? `\n\n${cutWords}` : ""}`
    );
    if (unsent !== undefined) {
      ctx.turnOver(row.id);
      console.warn(
        `[hub] ${row.id}: the turn a restart cut was not handed back: ${unsent}`
      );
      return;
    }
    if (ctx.db.handBackTurn(row.id, cut, Date.now())) {
      console.log(
        `[hub] ${row.id}: handed back the turn a restart cut (heard ${new Date(cut).toISOString()})`
      );
    }
  };

  /**
   * What ends with a session whose conversation is gone, as nothing runs it
   * again: what it was sent and never read fails for `reason`, its open
   * questions are withdrawn, and it directs nothing from here. What it was
   * told of the person's plan changes goes on to a new session.
   */
  const conversationLost = (instanceId: string, reason: string): void => {
    ctx.losePending(instanceId, false, reason);
    ctx.planChanges?.cannotGoOn(instanceId, reason);
    ctx.db.control.release([instanceId]);
  };

  /**
   * A session failed to start, or its process died of something the reader
   * should see: the row records it — and its live work item fails with it,
   * its parent told why, as every row in `error` takes its item
   * (work-items `followSessions`, on this publish) — and what it was sent
   * and never read fails with it, saying why (sends.ts `failWithSession`).
   * Only when its machine had no place to write what the start needs is all
   * of it kept for its next start, which the reader makes once there is room.
   * One whose folder is gone or whose conversation can't be read now goes on
   * by itself once it is back
   * (places-back.ts), so its work item stays open, and its parent is told.
   * The owner's own session pushes that it failed (push.ts `sessionFailed`);
   * one another session directs tells that one, and the person too when its
   * turn was theirs; one with a live work item tells it by that item's
   * failure.
   */
  const processFailed = (
    instanceId: string,
    reason: string,
    kind?: LastErrorKind
  ): void => {
    ctx.turnWaiters.get(instanceId)?.reject(new Error(reason));
    ctx.db.failInstance(instanceId, reason, kind);
    if (kind === "conversation-gone") {
      conversationLost(instanceId, reason);
    } else if (kind === "not-written") {
      ctx.losePending(instanceId, true, reason);
    } else {
      ctx.failWithSession(instanceId, reason);
    }
    ctx.escalateRoutedAsks(instanceId);
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    const item = row?.workItemId ? ctx.db.workItem(row.workItemId) : undefined;
    const ends =
      item !== undefined &&
      isLive(item.state) &&
      ctx.db.waitsForPlace(instanceId) === undefined;
    const directed = row && !ends && controllerOf(row) !== null;
    if (directed) {
      ctx.reportToParent(row, reason, true);
    }
    if (!directed || turnAskersOf(ctx.db, row).person.length > 0) {
      ctx.push.sessionFailed(instanceId, reason);
    }
  };

  /**
   * How soon after its last death a second one ends the restarts: a
   * process killed again within two minutes is being killed by whatever
   * killed it before (the OOM killer over the same memory), and each start
   * hands it the cut turn again, so without an end it spins, paying for that
   * turn's first request every time. The same guard as systemd's start limit
   * (systemd.unit(5) `StartLimitIntervalSec`); its next message starts it.
   */
  const DEATH_REPEAT_MS = 2 * 60_000;

  /** When each session's process last died and was started again ({@link processDied}). */
  const deaths = new Map<string, number>();

  /**
   * A session's process died while its machine ran it, nothing of the
   * machine's own stopping it: a signal killed it (an OOM kill, a sessiond
   * restart, a stray `kill`), or it ended by itself under its turn (an
   * OpenCode server that crashed). That is the process dying, not the session's
   * work: the row is filed asleep and its work item keeps running; what it
   * was sent and never read is owed to its next process; and the turn the
   * kill cut is handed back once ({@link resumeCutTurn}'s path), which
   * starts that process. A session killed again within
   * {@link DEATH_REPEAT_MS} of its last kill fails as any dead process
   * does, and so does a summariser, which a continuation runs.
   */
  const processDied = (
    machineId: string,
    instanceId: string,
    died: Died
  ): void => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    const last = deaths.get(instanceId);
    const now = Date.now();
    const cutWords = cutCommandsWords(died.cut);
    if (
      !row ||
      row.kind === "summariser" ||
      (last !== undefined && now - last < DEATH_REPEAT_MS)
    ) {
      deaths.delete(instanceId);
      const again = notRestartedWords(
        died,
        last === undefined
          ? undefined
          : {
              after: Math.round((now - last) / 1000),
              machine: ctx.machineName(machineId),
            }
      );
      if (last !== undefined) {
        console.warn(
          `[hub] ${row ? ctx.sessionName(row) : "A session no longer recorded"}: ${again}`
        );
      }
      processFailed(
        instanceId,
        `${again}${cutWords ? `\n\n${cutWords}\n\n` : " "}A message to it starts it again once that is fixed.`
      );
      return;
    }
    deaths.set(instanceId, now);
    ctx.sessionAsleep(instanceId);
    const resumes = resumeGoneTurn(
      instanceId,
      killedWords(died, new Date(now))
    );
    tellCutTasks(row, new Date(now), diedWords(died, new Date(now)));
    // Its own line: what ended it (no part of CawCo) and what starts it again.
    ctx.noteAtLimit(row, {
      kind: "ended",
      by: died.signal
        ? { kind: "outside", signal: died.signal, resumes }
        : { kind: "itself", why: died.error, resumes },
    });
  };

  /**
   * Hands a session whose process is gone, filed asleep, the turn that went
   * with it, in `words`, once: through the send path, which starts its
   * process, ahead of what the one before never read. Nothing when no turn was
   * open, or something else answers for its next turn ({@link cutTurnOf}).
   */
  const resumeGoneTurn = (instanceId: string, words: string): boolean => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    const cut = row ? cutTurnOf(row, "killed") : undefined;
    if (!(row && cut !== undefined)) {
      return false;
    }
    const unsent = handTurnBack(row, String(cut), words);
    if (unsent !== undefined) {
      ctx.turnOver(row.id);
      console.warn(
        `[hub] ${ctx.sessionName(row)}: the turn its process was in as it went couldn't be handed back: ${unsent}. It starts again with its next message.`
      );
      return false;
    }
    console.log(
      `[hub] ${ctx.sessionName(row)}: the turn its process was in as it went (heard ${new Date(cut).toISOString()}) is handed back, which starts it again.`
    );
    return true;
  };

  /** The turns each machine's agent said, as it registered, the one before it left open ({@link TurnLeftOpen}), until its custody says which of them went on ({@link hearTurnsLeft}). */
  const turnsLeft = new Map<string, readonly TurnLeftOpen[]>();

  /** The sessions of {@link turnsLeft} whose turn the hub learned of there, until it is handed back ({@link resumeUnheardTurn}). */
  const unheard = new Set<string>();

  /** Whether `row` still claims the process `turn` ran in, with no end asked of it and no start to replace it. */
  const onProcessOf = (
    row: NonNullable<ReturnType<typeof ctx.db.ownedInstance>>,
    turn: TurnLeftOpen
  ): boolean =>
    CLAIMS_PROCESS.has(row.status) &&
    !row.endIntent &&
    turn.processGeneration === ctx.processGeneration(row) &&
    !ctx.db.startStands(row.id);

  /** One turn {@link hearTurnsLeft} finds cut, written onto its session's row, or its session failed with no conversation to go on in. */
  const cutUnheard = (
    row: NonNullable<ReturnType<typeof ctx.db.ownedInstance>>,
    { sessionId }: TurnLeftOpen
  ): void => {
    if (sessionId && sessionId !== row.sessionId) {
      ctx.db.noteInstanceSession(row.id, sessionId);
    }
    if (!(sessionId || row.sessionId)) {
      processFailed(row.id, TURN_LOST);
      return;
    }
    // Dated by its process's launch, the one moment of it the hub knows.
    const launched = row.spawnedAt?.getTime();
    if (launched !== undefined && ctx.db.openTurn(row.id, launched)) {
      unheard.add(row.id);
    }
  };

  /**
   * THE RULE FOR A TURN THE HUB NEVER HEARD OF: it is cut, and answered for,
   * as one it heard. A machine's link can be lost as a turn begins, and its
   * agent and that session's process end inside it: the hub then knows of no
   * open turn, maybe not even of the conversation. The machine kept both
   * (agent open-turns.ts), and they are written onto the row here, before
   * `machineId`'s sessions are settled, for each whose row is still on the
   * process that turn ran in, with none there now (`listed`, those its agent
   * runs; `custody`, what its keepers hold). With a
   * conversation to go on in, the turn is handed back once its row is settled
   * ({@link resumeUnheardTurn}). With none, the session failed: what it was
   * sent and its work item fail with it, saying so ({@link processFailed}).
   */
  const hearTurnsLeft = (
    machineId: string,
    listed: readonly string[],
    custody: SessionCustody | undefined
  ): void => {
    // Whether a process of it runs is not known: neither is what was cut.
    if (custody?.state !== "available") {
      return;
    }
    const left = turnsLeft.get(machineId) ?? [];
    // Decided once: one whose process is there ends as any other from here.
    turnsLeft.delete(machineId);
    for (const turn of left) {
      const row = ctx.db.ownedInstance(turn.instanceId, machineId);
      if (
        row &&
        onProcessOf(row, turn) &&
        !listed.includes(row.id) &&
        !outlivedAgent(custody, row)
      ) {
        cutUnheard(row, turn);
      }
    }
  };

  /** Hands a session settled asleep the turn the hub learned of from its machine alone ({@link hearTurnsLeft}); whether it did. */
  const resumeUnheardTurn = (instanceId: string): boolean =>
    unheard.delete(instanceId) &&
    resumeGoneTurn(instanceId, restartedWords(new Date()));

  /**
   * A session starting again fresh under its id: its first start read a
   * message and ended before its conversation was saved, so there was none
   * to resume. Kept on its row, said in its transcript now and at every
   * later read (`readRowHistory`).
   */
  const noteFreshStart = (row: InstanceRow): void => {
    // One nobody had written to yet starts as it did: nothing to tell.
    if (row.unwritten) {
      return;
    }
    // One that went on from a summary starts its fresh conversation under
    // the "Continued" line already: that lost nothing.
    if (ctx.db.priorConversations(row.id).length > 0) {
      return;
    }
    const at = Date.now();
    ctx.db.noteFreshStart(row.id, at);
    console.log(
      `[hub] ${row.id} starts again fresh: its first start ended before its conversation was saved`
    );
    // Said again where it last happened: the line moves there.
    const line = freshStartLine(row, at);
    ctx.transcripts.removeLine(row.id, line.uuid);
    ctx.db.unanchorLine(row.id, line.uuid);
    ctx.transcripts.line(row.id, line, row.harness);
  };

  /**
   * A session started where its project was moved to for it (moves.ts): its
   * transcript opens on the move's ready line, kept on its row and said now.
   * Once: a Start retried after the line was written says nothing new.
   */
  /**
   * A line its machine said about a session: its keeper held it at a limit
   * (core `LIMIT_REACHED`), or its process runs a Claude Code other than the
   * machine's (core `CLI_OUTDATED`). Kept on its row once under its id and
   * folded into what its screens show now. One from a machine that does not
   * run the session is nobody's.
   */
  const noteMachineLine = (
    machineId: string,
    instanceId: string,
    harness: HarnessKind,
    kind: MachineLineKind,
    said: unknown
  ): void => {
    const line = MACHINE_LINE.safeParse(said);
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!(row && row.machineId === machineId && line.success)) {
      return;
    }
    const { uuid, content } = line.data;
    const note = { kind, at: Date.now(), id: uuid, content };
    if (!ctx.db.noteMachineLine(row.id, kind, note)) {
      return;
    }
    console.warn(`[hub] ${row.id}: ${content}`);
    ctx.transcripts.line(row.id, machineLine(row, note), harness);
  };

  return {
    keepTasks,
    goneWithProcess,
    awaitsSend,
    conversationLost,
    resumeCutTurn,
    turnsLeft,
    hearTurnsLeft,
    resumeUnheardTurn,
    processFailed,
    processDied,
    noteFreshStart,
    noteMachineLine,
  };
};
