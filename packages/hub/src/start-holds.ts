import { timerMs } from "@cawco/core/clock";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type { SpawnPayload } from "@cawco/core/protocol";
import { updatesWords } from "@cawco/core/words/updates";
import { Schema } from "effect";
import { ElysiaStatus } from "elysia";
import type { ClosureContext } from "./closure-context";
import type { createLaunches } from "./launches";
import type { HubTimer } from "./lifetime";
import { UNREAD } from "./sends";
import { speaksContract } from "./speaks-contract";
import { isLive } from "./work-item-state";
import { blockWords } from "./work-items";

/**
 * A start the hub's own work asked of a machine that is connected but takes
 * no start now (`startHold`: paused by its owner, installing an update, or
 * on a build older than its hub's). Not the machine away: a
 * continuation waits for the hold to end (`flushOwedStarts`), never for a
 * register that is not coming.
 */
export class StartsHeld extends Schema.TaggedError<StartsHeld>()("StartsHeld", {
  machineId: Schema.String,
  /** The hold, in `startHold`'s words. */
  message: Schema.String,
}) {}

/** Each machine's paced launches: when the last went, those waiting their turn (each kept on its row, `db.oweSpawn`), and the timer that sends the next. */
interface Pacing {
  last: number;
  queue: string[];
  timer: HubTimer | undefined;
}

export type StartHoldsContext = Pick<
  ClosureContext,
  | "agentProtocols"
  | "binaryUpdateStates"
  | "db"
  | "forgetPending"
  | "releaseParked"
  | "holdSignedOut"
  | "lifetime"
  | "machineCalls"
  | "machineName"
  | "machinePause"
  | "machinePresence"
  | "noteFreshStart"
  | "processFailed"
  | "registry"
  | "releaseOwed"
  | "replaceAtWake"
  | "sessionName"
  | "startSent"
  | "startsFreed"
  | "stopAwaited"
  | "tellEndedByMove"
  | "wakesForSend"
  | "workItems"
>;

/** What a start's send takes of the launches (launches.ts), made before it. */
type StartHoldsLaunches = Pick<
  ReturnType<typeof createLaunches>,
  "bounded" | "inFlightRefusal" | "launches" | "openInstance" | "wakeOf"
>;

