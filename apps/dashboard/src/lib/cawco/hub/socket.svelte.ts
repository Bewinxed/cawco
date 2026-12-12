/**
 * The dashboard's one socket to the hub: connecting and reconnecting with
 * backoff, the heartbeat that drops a dead one, the frame-paced take loop,
 * the control calls awaiting answers on it, and what a module reload hands
 * on. The stores are wired to it ({@link wireHub}): what each does as the
 * hub is reached, as the socket closes or is torn down, and what takes the
 * messages it reads.
 */

import { backoffWait } from "@cawco/core/backoff";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import type { FsOp } from "@cawco/core/control-replies";
import { detach } from "@cawco/core/detach";
import type { ClientEnvelope } from "@cawco/core/envelopes";
import type { HarnessFailed, HarnessUnanswered } from "@cawco/core/frames";
import { isRecord } from "@cawco/core/is-record";
import type { NamedSpawn } from "@cawco/core/protocol";
import type { ModeAsk } from "@cawco/core/session-messages";
import {
  BOARD_HELD_PARAM,
  boardHeld,
  HEARTBEAT_DEADLINE_MS,
  HEARTBEAT_INTERVAL_MS,
  type StreamHeartbeat,
  WIRE_PROTOCOL,
} from "@cawco/core/stream";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { announcingParts, clientLine } from "@cawco/core/wire";
import { flushSync } from "svelte";
import { on } from "svelte/events";
import { WAKE_PROOF_MS, WS_RECONNECTS } from "#lib/config.js";
import { mustPair, readAuth } from "../hub-auth.svelte";
import { checkServedBuild, newerBuild } from "../served-build.svelte";
import { ahead } from "../stores/clock.svelte";
import type { CommandRequest } from "../stores/command-request";
import type { FrameOf } from "./frames";

type ConnectionStatus = "connecting" | "connected" | "disconnected" | "error";

/**
 * What to *tell a reader* about the hub, which is coarser than the socket's own
 * state on purpose. `connecting` is the transient every cold load passes
 * through, and a dropped socket's first seconds of retrying, and is never a
 * fault; `unreachable` is one — the hub is a process on somebody's machine,
 * and it being off is the ordinary case, not the exotic one. It holds from
 * {@link OUTAGE_GRACE} after the socket went until the hub is back, through
 * every retry in between: the deadline the first close sets
 * (`connectionState.outageAt`), read against the clock ({@link ahead}).
 */
export type HubState = "connected" | "connecting" | "unreachable";

/**
 * How long the hub is gone before the dashboard calls it unreachable. A drop
 * is most often a restart or a blip that the first retries answer within a
 * second or two, and surfaces that speak of an unreachable hub (the board's
 * empty state, a section's note) took a row each and gave it back, moving the
 * page twice for a hub that was never really away. The reconnect banner says
 * the socket is down from the first moment, over the page.
 */
const OUTAGE_GRACE = 4000;

export const connectionState = $state<{
  status: ConnectionStatus;

  /**
   * Whether an attempt has actually FAILED — the socket errored, or closed
   * without ever opening. A dashboard that has not tried yet reads
   * `disconnected` off the socket exactly like one whose attempt failed; this
   * says one came back empty-handed. Cleared on every open, so a healthy load
   * never carries a fault forward.
   */
  failed: boolean;

  /**
   * When the hub is said unreachable (epoch ms): {@link OUTAGE_GRACE} after
   * the first close, null again once it answers. Retries in between leave
   * it. A deadline, not a flag: `connectionStore.hub` reads it against the clock.
   */
  outageAt: number | null;

  /**
   * The hub said it restarts for an update (`hub.restart`), and by when it
   * answers again (epoch ms, on this clock). A close before then is the
   * update: the outage is said from the deadline, not from the close.
   * Null once the hub answers again, or takes it back.
   */
  restart: { until: number; version: string | null } | null;

  /**
   * This page was built for an older wire than the hub's, so it reads nothing
   * more off the socket ({@link olderThanHub}) until the update toast's
   * reload takes it to the hub's build.
   */
  older: boolean;

  /** When the next reconnect attempt fires, so the banner can count it down. */
  retryAt: number | null;
}>({
  status: "disconnected",
  failed: false,
  outageAt: null,
  restart: null,
  older: false,
  retryAt: null,
});

interface Waiter {
  /** No answer came: the machine's beats stopped naming the request (core frames.ts `lapsed`). */
  lapse: (missed: { after: number; reason: "timeout" | "dead" }) => void;
  reject: (error: Error) => void;
  /** The answer's `result`, and the harnesses a `listSessions` answer left out ({@link LeftOut}). */
  resolve: (result: unknown, leftOut?: LeftOut) => void;
}

/** Control calls awaiting their `control_result`, keyed by the SDK `requestId`. */
export const inflight = new Map<string, Waiter>();

/**
 * A bench's own hub (dev only): what a command from the page does there,
 * while a bench stands the page on it. No socket runs meanwhile, so no
 * band says the hub is out of reach and no command goes to the wire: each
 * goes to the bench, which answers it as the hub would.
 */
type BenchHub = (
  instanceId: string,
  request: CommandRequest,
  /** The id it goes under: a send's is its row's, and its record's once the hub has it. */
  commandId: string
) => void;

