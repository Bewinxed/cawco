/**
 * The dashboard's one socket to the hub: connecting and reconnecting with
 * backoff, the heartbeat that drops a dead one, the frame-paced take loop,
 * the control calls awaiting answers on it, and what a module reload hands
 * on. The stores are wired to it ({@link wireHub}): what each does as the
 * hub is reached, as the socket closes or is torn down, and what takes the
 * messages it reads.
 */

import { backoffWait } from "@cawco/core/backoff";
import { type Bounded, QUIET_MS, readWithin } from "@cawco/core/bounded";
import { detach } from "@cawco/core/detach";
import type { ClientEnvelope } from "@cawco/core/envelopes";
import type { HarnessFailed, HarnessUnanswered } from "@cawco/core/frames";
import { isRecord } from "@cawco/core/is-record";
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
import { shellWords } from "@cawco/core/words/shell";
import { flushSync } from "svelte";
import { on } from "svelte/events";
import { WAKE_PROOF_MS, WS_RECONNECTS } from "#lib/config.js";
import { hubWire } from "#lib/platform/hub-wire.svelte.js";
import { socketProtocols } from "#lib/platform/page-key.js";
import {
  awaitNewerBuild,
  newerBuild,
} from "#lib/platform/served-build.svelte.js";
import { mustPair, readAuth } from "../hub-auth.svelte";
import { ahead } from "../stores/clock.svelte";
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
const inflight = new Map<string, Waiter>();

/** What a module reload hands its next instance: the socket and its schedule, so a reload never leaves an orphan. */
interface HubHeld {
  /** This document asked for the hub (`openHub`): only then does a wake reconnect. */
  asked: boolean;
  disposing: boolean;
  reconnectAttempts: number;
  reconnectTimeout: ReturnType<typeof setTimeout> | null;
  socket: WebSocket | null;
}

/**
 * What the module before handed on, else a fresh hold. {@link startSocket}
 * puts it in the module's hot data (Vite's `import.meta.hot.data`, kept
 * across a module's reloads), so a module reload in a started app finds
 * it; a document that never starts the socket hands nothing on.
 */
const hubHeld: HubHeld = (import.meta.hot?.data.hub as HubHeld | undefined) ?? {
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
  /**
   * The page shown again after it was away, its socket reading open and its
   * proof just asked (`wake`): the stores catch up over HTTP beside it.
   */
  onReturn: readonly (() => void)[];
  /** The socket is torn down: a new one replaces it, or the module reloads. */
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
  onReturn: [],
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

/**
 * THE ONE DOOR OUT TO THE HUB. Sends `message`, or says why nothing was sent;
 * null once it went. The socket shut is one reason. The other is a page older
 * than the hub ({@link olderThanHub}): the hub would act on what it sends,
 * and the page would never read the answer, so an Approve that had landed
 * read "The hub never acknowledged that." and invited a second one
 * (2026-12-26). Nothing goes on such a page's socket: a message written on it
 * waits, kept past the reload that updates the page, and goes from the page
 * after (stream.ts `resumePendingSends`, commands `resumeKeptSends`); anything
 * else is refused in these words. What a person cannot wait to do from it (a
 * stop, an answer) is no message here: it is a web request, answered on
 * itself (row-acts `endSession`, commands `wayOf`).
 */
export function sendToHub(
  message: Parameters<ReturnType<typeof clientLine>["send"]>[0]
): string | null {
  const { socket } = hubHeld;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return NOT_CONNECTED;
  }
  if (connectionState.older) {
    return shellWords.staleRefused;
  }
  clientLine(socket).send(message);
  return null;
}
const NOT_CONNECTED =
  "Not connected to the hub. Check that it is running, then try again.";

/** Every store reads the hub again: after an act that moved what they hold. */
export function rereadHub(): Promise<boolean> {
  return wiring.reread();
}

/**
 * Runs what hangs off the connection (a store's step, a message's take) so
 * that a throw in it ends nothing but itself: it is said as the page's
 * uncaught error, as it was, and the link goes on. A throw as the socket
 * closed used to end the close before its retry was set, and a page in
 * front, which nothing wakes, then never tried the hub again.
 */
function aside(run: () => void): void {
  try {
    run();
  } catch (error) {
    globalThis.reportError(error);
  }
}

