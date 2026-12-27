import { timerMs } from "@cawco/core/clock";
import type { HubEnvelope } from "@cawco/core/envelopes";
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

/** Each machine's paced launches: when the last went, those waiting their turn (each kept on its row), and the timer that sends the next. */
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
  | "machineCustody"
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
  | "bounded"
  | "inFlightRefusal"
  | "openInstance"
  | "underRequest"
  | "wakeOf"
  | "withHeldPicks"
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
   * Why `instanceId`'s start stands on its row and does not go on now
   * ({@link sendSpawn}): its machine takes none ({@link startHold}), or is
   * away, though it was sent there. Nothing while it is on its way, or only
   * waits its turn among the hub's own launches ({@link paceSpawn}). It goes
   * by itself once that is over ({@link flushOwedStarts}).
   */
  const startHeldWords = (instanceId: string): string | undefined => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!(row && ctx.db.startStands(instanceId))) {
      return undefined;
    }
    const { machineId } = row;
    if (!ctx.registry.agent(machineId)) {
      return (
        startHold(machineId)?.words ??
        `${ctx.machineName(machineId)} is offline`
      );
    }
    return ctx.db.owesSpawn(instanceId)
      ? startHold(machineId)?.words
      : undefined;
  };

  /**
   * Takes a start as it was asked (`envelope`): put on its session's row,
   * where it stands until a process of it is up (launches.ts `launches`),
   * then sent now ({@link sendStart}); or, while its machine takes no start
   * ({@link startHold}), kept there and sent when the hold ends
   * ({@link flushOwedStarts}). Every start but one the hub's own job answers
   * for (spawns.ts `spawnFromHub`) is taken here.
   */
  const sendSpawn = (
    agent: ReturnType<typeof ctx.registry.agent>,
    machineId: string,
    envelope: HubEnvelope<"spawn">,
    /** The hub's own launch (a restore, a relaunch): it goes in its turn ({@link paceSpawn}). */
    paced = false
  ) => {
    const held = holdingStarts(machineId, envelope.payload.cwd);
    // No link and no hold: the caller found the machine offline first.
    if (!(held || agent)) {
      return;
    }
    const { instanceId } = envelope.payload;
    // Under one request however often it goes: its machine runs it once.
    const start = {
      ...envelope,
      payload: launches.underRequest(envelope.payload),
    };
    ctx.db.oweSpawn(instanceId, start, Date.now());
    if (held || !agent) {
      return;
    }
    if (paced && paceSpawn(machineId)) {
      queueStart(machineId, instanceId);
      return;
    }
    return sendStart(agent, machineId, start);
  };

  /**
   * Sends a start that stands on its row, bound now ({@link bounded}: its
   * workspace, its generation, in flight from here), to the id its machine
   * has now: it may have re-joined under a new one since (`takeFormerId`).
   * Its credential and account are the hub's as of its start (`grantLaunch`).
   * What was picked for the session while it waited is part of it from here,
   * so a start that goes again takes it along. One that may not go is over:
   * answered with why.
   */
  const sendStart = (
    agent: NonNullable<ReturnType<typeof ctx.registry.agent>>,
    machineId: string,
    asked: HubEnvelope<"spawn">
  ) => {
    const { instanceId } = asked.payload;
    const start = { ...asked, payload: launches.withHeldPicks(asked.payload) };
    let bound: ReturnType<typeof launches.bounded>;
    try {
      bound = launches.bounded(start.payload);
    } catch (error) {
      ctx.db.takeOwedSpawn(instanceId);
      throw error;
    }
    if (bound instanceof ElysiaStatus) {
      ctx.db.takeOwedSpawn(instanceId);
      return bound;
    }
    ctx.db.startWent(instanceId, start, Date.now());
    const frame = { ...start, machineId, payload: bound };
    ctx.machineCalls.sendToMachine(agent, frame);
    // What waited for this start goes right behind it, in the order taken,
    // and the inputs its item held for it, then its brief.
    ctx.releaseOwed({ instanceId });
    ctx.startSent(instanceId);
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
   * Sends the next start the hub keeps for `machineId` ({@link sendStart}).
   * While the machine is away or takes no start, its line empties and each
   * start stays on its row for its next flush ({@link flushOwedStarts}). One
   * that went or ended meanwhile gives its turn to the next.
   *
   * One that may not go fails once with the reason: the row and its work
   * item say so, and what it was sent stays owed; one refused for its
   * account's sign-in waits for it (limit-moves.ts `holdSignedOut`).
   */
  const sendNextStart = (machineId: string): void => {
    const pacing = pacingOf(machineId);
    const agent = ctx.registry.agent(machineId);
    if (!agent || holdingStarts(machineId)) {
      pacing.queue = [];
      return;
    }
    const next = pacing.queue.shift();
    const kept = ctx.db
      .owedSpawns(machineId)
      .find(({ id, sent }) => id === next && !sent);
    // One in a workspace its machine is closing stays for its next flush.
    if (!kept || holdingStarts(machineId, kept.envelope.payload.cwd)) {
      return;
    }
    pacing.last = Date.now();
    const refused = refusalOf(() => sendStart(agent, machineId, kept.envelope));
    if (refused === undefined) {
      return;
    }
    console.warn(`[hub] not starting ${kept.id}: ${refused}`);
    if (!ctx.holdSignedOut(kept.id)) {
      ctx.processFailed(kept.id, refused);
    }
  };

  /** Why `send` sent no start, in words; none when it went. */
  const refusalOf = (
    send: () => ReturnType<typeof sendStart>
  ): string | undefined => {
    try {
      const sent = send();
      return sent instanceof ElysiaStatus ? sent.response.detail : undefined;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  /**
   * Every start the hub keeps for a machine goes, in the order they were
   * asked for, one at a time ({@link sendNextStart}, {@link SPAWN_PACE_MS}
   * apart): as the machine's return is worked through, at each of its beats,
   * and as its update state or its pause changes. Nothing goes while it still
   * takes no start ({@link startHold}), nor while it can't say which
   * sessions it runs: a start that went to it before may be one of them.
   */
  const flushOwedStarts = (machineId: string): void => {
    if (
      !ctx.registry.agent(machineId) ||
      holdingStarts(machineId) ||
      ctx.machineCustody.get(machineId)?.state !== "available"
    ) {
      return;
    }
    for (const { id, sent } of ctx.db.owedSpawns(machineId)) {
      if (!sent) {
        queueStart(machineId, id);
      }
    }
    ctx.startsFreed(machineId);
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
    holdingStarts,
    startHold,
    startHeldWords,
    sendSpawn,
    flushOwedStarts,
    resumeSpawn,
    wakeForSend,
  };
};