/** What a bench's hub does with a start (session-start.svelte.ts): it opens the row, as the hub does when it takes one. */
type BenchSpawn = (
  machineId: string,
  spawn: NamedSpawn
) => void | Promise<void>;

/** What a bench's machines answer a control with (machines.ts `machineControl`), at once or once it is ready. */
type BenchControl = (
  machineId: string,
  method: string,
  args: unknown[]
) => unknown;

/**
 * What a bench's machines answer an `fs` op with (machines.ts `machineFs`),
 * at once or once it is ready; a folder that is not there throws, as the
 * machine refuses it, `ENOENT: …`.
 */
export type BenchFs = (machineId: string, op: FsOp, path: string) => unknown;

/** A bench's stand-ins for the hub (dev only): its commands, its starts, and its machines' controls and files. */
export interface Bench {
  control: BenchControl | null;
  fs?: BenchFs;
  hub: BenchHub;
  spawn: BenchSpawn | null;
}

let bench: Bench | null = null;

/** The bench the page stands on (dev only); null on the real hub. */
export function standingBench(): Bench | null {
  return bench;
}

/** The socket closed while a bench stands in, and the hub said reached (dev only). */
export function standSocket(stood: Bench): void {
  bench = stood;
  hubHeld.disposing = true;
  teardown();
  connectionState.status = "connected";
  connectionState.failed = false;
  connectionState.outageAt = null;
}

/** What a module reload hands its next instance: the socket and its schedule, so a reload never leaves an orphan. */
interface HubHeld {
  /** This document asked for the hub (`openHub`): only then does a wake reconnect. */
  asked: boolean;
  disposing: boolean;
  reconnectAttempts: number;
  reconnectTimeout: ReturnType<typeof setTimeout> | null;
  socket: WebSocket | null;
}

declare global {
  // biome-ignore lint/style/useVarsOnTop: an ambient `declare global` var types a globalThis property; nothing is hoisted, and the rule reports it even first in the file.
  var __cawcoHub: HubHeld | undefined;
}

/**
 * What the module before handed on, else a fresh hold. {@link startSocket}
 * puts it on `globalThis`, so a module reload in a started app finds it; a
 * document that never starts the socket hands nothing on.
 */
const hubHeld: HubHeld = globalThis.__cawcoHub ?? {
  socket: null,
  reconnectTimeout: null,
  reconnectAttempts: 0,
  disposing: false,
  asked: false,
};

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    hubHeld.disposing = true;
    teardown();
  });
}

function abandonInflight(reason: string): void {
  for (const waiter of inflight.values()) {
    waiter.reject(new Error(reason));
  }
  inflight.clear();
}

/**
 * What the stores do as the connection moves, and what takes the messages it
 * reads: the client wires it once the app starts it ({@link wireHub}).
 */
interface HubWiring {
  /** The socket closed, by either side or dropped as dead. */
  onClose: readonly (() => void)[];
  /** Each time the hub is reached on a new socket, in order. */
  onConnect: readonly (() => void)[];
  /** The socket is torn down: a new one replaces it, a bench stands in, the module reloads. */
  onTeardown: readonly (() => void)[];
  /** Every store's read of the hub again; true once the board's own reads landed. */
  reread: () => Promise<boolean>;
  /** A message off the socket, past what the connection reads of it itself. */
  take: (message: unknown) => void;
}

/** A wiring port nothing has filled ({@link wireHub}) fails by name when it is called. */
const unwired = (port: string) => () => {
  throw new Error(
    `socket: the ${port} port was called before the client wired the hub (wireHub)`
  );
};

const UNWIRED: HubWiring = {
  take: unwired("take"),
  onConnect: [],
  onClose: [],
  onTeardown: [],
  reread: unwired("reread"),
};

let wiring: HubWiring = UNWIRED;

/**
 * The stores, wired to the connection (client.svelte.ts `startClient`, which
 * the app starts once). A start after a module reload wires them again, and
 * the socket the module before opened is then replaced on the next
 * {@link openHub}: its board went to the stores before. Returns the
 * unwiring: a message taken then fails by name, as before any wiring.
 */
export function wireHub(next: HubWiring): () => void {
  wiring = next;
  claimed = false;
  return () => {
    if (wiring === next) {
      wiring = UNWIRED;
    }
  };
}

/** Whether the socket is open now. */
export function socketOpen(): boolean {
  return hubHeld.socket?.readyState === WebSocket.OPEN;
}

/** A message to the hub while the socket is open; false, and nothing sent, otherwise. */
export function sendIfOpen(
  message: Parameters<ReturnType<typeof clientLine>["send"]>[0]
): boolean {
  const { socket } = hubHeld;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return false;
  }
  clientLine(socket).send(message);
  return true;
}

/** Every store reads the hub again: after an act that moved what they hold. */
export function rereadHub(): Promise<boolean> {
  return wiring.reread();
}

function teardown(): void {
  for (const step of wiring.onTeardown) {
    step();
  }
  stopHeartbeat();
  if (hubHeld.reconnectTimeout) {
    clearTimeout(hubHeld.reconnectTimeout);
    hubHeld.reconnectTimeout = null;
  }
  const { socket } = hubHeld;
  if (!socket) {
    return;
  }
  // Null the handlers first, or the close fires a reconnect we just cancelled.
  socket.onclose = null;
  socket.onmessage = null;
  socket.onerror = null;
  socket.close();
  hubHeld.socket = null;
  abandonInflight("The connection to the hub closed before that finished.");
}

