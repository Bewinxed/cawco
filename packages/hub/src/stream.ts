/**
 * The Ledger Protocol, hub side: one canonical, ordered event stream per
 * session, and every operator action an acknowledged transaction.
 *
 * WHY (JOURNEY.md): a client must never render a guess as truth. Today a
 * dashboard learns a session's state by watching frames go past — so a dropped
 * socket, a reconnect, or a late-opened tab leaves it with a plausible-looking
 * transcript that quietly disagrees with the machine. This module makes the hub
 * the author of order: every relayed frame is stamped with a per-session
 * monotonic `seq`, kept in a bounded ring, and handed to followers either
 * gap-free or with an honest {@link StreamReset} that says "I cannot replay
 * that; re-read history and follow from here".
 *
 * WHAT IT IS NOT: this does not re-plumb ingestion. Frames arrive exactly as
 * they always did; {@link StreamHubShape.sequence} wraps the per-frame relay
 * and nothing upstream of it changes. It is the only way a session's frames
 * reach a dashboard; everything else a dashboard hears is broadcast. A
 * session's plan (plans.ts) rides beside it to the same followers, ordered
 * by its own revision: a snapshot when a socket subscribes or asks
 * (`plan.resync`), then deltas.
 */

import { RESOLVE_PERMISSION } from "@cawco/core/ask-tools";
import { isImageMediaType } from "@cawco/core/attachments";
import type { DashboardControl } from "@cawco/core/control-table";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { everyOf } from "@cawco/core/every-of";
import type { PlanSnapshot } from "@cawco/core/plan";
import type {
  ControlPayload,
  DeliveryMark,
  IngestMark,
} from "@cawco/core/protocol";
import { SessionRing } from "@cawco/core/ring";
import {
  CONTROL_INTERRUPT,
  CONTROL_SET_EFFORT,
  CONTROL_SET_MODEL,
  CONTROL_SET_PERMISSION_MODE,
} from "@cawco/core/session/controls";
import { SendPayloadShape } from "@cawco/core/stored-shapes";
import {
  alreadyDelivered,
  alreadyIngested,
  type CommandAck,
  type CommandKind,
  type FrameProvenance,
  type SessionStreamEvent,
  type SessionStreamFrame,
  type StreamBacklog,
  type StreamDelta,
  type StreamHeartbeat,
  type StreamReset,
  type StreamSubscribe,
} from "@cawco/core/stream";
import { pictureWords } from "@cawco/core/words/pictures";
import { Effect, Predicate } from "effect";
import { z } from "zod";
import type { StreamMarksDb } from "./db/stream-marks";
import type { HubLifetimeShape } from "./lifetime";
import { refusalFrame } from "./registry";
import type { createRelayControl } from "./relay-control";
import { soon } from "./soon";
import type { ControlResultFrame, StreamHubShape } from "./stream-shape";
import {
  type ClientFrame,
  type ClientMessage,
  type ClientSocket,
  sendToClient,
} from "./wire-socket";

/** How often the replay windows are looked at for one quiet past {@link RING_IDLE_MS}. */
const SWEEP_INTERVAL_MS = 60_000;

/**
 * How long a silent session keeps its replay window. The ring holds real frame
 * payloads, so a hub that ran for a month would otherwise be holding the last
 * 512 frames of every session it ever relayed — megabytes per session, freed by
 * nothing. After this, the events are dropped and the SEQUENCE IS KEPT: a
 * resume then gets an honest reset instead of a replay, and a session that
 * wakes up carries on counting where it left off rather than restarting at 1
 * under a client that is still following it.
 */
const RING_IDLE_MS = 15 * 60_000;

/** What a page is told of a send it said was from someone other than the person. */
const refusedOriginWords =
  "This page sends your own messages only, so CawCo didn't send this one. Send it as yourself.";

/** The control method each command kind is allowed to become — and only that one. */
const CONTROL_METHOD: Readonly<
  Record<Exclude<CommandKind, "send" | "send.withdraw">, DashboardControl>