export const createStartHolds = (
  ctx: StartHoldsContext,
  launches: StartHoldsLaunches
) => {
  /**
   * Why a machine takes no new session start now, or nothing when it does.
   * One the owner paused: nothing starts there until its pause ends
   * (machine-pause.ts). One installing an update: its agent is about to
   * restart, and a start held there would go with it. One whose agent does not speak this hub's
   * contract ({@link protocolRange}): a launch there would ask for no
   * credential, and its agent would stop it before its first turn. That
   * machine is offered this hub's build, and registers on it once installed.
   * One whose link dropped and is inside the window its agent gets to come
   * back (core handover.ts `presenceOf`): a start asked then was refused as
   * the machine offline, and made no row (source-burst, 2026-10-20).
   * The hub keeps the start instead, on the instance row already written for
   * it, and sends it when the machine can take it ({@link flushOwedStarts}),
   * on its register for a machine that was away.
   */
  const startHold = (
    machineId: string
  ):
    | { kind: "paused" | "update" | "build" | "away"; words: string }
    | undefined => {
    if (
      !ctx.registry.agent(machineId) &&
      ctx.machinePresence(machineId).kind === "reconnecting"
    ) {
      return {
        kind: "away",
        words: `${ctx.machineName(machineId)} is reconnecting to the hub`,
      };
    }
    const paused = ctx.machinePause.words(machineId);
    if (paused) {
      return { kind: "paused", words: paused };
    }
    if (ctx.binaryUpdateStates.get(machineId)?.phase === "installing") {
      return {
        kind: "update",
        words: `${ctx.machineName(machineId)} is installing an update`,
      };
    }
    if (!speaksContract(ctx.agentProtocols.get(machineId))) {
      return {
        kind: "build",
        words: updatesWords.olderBuild(
          ctx.machineName(machineId),
          updatesWords.olderBuildStarts
        ),
      };
    }
    return undefined;
  };
  /** Whether a start on `machineId` waits at the hub: any there ({@link startHold}), or one in folder `cwd`, in a workspace its machine is closing now (workspaces.ts `closingAt`), which goes once that is answered. */
  const holdingStarts = (machineId: string, cwd?: string): boolean =>
    startHold(machineId) !== undefined ||
    (cwd !== undefined && ctx.workItems.closingAt(machineId, cwd));
  /**
   * Why `instanceId`'s start is kept on its row at the hub ({@link sendSpawn}),
   * in {@link startHold}'s words; nothing once it went, or while it only
   * waits its turn among the hub's own launches ({@link paceSpawn}). It goes
   * by itself when the hold ends ({@link flushOwedStarts}).
   */
  const startHeldWords = (instanceId: string): string | undefined => {
    if (!ctx.db.owesSpawn(instanceId)) {
      return undefined;
    }
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    return row ? startHold(row.machineId)?.words : undefined;
  };

  /**
   * Sends a start as it was asked (`envelope`), bound now ({@link bounded}:
   * its workspace, its generation, in flight from here); or, while its
   * machine takes no such start ({@link holdingStarts}), keeps it on its row as
   * asked, and binds it when it goes ({@link flushOwedStarts}). Either way
   * its credential and account are the hub's as of its start
   * (`grantLaunch`). A dashboard's start (`sendDashboardStart`)
   * and a continuation's (spawns.ts `spawnFromHub`) meet the same hold.
   */
  const sendSpawn = (
    agent: ReturnType<typeof ctx.registry.agent>,
    machineId: string,
    envelope: HubEnvelope<"spawn">,
    /** The hub's own launch (a restore, a relaunch): it goes in its turn ({@link paceSpawn}). */
    paced = false
  ) => {
    if (holdingStarts(machineId, envelope.payload.cwd) && envelope.instanceId) {
      ctx.db.oweSpawn(envelope.instanceId, envelope, Date.now());
      return;
    }
    // No link and no hold: the caller found the machine offline first.
    if (!agent) {
      return;
    }
    if (paced && envelope.instanceId && paceSpawn(machineId)) {
      ctx.db.oweSpawn(envelope.instanceId, envelope, Date.now());
      queueStart(machineId, envelope.instanceId);
      return;
    }
    const bound = launches.bounded(envelope.payload);
    if (bound instanceof ElysiaStatus) {
      return bound;
    }
    const frame = { ...envelope, payload: bound };
    ctx.machineCalls.sendToMachine(agent, frame);
    // What waited for this start goes right behind it, in the order taken.
    if (envelope.instanceId) {
      ctx.releaseOwed({ instanceId: envelope.instanceId });
    }
    return frame;
  };

  /**
   * How far apart the hub's own launches on one machine go: a register's
   * restores, a relaunch onto another account, the starts a machine was
   * owed while it took none. build-box's boot of 2026-10-23 started 19
   * relaunches in one second, about 240 Claude Code processes with what else
   * woke, load around 143; one launch at a time keeps a boot's handful of
   * cut turns from landing on the machine at once.
   */
  const SPAWN_PACE_MS = timerMs(1500);
  const pacings = new Map<string, Pacing>();
  const pacingOf = (machineId: string): Pacing => {
    const known = pacings.get(machineId);
    if (known) {
      return known;
    }
    const fresh: Pacing = { last: 0, queue: [], timer: undefined };
    pacings.set(machineId, fresh);
    return fresh;
  };

  /**
   * Whether the hub's own launch on `machineId` waits its turn now: one
   * went within {@link SPAWN_PACE_MS}, or others wait before it. A launch
   * that need not wait is counted as it goes.
   */
  const paceSpawn = (machineId: string): boolean => {
    const pacing = pacingOf(machineId);
    if (pacing.queue.length > 0 || Date.now() - pacing.last < SPAWN_PACE_MS) {
      return true;
    }
    pacing.last = Date.now();
    return false;
  };

  /** `instanceId`'s start, kept on its row, waits its turn on `machineId`. */
  const queueStart = (machineId: string, instanceId: string): void => {
    const pacing = pacingOf(machineId);
    if (!pacing.queue.includes(instanceId)) {
      pacing.queue.push(instanceId);
    }
    armPace(machineId);
  };

  /** Arms the send of `machineId`'s next start in its turn. */
  const armPace = (machineId: string): void => {
    const pacing = pacingOf(machineId);
    if (pacing.timer || pacing.queue.length === 0 || ctx.lifetime.closed()) {
      return;
    }
    pacing.timer = ctx.lifetime.after(
      "spawn pacing",
      Math.max(0, pacing.last + SPAWN_PACE_MS - Date.now()),
      () => {
        pacing.timer = undefined;
        sendNextStart(machineId);
        armPace(machineId);
      }
    );
  };

  /**
   * Sends the next start `machineId` is owed, exactly once: the row's claim
   * is taken before the send. While the machine is away or takes no start,
   * its line empties and each start stays on its row for its next flush
   * ({@link flushOwedStarts}). A start the person has since stopped is
   * dropped; one taken already, or dropped, gives its turn to the next.
   *
   * Each is bound as it goes ({@link bounded}), on the account its row runs
   * on now, and its machine asks for its credential as it starts it
   * (`grantLaunch`). One that may not go (its launch is refused) fails once
   * with the reason: the row and its work item say so, and what it was sent
   * stays owed; one refused for its account's sign-in waits for it
   * (limit-moves.ts `holdSignedOut`).
   */
  const sendNextStart = (machineId: string): void => {
    const pacing = pacingOf(machineId);
    const agent = ctx.registry.agent(machineId);
    if (!agent || holdingStarts(machineId)) {
      pacing.queue = [];
      return;
    }
    const id = pacing.queue.shift();
    const owed = ctx.db.owedSpawns(machineId).find((one) => one.id === id);
    if (owed && holdingStarts(machineId, owed.envelope.payload.cwd)) {
      return;
    }
    if (!(owed && ctx.db.takeOwedSpawn(owed.id))) {
      return;
    }
    // Taken off its row: it is in flight below only if it goes.
    launches.launches.delete(owed.id);
    const row = ctx.db.ownedInstance(owed.id, machineId);
    if (
      !row ||
      row.endIntent ||
      ["stopped", "discarded"].includes(row.status)
    ) {
      return;
    }
    const asked = owed.envelope;
    const launch = boundOwed(owed.id, asked.payload);
    if (!launch) {
      return;
    }
    pacing.last = Date.now();
    // To the id the machine has now: it may have re-joined under a new one
    // since the start was owed (`takeFormerId`).
    ctx.machineCalls.sendToMachine(agent, {
      ...asked,
      machineId,
      payload: launch,
    });
    // What it was sent while its start was held goes right behind it, and
    // the inputs its item held for it, then its brief.
    ctx.releaseOwed({ instanceId: owed.id });
    ctx.startSent(owed.id);
  };

  /**
   * Every start a machine is owed goes, in the order they were asked for,
   * one at a time ({@link sendNextStart}, {@link SPAWN_PACE_MS} apart). Runs
   * when the machine registers and when its update state changes, and does
   * nothing while it still takes no start ({@link startHold}).
   */
  const flushOwedStarts = (machineId: string): void => {
    if (!ctx.registry.agent(machineId) || holdingStarts(machineId)) {
      return;
    }
    for (const owed of ctx.db.owedSpawns(machineId)) {
      queueStart(machineId, owed.id);
    }
    ctx.startsFreed(machineId);
  };

  /**
   * A kept start bound as it goes ({@link flushOwedStarts}), or, when it may
   * not go, held or failed once with the reason ({@link processFailed}).
   */
  const boundOwed = (
    instanceId: string,
    asked: SpawnPayload
  ): SpawnPayload | undefined => {
    /** The start does not go: held for its account's sign-in, else its row fails once, with the reason. */
    const notStarted = (reason: string): undefined => {
      console.warn(`[hub] not starting ${instanceId}: ${reason}`);
      if (!ctx.holdSignedOut(instanceId)) {
        ctx.processFailed(instanceId, reason);
      }
    };
    try {
      // In flight from here (`launchGoes`), on the account it moves to when
      // its own was signed out there while the machine updated.
      const bound = launches.bounded(asked);
      return bound instanceof ElysiaStatus
        ? notStarted(bound.response.detail)
        : bound;
    } catch (error) {
      return notStarted(error instanceof Error ? error.message : String(error));
    }
  };

  /**
   * Wakes the session a message is for when its process is gone: sleeping,
   * failed, or stopped with a conversation on record. The resume spawn goes
   * out first, and the machine runs one instance's envelopes in order, so the
   * message that follows lands in the process this starts. It comes back on
   * the settings it last ran with, as a revive always has.
   *
   * Never a session whose live work item a stop holds (work-items.ts
   * `stopping`, tree-stops.ts): its start would take back the end the stop
   * waits on, and the item would stand held with nothing to confirm it. The
   * send waits, and the stop settles it with the session. On 2026-12-08 a
   * delegate's brief went 119 ms after the stop of its cut `delegate` call,
   * woke it, and its item stood running for two days, finish_item refused.
   */
  const wakeForSend = (
    agent: NonNullable<ReturnType<typeof ctx.registry.agent>>,
    machineId: string,
    instanceId: string
  ): void => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!(row && ctx.wakesForSend(row))) {
      return;
    }
    const item = row.workItemId ? ctx.db.workItem(row.workItemId) : undefined;
    if (item?.stoppingAt && isLive(item.state)) {
      console.info(
        `[hub] not waking ${instanceId} for a send: a stop holds its item ${item.id} until its end is confirmed`
      );
      return;
    }
    // Stopped with its delegates, its own end waiting on theirs: started now,
    // that end would take this process.
    if (ctx.stopAwaited(instanceId)) {
      console.info(
        `[hub] not waking ${instanceId} for a send: its stop waits for its delegates to end`
      );
      return;
    }
    // Moving a session whose cache is cold is free: it is re-placed first.
    ctx.replaceAtWake(row);
    resumeSpawn(agent, machineId, row, false);
  };

  /** Session `instanceId` can't start, for `why`: what it was sent fails, with what its row offers back (`refusal`), unless it waits for a sign-in. */
  const notStarted = (
    instanceId: string,
    why: string,
    refusal?: Parameters<typeof ctx.forgetPending>[4]
  ): void => {
    if (!ctx.holdSignedOut(instanceId)) {
      ctx.forgetPending(instanceId, why, false, "none", refusal);
    }
  };

  /**
   * Launches a session's process again on its own conversation, on the
   * settings it last ran with and the account its row names: a wake for a
   * send, or a move to another account at its limit. A spawn for a session
   * still running replaces its process, as the machine settles the old one
   * first.
   */
  const resumeSpawn = (
    agent: NonNullable<ReturnType<typeof ctx.registry.agent>>,
    machineId: string,
    row: ReturnType<typeof ctx.db.getInstancesByIds>[number],
    /** The process is replaced even if the machine still runs one: a move to another account. */
    relaunch = false,
    /** The hub's own launch: it goes in its turn (`paceSpawn`). A relaunch is one. */
    paced = relaunch
  ): void => {
    const instanceId = row.id;
    // Its item is blocked: nothing starts it without what is missing, and
    // nothing it was sent fails for it (work-items.ts `blockIfMissing`).
    const block = ctx.workItems.blockIfMissing(row);
    if (block) {
      console.info(
        `[hub] not launching ${instanceId}, its work item is blocked: ${blockWords(block)}`
      );
      return;
    }
    // Its launch on the way is the one: what it is sent goes behind that.
    const inFlight = launches.inFlightRefusal(instanceId);
    if (inFlight) {
      console.info(`[hub] not launching ${instanceId} again: ${inFlight}`);
      return;
    }
    // On its conversation, or fresh when its harness never began one; one
    // that can't start fails what it was sent, saying why, with what its
    // row offers back (a mode to pick among them), by the same rule as a
    // send's gate (launches.ts `wakeOf`).
    const wake = launches.wakeOf(machineId, row, relaunch, "claim");
    if ("refused" in wake) {
      notStarted(instanceId, wake.refused.reason, wake.refused.refusal);
      return;
    }
    const { plan, settled } = wake;
    const revive = settled.payload;
    // The process a relaunch replaces ends its turn first, which a prompt
    // would hold for good: its answer goes to the one after.
    if (relaunch) {
      ctx.releaseParked(instanceId);
    }
    // A relaunch replaces the process; what the old one had parked is over.
    // What it was handed and never read its machine hands back once it has
    // stopped it, for this one ({@link takeBack}).
    ctx.forgetPending(instanceId, UNREAD.restarted, false, "all");
    if (plan.kind === "fresh") {
      ctx.noteFreshStart(row);
    }
    launches.openInstance({
      id: instanceId,
      machineId,
      // Its own launch directory (revivePayloadOf): a revive never moves it.
      cwd: row.cwd,
      sessionId: plan.kind === "resume" ? plan.sessionKey : undefined,
      harness: row.harness,
      origin: row.origin,
      kind: row.kind ?? undefined,
      permissionMode: settled.permissionMode,
      model: row.model ?? undefined,
      startingSet: row.startingSet,
    });
    // A relaunch is the hub's own launch: it goes in its turn.
    const sent = sendSpawn(
      agent,
      machineId,
      { verb: "spawn", machineId, instanceId, payload: revive },
      paced
    );
    // It may run on no account: what it was sent fails, saying why, as a wake no account can take does.
    if (sent instanceof ElysiaStatus) {
      notStarted(instanceId, sent.response.detail);
      return;
    }
    // What a move ended with its old process, said to this one first.
    ctx.tellEndedByMove(row);
  };

  return {
    startHold,
    holdingStarts,
    startHeldWords,
    sendSpawn,
    flushOwedStarts,
    resumeSpawn,
    wakeForSend,
  };
};