/** Answers the promise a `requestId` belongs to; false when nobody is waiting. */
export function settle(
  requestId: string | undefined,
  answer: (waiter: Waiter) => void
): boolean {
  if (!requestId) {
    return false;
  }
  const waiter = inflight.get(requestId);
  if (!waiter) {
    return false;
  }
  inflight.delete(requestId);
  answer(waiter);
  return true;
}

export function takeHubRestart(frame: FrameOf<"hub.restart">): void {
  connectionState.restart = frame.restart
    ? {
        until: Date.now() + frame.restart.withinMs,
        version: frame.restart.version,
      }
    : null;
}

export function send(envelope: ClientEnvelope): void {
  const { socket } = hubHeld;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error(
      "Not connected to the hub. Check that it is running, then try again."
    );
  }
  clientLine(socket).send(envelope);
}

/**
 * Backs off, but never gives up. A dashboard is a window somebody leaves open:
 * the hub restarting, a laptop sleeping or a dev server reloading all end with
 * the hub coming back, and a client that has stopped trying by then shows stale
 * rows behind a status dot until the tab is reloaded by hand. The delay is
 * capped instead of the attempts, so a long outage costs one poll per
 * `WS_RECONNECTS.mostMs` and no more; each wait is drawn with jitter (core
 * backoff.ts), so pages that lost the hub together do not come back
 * together.
 *
 * An update the hub announced (`connectionState.restart`) is a hub known to be on its
 * way back: until its deadline every try is `WS_RECONNECTS.firstMs` apart,
 * so the page hears it back within a second, not up to a whole capped delay
 * after.
 */
function scheduleReconnect(): void {
  const attempt = hubHeld.reconnectAttempts;
  const updating =
    connectionState.restart !== null &&
    connectionState.restart.until > Date.now();
  const delay = updating
    ? WS_RECONNECTS.firstMs
    : backoffWait(WS_RECONNECTS, attempt + 1);
  connectionState.retryAt = Date.now() + delay;
  hubHeld.reconnectTimeout = setTimeout(() => {
    hubHeld.reconnectAttempts += 1;
    connect();
  }, delay);
}

/**
 * Reconnects now instead of waiting out the backoff. What the reconnect banner
 * calls, and what a tab that just came back to the foreground calls: the delay
 * was chosen while nobody was watching, and a user looking at the window is
 * evidence worth more than the schedule.
 */
export function reconnectNow(): void {
  const { socket } = hubHeld;
  if (
    socket?.readyState === WebSocket.OPEN ||
    socket?.readyState === WebSocket.CONNECTING
  ) {
    return;
  }
  if (hubHeld.reconnectTimeout) {
    clearTimeout(hubHeld.reconnectTimeout);
  }
  hubHeld.reconnectAttempts = 0;
  connectionState.retryAt = null;
  connect();
}

/**
 * Whether the socket on `globalThis` is one this module instance opened
 * (`connect`); one another instance opened is replaced (`openHub`).
 */
let claimed = false;

/**
 * The address this dashboard's socket points at. Exported because a hub it
 * cannot reach is the one moment the address matters to a reader: it is what
 * separates "the hub is not running" from "this page is served from the wrong
 * host", and the two have different fixes.
 */