> = {
  "permission.answer": RESOLVE_PERMISSION,
  interrupt: CONTROL_INTERRUPT,
  "set-model": CONTROL_SET_MODEL,
  "set-permission-mode": CONTROL_SET_PERMISSION_MODE,
  "set-effort": CONTROL_SET_EFFORT,
};

/** The commands that pick a session's setting, which the hub takes in any state of the session. */
const SETTING_KINDS: ReadonlySet<CommandKind> = new Set([
  "set-model",
  "set-permission-mode",
  "set-effort",
]);

/** Every command a client may send ({@link CommandKind}). */
const COMMAND_KINDS = everyOf<CommandKind>()([
  "send",
  "send.withdraw",
  "permission.answer",
  "interrupt",
  "set-model",
  "set-permission-mode",
  "set-effort",
]);

/** A command as the stream takes it: its id and kind read, the rest as it came. */
interface AskedCommand {
  commandId: string;
  kind: CommandKind;
  raw: Record<string, unknown>;
}

/** A command's word on which page and tab sent it (`SendPayload.provenance`). */
const ProvenanceSchema = z.object({
  clientId: z.string().optional(),
  presenceId: z.string().optional(),
});

/**
 * What this module needs from the hub it lives in. Narrow on purpose: the
 * stream owns ordering and acknowledgement, and borrows the relay rather than
 * reimplementing it — a command does exactly what the hub's relay does.
 */
export interface StreamPorts {
  /**
   * A screen began following the session (a `stream.subscribe`), told once
   * the subscribe is done: what the session shows is served to it from here
   * on (hub server.ts, its preview's origin).
   */
  readonly followed: (sessionId: string) => void;
  /** Whether a daemon for this machine is connected right now. */
  readonly isMachineConnected: (machineId: string) => boolean;
  /** Runs the replay windows' sweep until the hub closes. */
  readonly lifetime: HubLifetimeShape;
  /** A command refused because its machine is not connected, as the person reads it: the machine by its name, never its id. */
  readonly machineAwayWords: (machineId: string) => string;
  /** The hub's marks in each session's output, kept (db stream-marks.ts). */
  readonly marks: StreamMarksDb;
  /**
   * The session's plan whole, handed to `send` for one socket that just
   * subscribed or asked (plans.ts `snapshotTo`).
   */
  readonly planSnapshot: (
    sessionId: string,
    send: (message: PlanSnapshot) => void
  ) => void;
  /** The dashboard `control` relay, verbatim — false when the relay refused it. */
  readonly relayControl: (
    envelope: HubEnvelope<"control">,
    dashboard: ClientSocket
  ) => boolean;
  /**
   * The one send path. It always takes the send: a machine that is not there
   * makes its record failed, and the record's frame says so. A send the hub
   * refuses outright, keeping no record, answers its problem.
   */
  readonly relaySend: ReturnType<typeof createRelayControl>["relaySend"];
  readonly withdrawSend: (
    machineId: string,
    sessionId: string,
    sendId: string
  ) => Promise<"withdrawn" | "started">;
}

/**
 * A command dispatched toward a daemon, waiting for the reply that confirms
 * it. It goes when the hub answers it: the machine's `control_result`, that
 * none came once the machine's beats stop naming it (server.ts `forward`,
 * machine-calls.ts `watchSent`), or the close of the socket that sent
 * it ({@link createStreamHub}'s `dropSocket`).
 */
interface AwaitedCommand {
  readonly commandId: string;
  readonly socketId: string;
}

interface Follower {
  /** Sessions whose plan alone it follows (`plan.follow`). */
  plans: Set<string>;
  readonly sessions: Set<string>;
  socket: ClientSocket;
}

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