function teardown(): void {
  for (const step of wiring.onTeardown) {
    aside(step);
  }
  stopHeartbeat();
  clearTimeout(attemptDeadline);
  if (hubHeld.reconnectTimeout) {
    clearTimeout(hubHeld.reconnectTimeout);
    hubHeld.reconnectTimeout = null;
  }
  const { socket } = hubHeld;
  if (!socket) {
    return;
  }
  // Null the handlers first, or the close fires a reconnect we just cancelled.
  socket.onopen = null;
  socket.onclose = null;
  socket.onmessage = null;
  socket.onerror = null;
  socket.close();
  hubHeld.socket = null;
  // Nor is anything it said taken from here on: the board of a socket given
  // up would read as the next one's, and the hub as reached.
  clientLine(socket).listen(() => undefined);
  heldMessages.length = 0;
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
  const refused = sendToHub(envelope);
  if (refused !== null) {
    throw new Error(refused);
  }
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
 * evidence worth more than the schedule. Only a socket the hub was reached
 * on is kept: an attempt still out is replaced ({@link wake} leaves one just
 * begun to its answer).
 */
export function reconnectNow(): void {
  if (reached()) {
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
  const socket = new WebSocket(
    announcingParts(`${hubSocketUrl()}?${query}`),
    socketProtocols()
  );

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

/**
 * Whether what goes out on the open socket is heard: no wake's ask on it
 * waits for the hub's answer ({@link proveOpen}). A phone hands a page back
 * a socket it let go that still reads open, and a subscribe sent on it is
 * answered by nothing.
 */
export function socketProven(): boolean {
  return proving === null;
}

/**
 * The socket the hub was last reached on ({@link hubReached}). Its end, by
 * either side, by an error or dropped as dead, is a connection lost, which
 * the next attempt answers for (`socketClosed`): a phone lets a suspended
 * page's sockets go, and the page hears of it, error and close, only once
 * it runs again.
 */
let reachedOn: WebSocket | null = null;

/** Whether the hub is reached on the socket now open: its board was read on it. */
const reached = (): boolean =>
  hubHeld.socket?.readyState === WebSocket.OPEN && hubHeld.socket === reachedOn;

/**
 * An attempt's deadline: it is let go once {@link QUIET_MS} pass with
 * nothing heard on it, its handshake's answer and each frame of the board a
 * sign of life ({@link attemptAlive}). No browser bounds one usefully: a
 * handshake nobody answers (a machine that slept as it went out, a route
 * that dropped) is held four minutes by Chromium, and one the hub took but
 * owes a board on is open for good. The attempt is what the page waits on,
 * so nothing else retried meanwhile, and the page sat cut off from a hub
 * that was there until it was reloaded (2026-12-17).
 */
let attemptDeadline: ReturnType<typeof setTimeout> | undefined;

/** The attempt out on `socket` gave a sign of life, or just began: its deadline runs from now. */
function attemptAlive(socket: WebSocket): void {
  clearTimeout(attemptDeadline);
  attemptDeadline = setTimeout(() => {
    if (socket === hubHeld.socket && !reached()) {
      dropDeadSocket(
        socket,
        `an attempt heard nothing for ${QUIET_MS} ms; trying again`
      );
    }
  }, QUIET_MS);
}

/** The hub answered on the socket `connect` opened: everything a connection is owed. */
function hubReached(): void {
  reachedOn = hubHeld.socket;
  clearTimeout(attemptDeadline);
  if (hubHeld.socket) {
    startHeartbeat(hubHeld.socket);
  }
  connectionState.status = "connected";
  connectionState.retryAt = null;
  connectionState.failed = false;
  connectionState.outageAt = null;
  connectionState.restart = null;
  hubHeld.reconnectAttempts = 0;
  connections += 1;
  for (const step of wiring.onConnect) {
    aside(step);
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
 * sends nothing on it ({@link sendToHub}), and takes the new build as any
 * page does: by itself once the person's hand rests, or by Update now, in
 * what says it is out of date (updates/update-toast.svelte.ts). It asks which build the
 * dashboard runs until it serves another (`awaitNewerBuild`), as the hub may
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
  hubWire.hear(board.protocol);
  connectionState.older = board.protocol > WIRE_PROTOCOL;
  if (connectionState.older && newerBuild() === null) {
    awaitNewerBuild(() => connectionState.older);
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
  // Until the hub is reached the attempt's deadline watches the socket, and
  // from then on the heartbeat does (`hubReached`): a hub that answers
  // heartbeats on a socket it never sent its board would read as alive.
  const heard = () => {
    lastHeard = Date.now();
    if (socket !== reachedOn) {
      attemptAlive(socket);
    }
  };
  heard();
  socket.onopen = heard;
  socket.onmessage = (event) => {
    heard();
    line.receive(String(event.data));
  };
  line.listen(holdMessage);
  socket.onclose = socketClosed;

  socket.onerror = () => {
    // Always followed by `onclose`, which schedules the retry. Only an
    // attempt that never reached the hub failed; the error of a socket that
    // did is its end, which the close says (`socketClosed`).
    if (socket === reachedOn) {
      return;
    }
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
    aside(() => takeMessage(message));
  }
  aside(flushSync);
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
  const closed = hubHeld.socket;
  // A socket the hub was reached on, ended: the connection was lost, and
  // nothing has failed yet. The page tries the hub again, and says it lost
  // (pane-said.svelte.ts) only once an attempt fails or the outage's
  // deadline below passes with the hub still away. A phone lets a suspended
  // page's sockets go and the page hears it as the page runs again: said as
  // a failure, every return to the Home Screen app drew "Connection lost",
  // then "Connected", over a hub that never left (2026-12-15).
  const lost = closed !== null && closed === reachedOn;
  proving = null;
  clearTimeout(wakeProof);
  // What the socket said before it closed is taken before its close is.
  takeHeld();
  stopHeartbeat();
  clearTimeout(attemptDeadline);
  connectionState.status = "disconnected";
  if (!lost) {
    connectionState.failed = true;
  }
  // An announced update is the hub on its way back until its deadline.
  connectionState.outageAt ??=
    connectionState.restart && connectionState.restart.until > Date.now()
      ? connectionState.restart.until
      : Date.now() + OUTAGE_GRACE;
  abandonInflight("The connection to the hub dropped before that finished.");
  for (const step of wiring.onClose) {
    aside(step);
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
  // A lost connection is tried again at once: the hub answered on it, so
  // the next attempt is the one that says whether it is still there.
  if (lost) {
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
    dropDeadSocket(
      socket,
      `nothing heard ${Date.now() - asked} ms after a heartbeat; reconnecting`
    );
  }, HEARTBEAT_DEADLINE_MS);
  return beatsAsked;
}

/** The hub answered a heartbeat: a socket a wake asked on is proved once it answers that ask ({@link proving}). */
function heardBeat(): void {
  beatsAnswered += 1;
  if (proving?.socket === hubHeld.socket && beatsAnswered >= proving.ask) {
    proving = null;
    clearTimeout(wakeProof);
  }
}

/**
 * Closes a socket its heartbeat or its attempt's deadline found dead, saying
 * `why`, and goes on at once as for any close. Its own `close` event is not
 * waited for: the closing handshake needs an answer from the peer that went
 * silent, and a browser waits for it far longer than the reader should.
 */
function dropDeadSocket(socket: WebSocket, why: string): void {
  console.warn(`[cawco] hub socket: ${why}`);
  socket.onopen = null;
  socket.onclose = null;
  socket.onmessage = null;
  socket.onerror = null;
  socket.close(4000, "nothing heard");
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

/**
 * The page's time away, while it is put away: a tick each second it still
 * runs. A page the system suspends runs none (a phone's backgrounded app, a
 * machine asleep), and its socket may have been let go while it still reads
 * open; a desk's background tab runs them, throttled, on a socket the
 * browser kept. Null while the page is shown.
 */
let away: {
  since: number;
  ticks: number;
  timer: ReturnType<typeof setInterval>;
} | null = null;

/** Ticks missed while away past which the page was suspended: iOS runs a backgrounded page a few seconds before it stops it. */
const SUSPENDED_MISSED_MS = 3000;

/** A page put away draws no frames: what waits is taken at once, and so is everything after, until it is shown again. */
function takeWhenHidden(): void {
  if (document.hidden) {
    if (!away) {
      const held = {
        since: Date.now(),
        ticks: 0,
        timer: setInterval(() => {
          held.ticks += 1;
        }, 1000),
      };
      away = held;
    }
    takeHeld();
  }
}

/** Whether the page was suspended while away: back, its time away held more than {@link SUSPENDED_MISSED_MS} of ticks it never ran. Ends the time away. */
function suspendedAway(): boolean {
  if (!away) {
    return false;
  }
  const { since, ticks, timer } = away;
  clearInterval(timer);
  away = null;
  return Date.now() - since - ticks * 1000 > SUSPENDED_MISSED_MS;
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
 * A socket that is closed or closing is replaced now, its backoff waived,
 * and so is an attempt that has heard nothing for
 * {@link HEARTBEAT_DEADLINE_MS}: one that went out before the machine slept
 * is dead, while one just begun is left to its answer. One the hub was
 * reached on that reads open is proved now ({@link proveOpen}), never left
 * to the next heartbeat: a page the phone suspended ran none of its timers
 * while it was away, and a Home Screen app on iOS came back to a socket the
 * system had let go that still read open, the person reading the page from
 * before it until a heartbeat counted its deadline from the resume (owner's
 * report, 2026-12-11).
 */
function wake(): void {
  if (!hubHeld.asked || document.visibilityState === "hidden") {
    return;
  }
  const suspended = suspendedAway();
  const { socket } = hubHeld;
  if (socket && reached()) {
    proveOpen(socket);
    // Back from a suspension on a socket not proved yet: what moved
    // meanwhile is read now rather than after the proof, which on a socket
    // the phone let go waits out its whole deadline (`onReturn`). A desk's
    // background tab kept its socket and reads nothing of its own.
    if (suspended && proving?.socket === socket) {
      for (const step of wiring.onReturn) {
        aside(step);
      }
    }
    return;
  }
  const trying =
    socket?.readyState === WebSocket.CONNECTING ||
    socket?.readyState === WebSocket.OPEN;
  if (trying && Date.now() - lastHeard < HEARTBEAT_DEADLINE_MS) {
    return;
  }
  reconnectNow();
}

/**
 * The socket a wake found open and asked the hub on ({@link proveOpen}),
 * and the ask's number on it, until the hub answers that ask. Anything else
 * heard on it proves nothing: a phone hands a resumed page what reached the
 * socket before it was suspended, and only then its close, or nothing at
 * all for a connection it let go without one.
 */
let proving: { ask: number; socket: WebSocket } | null = null;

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
  if (proving?.socket === socket) {
    return;
  }
  const asked = beat(socket);
  if (asked === null) {
    return;
  }
  proving = { socket, ask: asked };
  clearTimeout(wakeProof);
  wakeProof = setTimeout(() => {
    if (proving?.socket === socket && socket === hubHeld.socket) {
      replaceSocket(
        `no answer ${WAKE_PROOF_MS} ms after the page came back; reconnecting`
      );
    }
  }, WAKE_PROOF_MS);
}

/** The deadline of the ask a wake made ({@link proveOpen}). */
let wakeProof: ReturnType<typeof setTimeout> | undefined;

/**
 * A socket a wake could not prove, replaced now: torn down with no lost
 * connection said (the conversation says none was lost) and a new one
 * opened, the hub sending what moved since the board this page holds. What
 * went with the dead socket goes as at any close (`onClose`): the sessions
 * it followed, each resumed from its place on the new one, the commands it
 * owed an answer, the fleet fetches it carried. The outage's deadline runs
 * from now, as from a close: a replacement that does not reach the hub by
 * then is said unreachable.
 */
function replaceSocket(why: string): void {
  console.info(`[cawco] hub socket: ${why}`);
  proving = null;
  hubHeld.reconnectAttempts = 0;
  connectionState.retryAt = null;
  connectionState.outageAt ??= Date.now() + OUTAGE_GRACE;
  for (const step of wiring.onClose) {
    aside(step);
  }
  connect();
}

/**
 * The socket's upkeep in this document, which importing the module never
 * starts: the take's channel, the presses that hold a take back a frame, the
 * hidden page's take at once, the wake listeners that prove or replace the
 * socket ({@link wake}), and the
 * hold a module reload hands on (`import.meta.hot.data`). The app
 * starts it once before it opens the hub (start.ts `startApp`); a document
 * that never starts it (a component canvas, a worker) still takes what a
 * socket reads, at once rather than paced. Returns its stop.
 */
export function startSocket(): () => void {
  // Kept on past the stop: a module reload's next instance takes it up.
  if (import.meta.hot) {
    import.meta.hot.data.hub = hubHeld;
  }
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
      // A take posted on it never runs: the next message asks for its own.
      takeAsked = false;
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
  const connected = () => connectionState.status === "connected";
  if (connected()) {
    return;
  }
  const opened = await readWithin(
    timeoutMs,
    (signal) =>
      new Promise<void>((resolve) => {
        const poll = () => {
          if (connected()) {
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

/** The machine's own refusal of a call, in its words: it was asked and it answered, where any other failure says nothing of what was asked about. */
export class MachineRefused extends Error {
  constructor(words: string) {
    super(words);
    this.name = "MachineRefused";
  }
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
  /** This page was built for an older wire than the hub's: it reads nothing more off its socket and sends nothing on it ({@link sendToHub}) until it updates. A conversation says so in its connection row (pane-said.svelte.ts), every other screen in the connection band. */
  get olderWire(): boolean {
    return connectionState.older;
  },
};