export function hubSocketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/dashboard`;
}

function connect(): void {
  // A bench stands the page on its own hub (dev only): no socket while it does.
  if (import.meta.env.DEV && bench) {
    return;
  }
  hubHeld.disposing = false;
  teardown();
  connectionState.status = "connecting";

  // The page names the wire it was built for, so the hub sends a page on an
  // older one the snapshot that reloads it and no delta it would misread.
  // …and that it reads parts (`WIRE_PARTS_PARAM`), so a large board can come
  // as parts; a tab from before parts says nothing and is sent it whole.
  const query = new URLSearchParams({ protocol: String(WIRE_PROTOCOL) });
  // …and the board it holds, by its run and version, so a socket that opens
  // again is sent only what moved meanwhile (core `BOARD_HELD_PARAM`).
  if (socketRun !== null && boardVersion !== null && !connectionState.older) {
    query.set(BOARD_HELD_PARAM, boardHeld(socketRun, boardVersion));
  }
  const socket = new WebSocket(announcingParts(`${hubSocketUrl()}?${query}`));

  // The hub is reached once its board on this socket is read (`bind`).
  bind(socket);
  // This module made it, so `ensureConnected` keeps it, and `hubReached`
  // above is what refreshes.
  claimed = true;
  hubHeld.socket = socket;
}

/** How many times this page has reached the hub: past one, a connection is a reconnect. */
let connections = 0;

/**
 * The hub run the open socket's board named (`InstancesFrame.hubRun`): the
 * numbering its streams count in. A page's `seq` resumes a stream on it only
 * when the page names the same run. Null before the first board.
 */
let socketRun: string | null = null;

/**
 * The version of the board the stores hold (core frames.ts
 * `InstancesFrame.version`), as the last board frame taken brought it to:
 * what the next socket names, with {@link socketRun}. Null before the first.
 */
let boardVersion: number | null = null;

/** How many times this page has reached the hub: past one, a connection is a reconnect. */
export function connectionCount(): number {
  return connections;
}

/** The hub run the open socket's board named; null before the first board. */
export function hubRun(): string | null {
  return socketRun;
}

/** The hub answered on the socket `connect` opened: everything a connection is owed. */
function hubReached(): void {
  connectionState.status = "connected";
  connectionState.retryAt = null;
  connectionState.failed = false;
  connectionState.outageAt = null;
  connectionState.restart = null;
  hubHeld.reconnectAttempts = 0;
  connections += 1;
  for (const step of wiring.onConnect) {
    step();
  }
}

/**
 * The board snapshot's payload (`kind: "instances"`), read off a message
 * from the socket before the stores read it; null for any other message.
 */
function boardOf(message: unknown): Record<string, unknown> | null {
  const payload = isRecord(message) ? message.payload : null;
  return isRecord(payload) && payload.kind === "instances" ? payload : null;
}

/** The board's version a board frame (`instances` or `board`) brings the page to; null for any other message. */
function boardVersionOf(message: unknown): number | null {
  const payload = isRecord(message) ? message.payload : null;
  return isRecord(payload) &&
    (payload.kind === "instances" || payload.kind === "board") &&
    typeof payload.version === "number"
    ? payload.version
    : null;
}

/**
 * Whether this page was built for an older wire than the hub's, settled on
 * the board snapshot before anything in it is applied. The snapshot is the
 * first message on every socket, reconnects included, and a page the hub
 * knows is older is sent nothing after it; `kind` and `protocol` are the
 * two fields of it no wire version moves (`WIRE_PROTOCOL`).
 *
 * An older page reads nothing more off the socket, the snapshot included,
 * and takes the new build as any page does: through the update toast
 * (updates/update-toast.svelte.ts), Update now or the idle reload once the
 * person has seen it, never under them. It asks again which build the
 * dashboard runs on each snapshot until it serves another, as the hub may
 * restart into the new wire before the dashboard serves its build. The check used to sit at the end of the board handler, after
 * the frame was applied: the first change-only delta left `boardState.machines`
 * undefined, and every later board frame threw on it before the check ran,
 * so those tabs never reloaded.
 */
function olderThanHub(message: unknown): boolean {
  const board = boardOf(message);
  if (typeof board?.protocol !== "number") {
    return connectionState.older;
  }
  connectionState.older = board.protocol > WIRE_PROTOCOL;
  if (connectionState.older && newerBuild() === null) {
    detach(checkServedBuild(), "checkServedBuild");
  }
  return connectionState.older;
}

/**
 * Points a socket's handlers at *this* module's state.
 *
 * The socket is stored on `globalThis` so a module reload never orphans it, but
 * `state` is per module instance. A reloaded module that inherits a live socket
 * therefore inherits handlers that still write to the state nobody is rendering
 * any more: frames keep arriving, the old instance keeps up, and the instance on
 * screen sits at its initial `disconnected` for good. Re-binding is what makes
 * the inherited socket belong to whoever is rendering.
 */
function bind(socket: WebSocket): void {
  // Every frame is read in order through the socket's line, a part's worth
  // per turn, so a large board (sent as parts) never holds the page; the
  // handler is this module's, replacing whatever an earlier module bound.
  const line = clientLine(socket);
  socket.onmessage = (event) => {
    lastHeard = Date.now();
    line.receive(String(event.data));
  };
  startHeartbeat(socket);
  line.listen(holdMessage);
  socket.onclose = socketClosed;

  socket.onerror = () => {
    // Always followed by `onclose`, which schedules the retry — this only
    // records that the last attempt failed, never that trying has stopped.
    connectionState.status = "error";
    connectionState.failed = true;
  };
}

/**
 * The hub's messages read off the socket and not yet taken, in order: all
 * of them are taken in one task, so a burst costs the store one update. A
 * message that lands while a press is being drawn (a tab switch), or within
 * a frame of the last take, is taken once the page has drawn its next
 * frame, and so waits for that frame instead of holding it (7433e2b3,
 * mechanisms 2 and 6). One that lands at rest is taken in a task of its
 * own at once: asked for from a frame, every message drew a frame of its
 * own whether it changed anything or not (the scale fleet at rest: 109 of
 * the page's 388 frames in 20s ran a callback and drew nothing).
 */
const heldMessages: unknown[] = [];

let takeAsked = false;

/** When the take waiting was asked for, and when its task was posted (the page's clock). */
const taking = { askedAt: 0, postedAt: 0 };

/** When the last take ran (the page's clock). */
let tookAt = Number.NEGATIVE_INFINITY;

/** A frame at 60Hz, ms: a take at rest comes no sooner than this after the last. */
const TAKE_SPACING_MS = 1000 / 60;

/** When the person last pressed or typed: a pointer down, a key. */
let pressedAt = Number.NEGATIVE_INFINITY;

/**
 * The longest a press holds a waiting take back past its ask, ms, and how
 * long after a press takes wait for a frame: the press's frame is drawn
 * first, and a person typing on never holds the hub's word back longer
 * than this. Our own call.
 */
const PRESS_HOLD_MS = 250;

/**
 * Posts the take as a task of its own, behind the frame that asked for it;
 * made by {@link startSocket}. Until then a message is taken as it is held.
 */
let takeChannel: MessageChannel | null = null;

/** The take, posted from the next frame: it runs once that frame is drawn. */
function takeAfterFrame(): void {
  requestAnimationFrame(() => {
    taking.postedAt = performance.now();
    takeChannel?.port2.postMessage(0);
  });
}

function holdMessage(message: unknown): void {
  if (isRecord(message) && message.type === "heartbeat") {
    heardBeat();
  }
  heldMessages.push(message);
  if (!takeChannel) {
    takeHeld();
    return;
  }
  if (takeAsked) {
    return;
  }
  takeAsked = true;
  const now = performance.now();
  taking.askedAt = now;
  if (
    document.hidden ||
    (now - pressedAt >= PRESS_HOLD_MS && now - tookAt >= TAKE_SPACING_MS)
  ) {
    taking.postedAt = now;
    takeChannel?.port2.postMessage(0);
    return;
  }
  takeAfterFrame();
}

/**
 * Takes every message held, in the order the socket read them, and the
 * store's update with them, in this task.
 */
function takeHeld(): void {
  takeAsked = false;
  if (heldMessages.length === 0) {
    return;
  }
  tookAt = performance.now();
  const batch = heldMessages.splice(0);
  for (const message of batch) {
    takeMessage(message);
  }
  flushSync();
}

/** One message off the hub's socket: the connection's reading of it, then the stores'. */
function takeMessage(message: unknown): void {
  // The hub is reached once its board on this socket is read: the board is
  // the first frame the hub owes every socket (`olderThanHub`), and a proxy
  // in front of it (the dashboard's own server, a preview's relay) accepts
  // the upgrade before it knows whether the hub is there, so an open socket
  // proves nothing (counted on open, every such socket reset the backoff and
  // reread the fleet each second the hub was down). Not the socket's first
  // message either: until the board is applied the store holds the last
  // hub's machines and rows, and "connected" over them let a page asking
  // after a hub restart ask a machine that wasn't back yet. The board is
  // applied in this same turn, before anything reads the status. Its run is
  // the numbering this socket's streams count in, read before the
  // connection's follows are.
  const board = boardOf(message);
  if (connectionState.status !== "connected" && board) {
    socketRun = typeof board.hubRun === "string" ? board.hubRun : null;
    hubReached();
  }
  if (olderThanHub(message)) {
    return;
  }
  wiring.take(message);
  const version = boardVersionOf(message);
  if (version !== null) {
    boardVersion = version;
  }
}

/** The socket is gone, closed by either side or dropped as dead: everything that went with it. */
function socketClosed(): void {
  // Closed before the hub answered an ask made since the page came back: the
  // time away closed it ({@link awayHeld}).
  const closed = hubHeld.socket;
  const closedByAway = awayHeld !== null && awayHeld.socket === closed;
  awayHeld = null;
  // What the socket said before it closed is taken before its close is.
  takeHeld();
  stopHeartbeat();
  connectionState.status = "disconnected";
  // A socket that closed is an attempt that is over, one way or the other;
  // one the time away closed failed nothing: the phone let it go, and no
  // conversation says the connection is lost for it (pane-said.svelte.ts),
  // unless the hub is still out of reach at the outage's deadline below.
  if (!closedByAway) {
    connectionState.failed = true;
  }
  // An announced update is the hub on its way back until its deadline.
  connectionState.outageAt ??=
    connectionState.restart && connectionState.restart.until > Date.now()
      ? connectionState.restart.until
      : Date.now() + OUTAGE_GRACE;
  abandonInflight("The connection to the hub dropped before that finished.");
  for (const step of wiring.onClose) {
    step();
  }
  if (hubHeld.disposing) {
    return;
  }
  // The hub's word on this browser is read beside the retry, never ahead of
  // it: a read on a connection that died with the socket (a phone's
  // suspension takes the page's pooled connections too) could hang, and
  // nothing then tried the hub again. A hub that now requires paired
  // devices refuses this browser's sockets; once the read says so, the
  // retry waiting is let go and the app shows the pairing screen
  // (hub-auth.svelte.ts).
  detach(
    readAuth().then(() => {
      if (mustPair()) {
        cancelRetry();
      }
    }),
    "readAuth"
  );
  if (mustPair()) {
    return;
  }
  // Closed by the time away: the hub is tried again at once, the page shown
  // or not yet (a phone tells the close as it resumes, before it says the
  // page is visible).
  if (closedByAway) {
    reconnectNow();
    return;
  }
  scheduleReconnect();
}

/** The retry waiting, let go. */
function cancelRetry(): void {
  if (hubHeld.reconnectTimeout) {
    clearTimeout(hubHeld.reconnectTimeout);
    hubHeld.reconnectTimeout = null;
  }
  connectionState.retryAt = null;
}

/** When anything last arrived on the socket: the heartbeat's proof of life. */
let lastHeard = 0;

let heartbeatTimer: ReturnType<typeof setInterval> | undefined;

let heartbeatDeadline: ReturnType<typeof setTimeout> | undefined;

function stopHeartbeat(): void {
  clearInterval(heartbeatTimer);
  clearTimeout(heartbeatDeadline);
  heartbeatTimer = undefined;
  heartbeatDeadline = undefined;
}

/**
 * A socket can be dead while it reads open: a frozen hub, a route that
 * dropped without a FIN, a phone that suspended the page and let its
 * connection go. Nothing arrives, the status stays `connected`, and the
 * transcript on screen silently stops. So every
 * {@link HEARTBEAT_INTERVAL_MS} the dashboard asks the hub ({@link beat}),
 * and when nothing at all has arrived {@link HEARTBEAT_DEADLINE_MS} after
 * asking, the socket is dropped as dead: the reconnect and its reads follow
 * as for any close. Any message is proof of life, so a large board still
 * arriving in parts is never mistaken for silence. Application messages,
 * not WebSocket pings: no browser sends those (`StreamHeartbeat`). Both the
 * ask and the hub's answer leave in their outbox's urgent lane (core
 * wire.ts `laneOf`), so neither waits behind the board, transcripts or
 * deltas queued on this socket.
 */
function startHeartbeat(socket: WebSocket): void {
  stopHeartbeat();
  lastHeard = Date.now();
  beatsAsked = 0;
  beatsAnswered = 0;
  heartbeatTimer = setInterval(() => beat(socket), HEARTBEAT_INTERVAL_MS);
}

/**
 * The heartbeats asked on the open socket, and the hub's answers to them
 * heard: it answers each ask with one, in order (hub server.ts), so the
 * `n`th answer is the answer to the `n`th ask.
 */
let beatsAsked = 0;
let beatsAnswered = 0;

/**
 * Asks the hub, now, whether `socket` is alive; dropped as dead when nothing
 * comes within the deadline. Returns the ask's number on this socket, or
 * null when it was not asked (the socket is not the open one).
 */
function beat(socket: WebSocket): number | null {
  if (socket !== hubHeld.socket || socket.readyState !== WebSocket.OPEN) {
    return null;
  }
  const asked = Date.now();
  beatsAsked += 1;
  clientLine(socket).send({ type: "heartbeat" } satisfies StreamHeartbeat);
  clearTimeout(heartbeatDeadline);
  heartbeatDeadline = setTimeout(() => {
    if (lastHeard >= asked || socket !== hubHeld.socket) {
      return;
    }
    console.warn(
      `[cawco] hub socket: nothing heard ${Date.now() - asked} ms after a heartbeat; reconnecting`
    );
    dropDeadSocket(socket);
  }, HEARTBEAT_DEADLINE_MS);
  return beatsAsked;
}

/** The hub answered a heartbeat: the socket the page came back to is proved once it answers the ask made since. */
function heardBeat(): void {
  beatsAnswered += 1;
  const proof = awayHeld?.proofAsk ?? null;
  if (
    proof !== null &&
    awayHeld?.socket === hubHeld.socket &&
    beatsAnswered >= proof
  ) {
    awayHeld = null;
  }
}

/**
 * Closes a socket the heartbeat found dead, and goes on at once as for any
 * close. Its own `close` event is not waited for: the closing handshake needs
 * an answer from the peer that went silent, and a browser waits for it far
 * longer than the reader should.
 */
function dropDeadSocket(socket: WebSocket): void {
  socket.onclose = null;
  socket.onmessage = null;
  socket.onerror = null;
  socket.close(4000, "heartbeat unanswered");
  socketClosed();
}

/**
 * What routes call on mount: the socket is app-scoped, not page-scoped.
 *
 * The dashboard served as a workspace's preview (or embedded from one) dials
 * it too, on its preview origin: the hub relays it to the machine's
 * listener, that to the workspace's dev server, and its `/ws` proxy to the
 * hub it names (vite.config.ts `CAWCO_DEV_HUB_URL`), so the page draws that
 * hub's records. Its handshake holds the browser's one-at-a-time lock per
 * address (RFC 6455 §4.1.2) for the hub's own answer alone, never the dev
 * server's: the preview proxy answers 101 before it dials onward (preview
 * proxy.ts `upgradePreview`, `previewWebSocket.open`), and 503 at
 * once while the preview isn't up (`notUpYet`). A dev server with no hub
 * closes it, and the retries back off as any refused socket's do.
 */
export function openHub(): void {
  hubHeld.asked = true;
  const { socket } = hubHeld;
  if (
    claimed &&
    socket &&
    (socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  // A socket another instance of this module opened is replaced, not
  // adopted: its board snapshot went to that instance's state, and this one's
  // board comes only from a snapshot on a socket of its own (`refresh`).
  // A navigation is a fresh user intent — earlier exhausted retries don't apply.
  hubHeld.reconnectAttempts = 0;
  connect();
}

/** A page put away draws no frames: what waits is taken at once, and so is everything after, until it is shown again. */
function takeWhenHidden(): void {
  if (document.hidden) {
    takeHeld();
  }
}

/**
 * The moments worth more than the backoff schedule and the heartbeat's
 * clock: the page shown again (`visibilitychange`), brought back from the
 * back/forward cache (`pageshow` with `persisted`) or resumed after the
 * browser froze it (`resume`), the machine's network back (`online`), the
 * window focused. Each means the person is looking, and what the socket
 * last said may be stale. Only for a document that asked for the hub
 * (`openHub`).
 *
 * A socket that is closed or closing is replaced now, its backoff waived.
 * One that reads open is proved now ({@link proveOpen}), never left to the
 * next heartbeat: a page the phone suspended ran none of its timers while
 * it was away, and a Home Screen app on iOS came back to a socket the
 * system had let go that still read open, the person reading the page from
 * before it until a heartbeat counted its deadline from the resume (owner's
 * report, 2026-12-11).
 */
function wake(): void {
  if (!hubHeld.asked || document.visibilityState === "hidden") {
    return;
  }
  const { socket } = hubHeld;
  if (socket?.readyState === WebSocket.OPEN) {
    proveOpen(socket);
    return;
  }
  reconnectNow();
}

/**
 * The socket the page held as it went away (hidden), or that a wake found
 * open and asked the hub on ({@link proveOpen}), until the hub answers an
 * ask made since the page came back (`proofAsk`, the ask's number on the
 * socket; null until the wake asks). Anything else heard on it proves
 * nothing: a phone hands a resumed page what reached the socket before it
 * was suspended, and then its close. Closed before that answer, it is the
 * time away that closed it, not the hub: a phone lets a suspended page's
 * connection go, and the page hears of it only once it runs again, before
 * or after it is shown. Its reconnect goes at once and quietly
 * ({@link socketClosed}), with no HTTP read before it and no connection
 * said lost; the backoff and the conversation's wave are for a hub that
 * refused or dropped a socket that was proved alive, or that is still out
 * of reach at the outage's deadline.
 */
let awayHeld: { proofAsk: number | null; socket: WebSocket } | null = null;

/** The page went to the background: the socket it holds is the time away's until the hub answers again. */
function wentAway(): void {
  if (document.visibilityState !== "hidden" || !hubHeld.socket) {
    return;
  }
  clearTimeout(wakeProof);
  awayHeld = { socket: hubHeld.socket, proofAsk: null };
}

/**
 * A socket that reads open, proved now. Silent past the heartbeat's whole
 * course (an ask every {@link HEARTBEAT_INTERVAL_MS}, the drop
 * {@link HEARTBEAT_DEADLINE_MS} after it with nothing heard), it is dead by
 * the heartbeat's own rule, which the page could not run while it was
 * suspended: it is replaced at once, and the hub sends only what moved since
 * the board this page holds (`BOARD_HELD_PARAM`). Heard from within that, the
 * hub is asked now, and a socket with no answer {@link WAKE_PROOF_MS} later
 * is replaced: a short suspension can lose a connection as well as a long
 * one. One ask stands at a time: the wakes a return fires together
 * (`visibilitychange`, `focus`, `pageshow`) share it.
 */
function proveOpen(socket: WebSocket): void {
  const silent = Date.now() - lastHeard;
  if (silent > HEARTBEAT_INTERVAL_MS + HEARTBEAT_DEADLINE_MS) {
    replaceSocket(
      `nothing heard for ${silent} ms when the page came back; reconnecting`
    );
    return;
  }
  if (awayHeld?.socket === socket && awayHeld.proofAsk !== null) {
    return;
  }
  awayHeld = { socket, proofAsk: beat(socket) };
  clearTimeout(wakeProof);
  wakeProof = setTimeout(() => {
    if (awayHeld?.socket === socket && socket === hubHeld.socket) {
      replaceSocket(
        `no answer ${WAKE_PROOF_MS} ms after the page came back; reconnecting`
      );
    }
  }, WAKE_PROOF_MS);
}

/** The deadline of the ask a wake made ({@link proveOpen}). */
let wakeProof: ReturnType<typeof setTimeout> | undefined;

/**
 * A socket a wake could not prove, replaced now: torn down quietly (no
 * close is told, so the conversation says no connection lost) and a new one
 * opened, the hub sending what moved since the board this page holds. The
 * outage's deadline runs from now, as from a close: a replacement that does
 * not reach the hub by then is said unreachable.
 */
function replaceSocket(why: string): void {
  console.info(`[cawco] hub socket: ${why}`);
  awayHeld = null;
  hubHeld.reconnectAttempts = 0;
  connectionState.retryAt = null;
  connectionState.outageAt ??= Date.now() + OUTAGE_GRACE;
  connect();
}

/**
 * The socket's upkeep in this document, which importing the module never
 * starts: the take's channel, the presses that hold a take back a frame, the
 * hidden page's take at once, the wake listeners that prove or replace the
 * socket ({@link wake}), and the
 * hold a module reload hands on (`globalThis.__cawcoHub`). The app
 * starts it once before it opens the hub (start.ts `startApp`); a document
 * that never starts it (a component canvas, a worker) still takes what a
 * socket reads, at once rather than paced. Returns its stop.
 */
export function startSocket(): () => void {
  // Kept on past the stop: a module reload's next instance takes it up.
  globalThis.__cawcoHub = hubHeld;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    // A press that came in after the take was posted runs before it, and
    // its frame is drawn before the take: it waits for the next frame.
    if (
      pressedAt > taking.postedAt &&
      !document.hidden &&
      performance.now() - taking.askedAt < PRESS_HOLD_MS
    ) {
      takeAfterFrame();
      return;
    }
    takeHeld();
  };
  takeChannel = channel;
  const pressed = () => {
    pressedAt = performance.now();
  };
  const offs = [
    on(window, "pointerdown", pressed, { capture: true, passive: true }),
    on(window, "keydown", pressed, { capture: true, passive: true }),
    on(document, "visibilitychange", takeWhenHidden),
    on(document, "visibilitychange", wentAway),
    on(window, "online", wake),
    on(window, "focus", wake),
    on(document, "visibilitychange", wake),
    on(document, "resume", wake),
    on(window, "pageshow", (event) => {
      if (event.persisted) {
        wake();
      }
    }),
  ];
  return () => {
    for (const off of offs) {
      off();
    }
    if (takeChannel === channel) {
      takeChannel = null;
    }
    channel.port1.close();
  };
}

/**
 * Resolves once the hub is reached (its board on the socket read,
 * `hubReached`), connecting it if needed: what {@link machineConnected} reads
 * is this hub's word from then on. A hub not reached in time throws saying
 * so: the machine was never asked.
 */
export async function waitForHub(timeoutMs = 5000): Promise<void> {
  openHub();
  const reached = () => connectionState.status === "connected";
  if (reached()) {
    return;
  }
  const opened = await readWithin(
    timeoutMs,
    (signal) =>
      new Promise<void>((resolve) => {
        const poll = () => {
          if (reached()) {
            resolve();
          } else if (!signal.aborted) {
            setTimeout(poll, 100);
          }
        };
        poll();
      })
  );
  switch (opened.kind) {
    case "answered":
      return;
    case "unanswered":
      throw new Error(
        `Could not reach the hub within ${secondsOf(opened.after)} s. Check that it is running, then try again.`
      );
    default:
      unhandled("read", opened);
  }
}

/** A start's or a stop's answer: nothing is read of it but that it came. */
export const answered = (): void => undefined;

/**
 * Sends something the agent answers by `requestId`, and waits for that
 * answer, read by `readAnswer` (a control's by its reply's schema,
 * control.ts `askMachine`; a start's or a stop's taken as done). The hub
 * answers every request it forwards: the machine's answer, or, once its
 * beats stopped naming the request, that none came (`unanswered`, which
 * every caller says as such, {@link didntAnswer}). A refusal rejects in the
 * machine's words, and so does an answer `readAnswer` throws on; the
 * socket's close rejects what it still waits on.
 */
export function ask<T>(
  requestId: string,
  dispatch: () => void,
  readAnswer: (result: unknown, leftOut?: LeftOut) => T
): Promise<Bounded<T>> {
  return new Promise<Bounded<T>>((resolve, reject) => {
    inflight.set(requestId, {
      resolve: (result, leftOut) => {
        try {
          resolve({ kind: "answered", value: readAnswer(result, leftOut) });
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      },
      lapse: (missed) => resolve({ kind: "unanswered", ...missed }),
      reject,
    });
    try {
      dispatch();
    } catch (error) {
      inflight.delete(requestId);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/**
 * A start the hub refused because no permission mode is named for it (a
 * revive or a rewind of a row with none, and none chosen for its harness on
 * its machine; core `ModeAsk`). Not words for the person: the page asks for
 * a mode where they acted (transcript/ModePick), starts the session again on
 * it ({@link relaunchSession}), and does what was asked.
 */
export class ModeUnchosen extends Error {
  readonly ask: ModeAsk;
  constructor(wanted: ModeAsk) {
    super("No permission mode is named for this session.");
    this.name = "ModeUnchosen";
    this.ask = wanted;
  }
}

/** A `listSessions` answer's harnesses it left out: not answered in time, or their listing threw. */
export interface LeftOut {
  failed: HarnessFailed[];
  unanswered: HarnessUnanswered[];
}

/** The connection as its readers see it: its state, what to say of the hub, and the retry. */
export const connectionStore = {
  get status() {
    return connectionState.status;
  },
  /** {@link HubState} — the socket's state as something worth saying out loud. */
  get hub(): HubState {
    if (connectionState.status === "connected") {
      return "connected";
    }
    return connectionState.outageAt !== null && !ahead(connectionState.outageAt)
      ? "unreachable"
      : "connecting";
  },
  /**
   * The update the hub said it restarts for, while its deadline is ahead:
   * the build it goes to (null when unnamed) and when it is back by. Null
   * otherwise: no update, the hub back, or the deadline passed (then the
   * hub is unreachable like any other).
   */
  get restart(): { until: number; version: string | null } | null {
    return connectionState.restart && ahead(connectionState.restart.until)
      ? connectionState.restart
      : null;
  },
  /**
   * Whether the last attempt to reach the hub came back empty-handed. What
   * separates "still connecting, on a cold load" from "cannot be reached" —
   * the banner is only ever true of the second.
   */
  get connectFailed() {
    return connectionState.failed;
  },
  get retryAt() {
    return connectionState.retryAt;
  },
  /** This page was built for an older wire than the hub's and has stopped reading it: the connection band says so, and the update toast takes it to the new build. */
  get olderWire(): boolean {
    return connectionState.older;
  },
};