export const createStreamHub = (ports: StreamPorts): StreamHubShape => {
  /**
   * One per session ever relayed, and never deleted: the entry that survives an
   * emptied ring is the session's `seq`, which may not restart while any client
   * could still be holding a number from it. What costs memory — the events —
   * is what {@link sweepStale} drops.
   */
  const rings = new Map<string, SessionRing>();
  /** sessionId -> the socket ids following it, so fan-out never scans the fleet. */
  const followers = new Map<string, Set<string>>();
  /** Who hears that a session's last follower let it go, by session ({@link unfollow}). */
  const unfollowers = new Map<string, Set<() => void>>();
  /** `sessionId`'s last follower let it go: each who listens hears it once. */
  const unfollow = (sessionId: string): void => {
    followers.delete(sessionId);
    const hear = unfollowers.get(sessionId);
    unfollowers.delete(sessionId);
    for (const then of hear ?? []) {
      then();
    }
  };
  /** socketId -> everything known about that dashboard, handle included. ONE copy. */
  const sockets = new Map<string, Follower>();
  const awaiting = new Map<string, AwaitedCommand>();
  /**
   * THE INGEST LEDGER: instanceId -> the last sessiond line this hub turned
   * into a frame. A mark that vanished would let an agent's next replay
   * re-ingest lines this hub has already relayed, or skip those it never
   * heard, so it is kept in the database too ({@link keepMarks}) and read
   * back here as the hub starts. One epoch string and one integer per
   * instance.
   */
  const ledger = new Map<string, IngestMark>();
  /**
   * THE DELIVERY LEDGER: instanceId -> the last frame this hub took from the
   * agent process now sending it (core stream.ts `DeliveryMark`). A frame
   * from another agent process (another epoch) replaces it.
   */
  const delivered = new Map<string, DeliveryMark>();
  for (const [instanceId, marks] of ports.marks.list()) {
    if (marks.ingested) {
      ledger.set(instanceId, marks.ingested);
    }
    if (marks.delivered) {
      delivered.set(instanceId, marks.delivered);
    }
  }

  /**
   * Drops what nothing is waiting for any more: the replay windows of
   * sessions that have gone quiet. Takes `now` so the schedule is the
   * interval's business and the rule is testable. Returns how many rings it
   * emptied.
   */
  const sweepStale = (now = Date.now()): number => {
    const idleRing = now - RING_IDLE_MS;
    let emptied = 0;
    for (const ring of rings.values()) {
      if (ring.lastAt >= idleRing || ring.oldest > ring.head) {
        continue;
      }
      ring.forget();
      emptied += 1;
    }
    return emptied;
  };

  ports.lifetime.every("stale streams swept", SWEEP_INTERVAL_MS, () =>
    sweepStale()
  );

  const ringOf = (sessionId: string): SessionRing => {
    const existing = rings.get(sessionId);
    if (existing) {
      return existing;
    }
    const ring = new SessionRing();
    rings.set(sessionId, ring);
    return ring;
  };

  /** One write to one socket, through its outbox (wire-socket.ts). */
  const deliver = <F extends ClientMessage>(
    socket: ClientSocket,
    message: ClientFrame<F>
  ): void => {
    sendToClient(socket, message);
  };

  const dropSocket = (socketId: string): void => {
    const entry = sockets.get(socketId);
    if (entry) {
      for (const sessionId of entry.sessions) {
        const perSession = followers.get(sessionId);
        perSession?.delete(socketId);
        if (perSession && perSession.size === 0) {
          unfollow(sessionId);
        }
      }
      sockets.delete(socketId);
    }
    for (const [requestId, command] of awaiting) {
      if (command.socketId === socketId) {
        awaiting.delete(requestId);
      }
    }
  };

  const entryFor = (socket: ClientSocket): Follower => {
    const existing = sockets.get(socket.id);
    if (existing) {
      // Elysia builds a fresh handle per callback; the newest one is the one
      // that can still be written to.
      existing.socket = socket;
      return existing;
    }
    const entry: Follower = { socket, sessions: new Set(), plans: new Set() };
    sockets.set(socket.id, entry);
    return entry;
  };

  const ackTo = (socket: ClientSocket, ack: CommandAck): void => {
    deliver(socket, ack);
  };

  const fail = (
    socket: ClientSocket,
    commandId: string,
    reason: string
  ): void => {
    ackTo(socket, { type: "command.ack", commandId, stage: "failed", reason });
  };

  /** A stream message too malformed to act on: logged, and the sender told which field. */
  const malformed = (
    socket: ClientSocket,
    raw: unknown,
    fault: string
  ): void => {
    console.warn(`[hub] ${fault}`, raw);
    deliver(socket, refusalFrame(raw, fault));
  };

  const sequence = (
    sessionId: string,
    frame: SessionStreamFrame
  ): SessionStreamEvent => {
    const event = ringOf(sessionId).record(sessionId, frame);
    const perSession = followers.get(sessionId);
    if (perSession) {
      const delta: StreamDelta = { type: "stream.event", event };
      // Iterated live, no defensive copy: this runs on every frame of every
      // session, and deleting from a Set mid-iteration is well defined — which
      // is exactly what a failed delivery does.
      for (const socketId of perSession) {
        const follower = sockets.get(socketId);
        if (follower) {
          deliver(follower.socket, delta);
        }
      }
    }
    return event;
  };

  /**
   * A follower joins.
   *
   * Registration happens BEFORE the backlog is read, and that order is the
   * whole of the seq-continuity guarantee: this runs to completion inside one
   * socket message callback, so no frame can be sequenced in between. The
   * backlog therefore ends exactly at the `head` observed here, and the first
   * live delta the socket can possibly receive is `head + 1`. Never a
   * duplicate, never a gap, without a buffer-and-splice dance.
   */
  const subscribe = (socket: ClientSocket, message: StreamSubscribe): void => {
    const { sessionId } = message;
    const entry = entryFor(socket);
    entry.sessions.add(sessionId);
    const perSession = followers.get(sessionId) ?? new Set<string>();
    perSession.add(socket.id);
    followers.set(sessionId, perSession);

    // Its plan whole, after it is a follower: every delta after comes in turn.
    ports.planSnapshot(sessionId, (plan) => deliver(socket, plan));
    // After this subscribe has run to its end, so nothing it starts is
    // sequenced inside it.
    soon(() => ports.followed(sessionId));

    const ring = ringOf(sessionId);
    // A fresh join asks for nothing: history comes through the existing read
    // paths, and this socket follows from the next frame on.
    if (message.afterSeq === undefined) {
      return;
    }

    const { afterSeq } = message;
    const reset = (): void => {
      const refusal: StreamReset = {
        type: "stream.reset",
        sessionId,
        nextSeq: ring.head + 1,
      };
      deliver(socket, refusal);
    };
    if (!ring.canReplay(typeof afterSeq === "number" ? afterSeq : Number.NaN)) {
      reset();
      return;
    }

    let events: SessionStreamEvent[];
    try {
      events = ring.since(afterSeq);
    } catch (error) {
      // `canReplay` said it could, and it could not. Loud, because that is a
      // broken invariant — and still a reset rather than a partial replay,
      // because the client's alternative to a resync is a plausible lie.
      console.error(`[hub] stream replay failed for ${sessionId}:`, error);
      reset();
      return;
    }

    const backlog: StreamBacklog = {
      type: "stream.backlog",
      sessionId,
      // Empty when the client is already current — an honest "you missed
      // nothing" rather than silence the client cannot tell from a lost reply.
      events,
    };
    deliver(socket, backlog);
  };

  /**
   * Turns a command envelope into the relay call it names, and acknowledges it.
   *
   * The validation here is not ceremony: `payload` is whatever the relay op
   * takes, so without a method check a `set-effort` envelope would be a
   * general-purpose remote call. A kind may only ever become its own method.
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: dispatches every command kind (send vs. each control method) through one shared validate-then-relay pipeline; splitting it would scatter the ordering guarantees documented above across several functions.
  const command = (socket: ClientSocket, asked: AskedCommand): void => {
    const { raw: message, commandId, kind } = asked;
    const { sessionId, machineId } = message;
    // Known by id from here on, and with the newest handle: an `applied` ack
    // arrives later, off an agent socket, and has to find a socket to land on
    // even when this dashboard never subscribed to anything.
    entryFor(socket);

    if (!nonEmpty(sessionId)) {
      fail(socket, commandId, "the command names no session");
      return;
    }
    if (!nonEmpty(machineId)) {
      fail(socket, commandId, "the command names no machine");
      return;
    }

    const payload = Predicate.isObject(message.payload)
      ? message.payload
      : undefined;
    if (!payload) {
      fail(socket, commandId, `a ${kind} command carries no payload`);
      return;
    }

    // A send is taken whether or not its machine is there: the hub records it
    // either way, failed with why when nobody can take it, and that record —
    // not this ack — is what every tab draws.
    if (kind === "send") {
      if (!Predicate.isObject(payload.message)) {
        fail(socket, commandId, "a send command carries no message");
        return;
      }
      // A page is the person's: what it sends is their words, whatever it
      // says it is from. Who else speaks (CawCo, another session) is the
      // hub's to say where it makes the send, never a client's (core
      // transcript-rules.ts `sendRow` draws a send by its origin).
      const origin = Predicate.isObject(payload.message.origin)
        ? payload.message.origin
        : undefined;
      if (origin && origin.kind !== "human") {
        console.warn(
          `[hub] dashboard send ${commandId} for ${sessionId} refused: it named the origin ${JSON.stringify(origin)}`
        );
        fail(socket, commandId, refusedOriginWords);
        return;
      }
      // A picture of a type no provider takes is refused here, where it
      // enters; one a Claude Code session does not take is refused as it is
      // relayed (relay-control.ts `relaySend`).
      const picture = (
        Array.isArray(payload.images) ? payload.images : []
      ).find(
        (image: unknown) =>
          !(Predicate.isObject(image) && isImageMediaType(image.mediaType))
      );
      if (picture !== undefined) {
        const said = Predicate.isObject(picture)
          ? picture.mediaType
          : undefined;
        fail(
          socket,
          commandId,
          pictureWords.noProviderTakes(typeof said === "string" ? said : "")
        );
        return;
      }
      // A send the hub refuses outright (a Claude conversation gone, which
      // keeps no record) is answered `failed` with why: unanswered, the client
      // reads silence, keeps the send and offers it again on every connection.
      // The envelope's session is authoritative: the payload's own copy is
      // normalised onto it so the two can never disagree on the wire.
      // and the person is who a page speaks for.
      const send = SendPayloadShape.safeParse({
        ...payload,
        instanceId: sessionId,
        message: { ...payload.message, origin: { kind: "human" } },
      });
      if (!send.success) {
        const fields = [
          ...new Set(send.error.issues.map((issue) => issue.path.join("."))),
        ];
        fail(
          socket,
          commandId,
          `a send command's payload is not a send (${fields.join(", ")})`
        );
        return;
      }
      const refused = ports.relaySend({
        verb: "send",
        machineId,
        instanceId: sessionId,
        payload: send.data,
      });
      if (refused) {
        console.warn(
          `[hub] dashboard send ${commandId} for ${sessionId} refused: ${refused.response.detail}`
        );
        fail(socket, commandId, refused.response.detail);
        return;
      }
      ackTo(socket, {
        type: "command.ack",
        commandId,
        stage: "accepted",
      });
      return;
    }

    if (kind === "send.withdraw") {
      if (!nonEmpty(payload.sendId)) {
        fail(socket, commandId, "A withdrawal names no send.");
        return;
      }
      ackTo(socket, { type: "command.ack", commandId, stage: "accepted" });
      const { sendId } = payload;
      ports.lifetime.fork(
        "a send withdrawn",
        Effect.tryPromise(() =>
          ports.withdrawSend(machineId, sessionId, sendId)
        ).pipe(
          Effect.match({
            onSuccess: (outcome) =>
              ackTo(socket, {
                type: "command.ack",
                commandId,
                stage: "applied",
                outcome,
              }),
            onFailure: ({ cause }) => {
              const reason =
                cause instanceof Error ? cause.message : String(cause);
              console.error(
                `[hub] dashboard command send.withdraw ${commandId} for ${sessionId} failed: ${reason}`
              );
              fail(socket, commandId, reason);
            },
          })
        )
      );
      return;
    }

    // An answer is the hub's own transaction (server.ts
    // `answerPendingPermission`): an ask the hub raised (an admin write) is
    // settled here with no machine involved, and one
    // a machine raised says its machine is not connected from there. A
    // setting's pick is the hub's too: one no process takes now is kept on
    // its session's row, its machine there or not (setting-picks.ts).
    if (
      kind !== "permission.answer" &&
      !SETTING_KINDS.has(kind) &&
      !ports.isMachineConnected(machineId)
    ) {
      fail(socket, commandId, ports.machineAwayWords(machineId));
      return;
    }

    const method = CONTROL_METHOD[kind];
    if (nonEmpty(payload.method) && payload.method !== method) {
      fail(
        socket,
        commandId,
        `a ${kind} command may not call ${payload.method}`
      );
      return;
    }
    if (payload.args !== undefined && !Array.isArray(payload.args)) {
      fail(socket, commandId, `a ${kind} command's args are not a list`);
      return;
    }

    // An answer names the permission it settles — the request id IS the
    // question, so it can only come from the client. Every other control is
    // correlated by an id the hub mints, which also makes the reply
    // unforgeable from the dashboard side.
    const requestId =
      kind === "permission.answer"
        ? // biome-ignore lint/style/noNestedTernary: an answer's request id must come from the client verbatim (or be absent), while every other control mints its own; the two branches are not a simplifiable condition.
          nonEmpty(payload.requestId)
          ? payload.requestId
          : undefined
        : crypto.randomUUID();
    if (!requestId) {
      fail(socket, commandId, "a permission answer names no request");
      return;
    }
    // A double-click, or two devices answering the same card. The first answer
    // is already in flight and owns the reply; a second dispatch would settle
    // the parked ask twice and orphan the first command at `accepted` forever.
    if (awaiting.has(requestId)) {
      fail(socket, commandId, "that request is already being answered");
      return;
    }

    const provenance = ProvenanceSchema.safeParse(payload.provenance);
    const control: ControlPayload = {
      instanceId: sessionId,
      requestId,
      method,
      args: Array.isArray(payload.args) ? payload.args : [],
      ...(provenance.success ? { provenance: provenance.data } : {}),
    };

    // Registered BEFORE dispatch: the daemon is free to answer inside the same
    // tick, and an ack that arrives before anyone is waiting for it is an ack
    // that never arrives.
    awaiting.set(requestId, { commandId, socketId: socket.id });
    const relayed = ports.relayControl(
      {
        verb: "control",
        machineId,
        instanceId: sessionId,
        requestId,
        payload: control,
      },
      socket
    );
    if (!relayed) {
      awaiting.delete(requestId);
      fail(socket, commandId, ports.machineAwayWords(machineId));
      return;
    }
    ackTo(socket, { type: "command.ack", commandId, stage: "accepted" });
  };

  const settleCommand = (
    requestId: string,
    result: ControlResultFrame
  ): boolean => {
    const awaited = awaiting.get(requestId);
    if (!awaited) {
      return false;
    }
    awaiting.delete(requestId);
    const socket = sockets.get(awaited.socketId)?.socket;
    // The commanding socket is gone; the reply is still consumed — it answered
    // a command, so it is not fleet news to broadcast at everyone else.
    if (!socket) {
      return true;
    }
    ackTo(
      socket,
      result.ok
        ? {
            type: "command.ack",
            commandId: awaited.commandId,
            stage: "applied",
          }
        : {
            type: "command.ack",
            commandId: awaited.commandId,
            stage: "failed",
            reason:
              result.error ?? "the machine could not carry out that request",
          }
    );
    return true;
  };

  const subscribeMessage = (
    socket: ClientSocket,
    raw: Record<string, unknown>
  ): void => {
    if (!nonEmpty(raw.sessionId)) {
      malformed(
        socket,
        raw,
        "stream.subscribe refused: `sessionId` is missing"
      );
      return;
    }
    subscribe(socket, {
      type: "stream.subscribe",
      sessionId: raw.sessionId,
      // A malformed resume is NOT a fresh join: `undefined` would silently
      // start the client from now and lose whatever it thought it had, so it
      // is passed on as no seq at all (NaN), which no ring replays, and
      // answered with a reset.
      ...(raw.afterSeq === undefined
        ? {}
        : {
            afterSeq:
              typeof raw.afterSeq === "number" ? raw.afterSeq : Number.NaN,
          }),
    });
  };

  /**
   * The socket lets a session go: it is no follower of it from here on, and
   * hears none of its events. Its plan, followed alone (`plan.follow`), is
   * left as it is. A session it did not follow is no change.
   */
  const unsubscribe = (
    socket: ClientSocket,
    raw: Record<string, unknown>
  ): void => {
    const { sessionId } = raw;
    if (!nonEmpty(sessionId)) {
      malformed(
        socket,
        raw,
        "stream.unsubscribe refused: `sessionId` is missing"
      );
      return;
    }
    sockets.get(socket.id)?.sessions.delete(sessionId);
    const perSession = followers.get(sessionId);
    perSession?.delete(socket.id);
    if (perSession?.size === 0) {
      unfollow(sessionId);
    }
  };

  /**
   * The sessions whose plan alone a socket follows, the whole set: each one
   * new to it is answered with its plan whole, and every frame after comes
   * as it comes to the session's followers.
   */
  const followPlans = (
    socket: ClientSocket,
    raw: Record<string, unknown>
  ): void => {
    const { instanceIds } = raw;
    if (!(Array.isArray(instanceIds) && instanceIds.every(nonEmpty))) {
      malformed(
        socket,
        raw,
        "plan.follow refused: `instanceIds` is not a list of session ids"
      );
      return;
    }
    const entry = entryFor(socket);
    const before = entry.plans;
    entry.plans = new Set(instanceIds);
    for (const instanceId of entry.plans) {
      if (!before.has(instanceId)) {
        ports.planSnapshot(instanceId, (plan) => deliver(socket, plan));
      }
    }
  };

  /** A client found a gap in a session's plan: the plan whole, to it alone. */
  const resyncPlan = (
    socket: ClientSocket,
    raw: Record<string, unknown>
  ): void => {
    const { instanceId } = raw;
    if (!nonEmpty(instanceId)) {
      malformed(socket, raw, "plan.resync refused: `instanceId` is missing");
      return;
    }
    ports.planSnapshot(instanceId, (plan) => deliver(socket, plan));
  };

  /** What a socket follows: each message that changes it, by its type. */
  const FOLLOWS = new Map<
    string,
    (socket: ClientSocket, raw: Record<string, unknown>) => void
  >([
    ["stream.subscribe", subscribeMessage],
    ["stream.unsubscribe", unsubscribe],
    ["plan.follow", followPlans],
    ["plan.resync", resyncPlan],
  ]);

  const handleClientMessage = (socket: ClientSocket, raw: unknown): boolean => {
    if (!Predicate.isObject(raw) || typeof raw.type !== "string") {
      return false;
    }

    // Answered at once, through the socket's outbox like every frame, in its
    // urgent lane (core wire.ts `laneOf`): ahead of the board, transcripts and
    // deltas queued for this tab, which a tab that hears nothing within its
    // deadline otherwise took for a dead socket while they arrived.
    if (raw.type === "heartbeat") {
      deliver(socket, { type: "heartbeat" } satisfies StreamHeartbeat);
      return true;
    }

    const follow = FOLLOWS.get(raw.type);
    if (follow) {
      follow(socket, raw);
      return true;
    }

    if (raw.type === "command") {
      if (!nonEmpty(raw.commandId)) {
        malformed(socket, raw, "command refused: `commandId` is missing");
        return true;
      }
      const kind = COMMAND_KINDS.find((known) => known === raw.kind);
      if (!kind) {
        fail(socket, raw.commandId, `unknown command kind ${String(raw.kind)}`);
        return true;
      }
      command(socket, { raw, commandId: raw.commandId, kind });
      return true;
    }

    // An envelope carries no `type`: one that names a type this protocol
    // does not have is this protocol's to refuse, by that name.
    malformed(
      socket,
      raw,
      `unknown stream message type "${raw.type}": the stream takes heartbeat, stream.subscribe, stream.unsubscribe, plan.follow, plan.resync or command`
    );
    return true;
  };

  /**
   * AT MOST ONCE, per (instanceId, epoch, srcSeq) — the invariant this whole
   * leaf exists for.
   *
   * - No provenance: admitted, and the mark stands. The agent's own word (what
   *   its process holds, its settings) has no line, and says nothing of how
   *   far the hub is in the lines. It once took the mark away, so a session
   *   whose last frame was one of those had none, and what it wrote while hub
   *   and agent were both away was never asked for.
   * - A DIFFERENT epoch than the mark: admitted, and the mark is replaced. The
   *   epoch names one child process under one sessiond boot, so a relaunch or
   *   a new sessiond is a new sequence space; the old cursor is meaningless
   *   against it (the same reading `SessionRing.canReplay` gives a resume whose
   *   `afterSeq` exceeds `head` — "seqs belong to a dead epoch").
   * - The same epoch, at or below the mark: REFUSED. This hub has already
   *   ingested that line; a replay that overshoots is a duplicate, not news.
   * - The same epoch, above the mark: admitted, and the mark advances to it.
   *   A jump of more than one is not a hole to hide — lines that produce no
   *   frame (a `control_request`, a non-JSON line) advance no ledger by design,
   *   and a ring overflow is said by its agent (`FRAMES_LOST`) rather than
   *   spliced over in silence.
   */
  const admitFrame = (
    instanceId: string,
    provenance: FrameProvenance | undefined,
    sent: DeliveryMark | undefined
  ): boolean => {
    if (alreadyDelivered(delivered.get(instanceId), sent)) {
      return false;
    }
    if (sent) {
      delivered.set(instanceId, { ...sent });
    }
    if (!provenance) {
      return true;
    }
    if (alreadyIngested(ledger.get(instanceId), provenance)) {
      return false;
    }
    ledger.set(instanceId, {
      epoch: provenance.srcEpoch,
      srcSeq: provenance.srcSeq,
    });
    return true;
  };

  const keepMarks = (instanceId: string): void => {
    const ingested = ledger.get(instanceId);
    const taken = delivered.get(instanceId);
    if (ingested || taken) {
      ports.marks.put(instanceId, { ingested, delivered: taken });
    }
  };

  const deliveredFor = (
    instanceIds: readonly string[]
  ): Record<string, DeliveryMark> => {
    const marks: Record<string, DeliveryMark> = {};
    for (const instanceId of instanceIds) {
      const mark = delivered.get(instanceId);
      if (mark) {
        marks[instanceId] = { ...mark };
      }
    }
    return marks;
  };

  const ingestedFor = (
    instanceIds: readonly string[]
  ): Record<string, IngestMark> => {
    const marks: Record<string, IngestMark> = {};
    for (const instanceId of instanceIds) {
      const mark = ledger.get(instanceId);
      if (mark) {
        marks[instanceId] = { ...mark };
      }
    }
    return marks;
  };

  /** Tells every socket following a session to read its newest page again (`stream.reset`). */
  const resetFollowers = (sessionId: string): void => {
    const reset: StreamReset = {
      type: "stream.reset",
      sessionId,
      nextSeq: ringOf(sessionId).head + 1,
    };
    for (const socketId of followers.get(sessionId) ?? []) {
      const follower = sockets.get(socketId);
      if (follower) {
        deliver(follower.socket, reset);
      }
    }
  };

  return {
    sequence,
    admitFrame,
    keepMarks,
    ingestedFor,
    deliveredFor,
    handleClientMessage,
    settleCommand,
    dropSocket,
    head: (sessionId) => rings.get(sessionId)?.head ?? 0,
    planToFollowers: (sessionId, message) => {
      const streaming = followers.get(sessionId);
      for (const [socketId, follower] of sockets) {
        if (streaming?.has(socketId) || follower.plans.has(sessionId)) {
          deliver(follower.socket, message);
        }
      }
    },
    followerCount: (sessionId) => followers.get(sessionId)?.size ?? 0,
    unfollowed: (sessionId, then) => {
      const hear = unfollowers.get(sessionId) ?? new Set();
      hear.add(then);
      unfollowers.set(sessionId, hear);
      return () => {
        hear.delete(then);
        if (hear.size === 0 && unfollowers.get(sessionId) === hear) {
          unfollowers.delete(sessionId);
        }
      };
    },
    forget: (sessionId) => {
      rings.get(sessionId)?.forget();
      resetFollowers(sessionId);
    },
    resetFollowers,
    sweepStale,
  };
};
