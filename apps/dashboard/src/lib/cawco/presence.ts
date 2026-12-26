/**
 * This tab's presence (`POST /api/presence`): three facts the hub rolls up
 * into whether the person is here (hub notifications.ts `rollup`).
 *
 * - **The chat in front and read** (`active`, `sessionId`): a session in
 *   front while the page is visible and focused. The hub sends no
 *   notification about what landed in a session while some client was
 *   active on it. It goes inactive the moment the tab blurs, hides or
 *   unloads; a blur no longer means the person left.
 * - **The chats on screen** (`showing`): every chat drawn while the page is
 *   visible, focused or not: what says the person is in them. A preview
 *   beside the chat, a second window or another app takes the keyboard while
 *   they read on, and a hidden tab shows nothing.
 * - **The person's input here** (`idleMs`): how long since their last key,
 *   pointer press or move, wheel or touch on this page or a preview frame
 *   in it, or the page shown again, as the page's one input tracker hears
 *   it (reload.svelte.ts `heardInput`); absent until the first since the
 *   page loaded. Input
 *   decides whether the person is here: a tab open and focused with nobody
 *   at it says no input, and they go away once the away clock passes.
 * - **The computer** (`machine`, `deskIdleMs`): Chromium's Idle Detection,
 *   once the person allowed it for this browser (the ask at load,
 *   notify-ask.svelte.ts, or the presence menu) and left it on, says whether this computer is
 *   in use, idle or locked, its threshold the away clock. The hub reads it
 *   as an opted-in machine's desktop: input there keeps the person here
 *   with the tab hidden, a lock makes them away at once.
 * - **A phone or tablet** (`handheld`): a coarse pointer that can't hover,
 *   so what needs the person goes to the phone while this tab is the one
 *   in use, never to a desk tab.
 * - **The reading room** (`room`): what this device is (phone, tablet,
 *   desk, from its pointer and viewport) and, for each chat drawn, the
 *   widths a reply has there (its column, which its words and a block short
 *   of `full` stand in, and the turn's whole width, which a `full` block
 *   takes) and its composer's, as ResizeObservers on them say
 *   ({@link measureRoom}), rounded to {@link ROOM_STEP_PX}. The
 *   hub names the room of the device the person read on last in each turn's
 *   presence line, so an agent places a block in its reply or a page in the
 *   panel by it. A change is said once the widths settle
 *   ({@link ROOM_SETTLE_MS}): a rail drag says its end, not every step.
 *
 * Beside them, `alerts`: this tab may show desktop notifications, so the
 * hub can show what needs the person here instead of buzzing their phone
 * (person.svelte.ts shows them). The tab beats every {@link PRESENCE_BEAT_MS}
 * while it is open, and at once on a change.
 */

import { LET_GO } from "@cawco/core/let-go";
import {
  AWAY_AFTER_DEFAULT_MS,
  type ChatRoom,
  type DeviceForm,
  type MachineState,
  PRESENCE_BEAT_MS,
  type ReadingRoom,
  ROOM_STEP_PX,
} from "@cawco/core/notifications";
import type { Attachment } from "svelte/attachments";
import { frameSize } from "#lib/platform/frame-observer.js";
import { hub } from "#lib/platform/hub.js";
import { hubReached } from "#lib/platform/hub-read.js";
import { newId } from "#lib/platform/id.js";
import { lastInputAt, onInput } from "#lib/platform/reload.svelte.js";
import { store, stored } from "#lib/platform/storage.js";

/** Per tab: sessionStorage outlives a reload and is the tab's own. */
const CLIENT_KEY = "cawco-presence-client";
/**
 * This browser's word on reporting whether the person is at this computer,
 * kept in localStorage: `on` once they said yes (the ask at load, the
 * presence menu), `off` once they said no or turned it off; unset, not
 * asked yet. Idle Detection runs only on `on`: nothing is read before the
 * yes, whatever the browser's permission.
 */
const DESK_KEY = "cawco-desk-report";
/** Idle Detection's least threshold (the spec's 60 s). */
const LEAST_THRESHOLD_MS = 60_000;
/** An input after this long without one is said at once, not on the next beat: the person came back. */
const QUIET_MS = 60_000;
/**
 * How long the room's widths stay still before a change is said: a rail
 * drag or a window's resize says where it ended. Our call: a drag's frames
 * come 16ms apart, and the agent reads the room at its next turn.
 */
const ROOM_SETTLE_MS = 500;
/**
 * The short side of a viewport under which a coarse pointer's device is a
 * phone, else a tablet: Material's compact window class ends at 600dp
 * (m3.material.io/foundations/layout/applying-layout/window-size-classes).
 */
const PHONE_SHORT_SIDE_PX = 600;

/** The browser's IdleDetector, where it has one and the page is a secure context. */
const idleDetectorClass = (): IdleDetectorClass | undefined =>
  typeof window === "undefined" || !window.isSecureContext
    ? undefined
    : window.IdleDetector;

/** The workspace's focused chat, and every chat it draws. */
let front: string | null = null;
let drawn: readonly string[] = [];
/** The project conversation drawn on its page, outside the workspace (SessionPane `docked`). */
let docked: string | null = null;
let listening = false;
/** The last state the hub was told, so only a change (or a beat) posts. */
let told: string | undefined;
/** Idle Detection while it runs, what stops it, and since when it has said idle. */
let detector: IdleDetectorLike | undefined;
let stopDetector: AbortController | undefined;
let idleSince: number | undefined;
/** Idle Detection's threshold: the person's away clock (person.svelte.ts says it). */
let threshold = AWAY_AFTER_DEFAULT_MS;

/** Minted once per page load where no storage keeps the tab's own. */
let mintedHere: string | null = null;

/**
 * This tab's presence id. A send carries it beside the page's own client id
 * (stores/commands.svelte.ts `submitCommand` provenance), so the hub's log ties each
 * send to the presence that said what the tab had in front; a desk alert
 * names the tab it is for by it.
 */
export const presenceClientId = (): string => {
  const kept = stored("session", CLIENT_KEY);
  if (kept) {
    return kept;
  }
  mintedHere ??= newId();
  store("session", CLIENT_KEY, mintedHere);
  return mintedHere;
};

const seen = (): boolean => document.visibilityState === "visible";

/** The chat this tab has in front: the workspace's, else the docked one on its page. */
const inFront = (): string | null => front ?? docked;

const reading = (): boolean =>
  inFront() !== null && seen() && document.hasFocus();

/** Every chat the person can see on this page; none while it is hidden or going. */
const showing = (): string[] =>
  seen() ? [...new Set(docked ? [...drawn, docked] : drawn)] : [];

/** Whether the person can see chat `id` on this page now. */
export const chatShown = (id: string): boolean => showing().includes(id);

/** What Idle Detection says of this computer now; undefined while it doesn't run. */
const machineNow = (): MachineState | undefined => {
  if (!detector) {
    return;
  }
  if (detector.screenState === "locked") {
    return "locked";
  }
  return detector.userState === "idle" ? "idle" : "active";
};

/**
 * How long since the last input anywhere on this computer, as Idle
 * Detection can tell: 0 while it says active (input inside the threshold),
 * the threshold plus the time since it said idle after; undefined while it
 * doesn't run or the screen is locked (the lock says the rest).
 */
const deskIdleNow = (now: number): number | undefined => {
  if (!detector || detector.screenState === "locked") {
    return;
  }
  return detector.userState === "idle" && idleSince !== undefined
    ? now - idleSince + threshold
    : 0;
};

/** How long since the person's last input on this page, ms; undefined before any. */
const idleNow = (now: number): number | undefined => {
  const at = lastInputAt();
  return at === null ? undefined : Math.max(0, now - at);
};

/** A phone or tablet: a coarse pointer that can't hover. */
const handheld = (): boolean =>
  typeof matchMedia !== "undefined" &&
  matchMedia("(pointer: coarse) and (hover: none)").matches;

/** What this device is, from its pointer and its viewport's short side. */
const formNow = (): DeviceForm => {
  if (!handheld()) {
    return "desk";
  }
  return Math.min(window.innerWidth, window.innerHeight) < PHONE_SHORT_SIDE_PX
    ? "phone"
    : "tablet";
};

/**
 * A box the room is read from: an empty reply frame in a chat's transcript
 * (`measure`, a reply's column as the CSS resolves it), the transcript's
 * list (`full`, the turn's whole width), or the composer writing to it.
 */
interface RoomBox {
  readonly chat: () => string;
  readonly part: "measure" | "full" | "composer";
  /** Its width, CSS px; 0 until a frame has laid it out. */
  px: number;
}

const roomBoxes = new Set<RoomBox>();
let roomTimer: ReturnType<typeof setTimeout> | undefined;

/** A width as the room says it: to {@link ROOM_STEP_PX}. */
const stepped = (px: number): number =>
  Math.round(px / ROOM_STEP_PX) * ROOM_STEP_PX;

/** The widest box of `part` drawn for `chat`, stepped; undefined while none is laid out. */
const widthOf = (part: RoomBox["part"], chat: string): number | undefined => {
  let widest = 0;
  for (const box of roomBoxes) {
    if (box.part === part && box.chat() === chat) {
      widest = Math.max(widest, box.px);
    }
  }
  return widest > 0 ? stepped(widest) : undefined;
};

/**
 * The room the person reads in on this page: the device's form and each
 * chat it draws, hidden or not, with its widths, the chat in front first.
 * A chat whose transcript is not laid out yet is left out.
 */
const roomNow = (): ReadingRoom & { chats: ChatRoom[] } => {
  const first = inFront();
  const chats = [
    ...new Set([
      ...(first ? [first] : []),
      ...drawn,
      ...(docked ? [docked] : []),
    ]),
  ].flatMap((sessionId): ChatRoom[] => {
    const measurePx = widthOf("measure", sessionId);
    const fullPx = widthOf("full", sessionId);
    if (measurePx === undefined || fullPx === undefined) {
      return [];
    }
    const composerPx = widthOf("composer", sessionId);
    return [
      {
        sessionId,
        measurePx,
        fullPx,
        ...(composerPx === undefined ? {} : { composerPx }),
      },
    ];
  });
  return { form: formNow(), chats };
};

/** The room moved: said once the widths settle ({@link ROOM_SETTLE_MS}), when it changed; nothing on a page that beats none. */
const roomMoved = (): void => {
  if (!listening) {
    return;
  }
  clearTimeout(roomTimer);
  roomTimer = setTimeout(() => report(), ROOM_SETTLE_MS);
};

/**
 * A box the room is read from, as an attachment ({@link RoomBox}), `chat`
 * naming the chat it is for now. Its width is read by
 * the dashboard's one size observer (`frameSize`), and let go of as it
 * leaves.
 */
export function measureRoom(
  part: RoomBox["part"],
  chat: () => string
): Attachment<HTMLElement> {
  return (node) => {
    const box: RoomBox = { part, chat, px: 0 };
    roomBoxes.add(box);
    const stop = frameSize(
      (element: HTMLElement) => element.clientWidth,
      (px) => {
        if (px !== box.px) {
          box.px = px;
          roomMoved();
        }
      }
    )(node);
    return () => {
      stop?.();
      roomBoxes.delete(box);
      roomMoved();
    };
  };
}

/**
 * Sends a beat. `keepalive` lets it outlive the page, so the one a closing
 * page sends still goes (Fetch: a keepalive request is not cancelled with
 * its fetch group), as a beacon would.
 */
const post = (beat: Parameters<typeof hub.api.presence.post>[0]): void => {
  hubReached(hub.api.presence.post(beat, { fetch: { keepalive: true } })).catch(
    (error: unknown) => {
      // The next change or beat says it again.
      console.warn("[cawco] presence not sent:", error);
    }
  );
};

/** Tells the hub this tab's state when it changed, or on a beat. */
const report = (beat = false, leaving = false): void => {
  const now = Date.now();
  const active = !leaving && reading();
  const machine = machineNow();
  // A tab going away shows nothing more: it is never the desk tab again.
  const alerts = !leaving && notificationsAllowed();
  const sessionId = inFront();
  const chats = leaving ? [] : showing();
  const room = roomNow();
  const state = `${sessionId}|${active}|${chats.join()}|${machine}|${alerts}|${JSON.stringify(room)}`;
  if (beat || state !== told) {
    told = state;
    const idleMs = idleNow(now);
    const deskIdleMs = deskIdleNow(now);
    post({
      clientId: presenceClientId(),
      client: "web",
      sessionId,
      active,
      showing: chats,
      alerts,
      handheld: handheld(),
      ...(idleMs === undefined ? {} : { idleMs }),
      ...(deskIdleMs === undefined ? {} : { deskIdleMs }),
      ...(machine ? { machine } : {}),
      room,
      // Beats can land out of order; the hub keeps the newest said.
      saidAt: now,
    });
  }
};

/**
 * This browser's notification permission, as last read: "unsupported" with
 * no Notification API or outside a secure context, else "default" until the
 * first read lands; a change is told to the hub once the tab beats. Read through the Permissions API, whose `query` answers
 * asynchronously and whose status says each change (`change`), and never
 * through `Notification.permission`: a synchronous read Chromium answers
 * with a blocking IPC to the browser process (blink `NotificationManager::
 * GetPermissionStatus`, a `[Sync]` mojo call), which held a desk tab's main
 * thread for 484 ms when the browser was busy (trace of 2026-12-04, the
 * presence report's settle timer).
 */
let notifyPermission: NotificationPermission | "unsupported" =
  typeof Notification === "undefined" ||
  typeof window === "undefined" ||
  !window.isSecureContext
    ? "unsupported"
    : "default";
let notifyRead: Promise<void> | undefined;

/** A permission state as Notification names it: the Permissions API says "prompt" where it says "default". */
const asNotify = (state: PermissionState): NotificationPermission =>
  state === "prompt" ? "default" : state;

/**
 * Reads the notification permission once, then keeps it as each change is
 * said. A browser with no Permissions
 * API for notifications reads `Notification.permission` this once.
 */
const readNotifyPermission = (): Promise<void> => {
  notifyRead ??= (async () => {
    if (notifyPermission === "unsupported") {
      return;
    }
    try {
      const status = await navigator.permissions.query({
        name: "notifications",
      });
      notifyPermission = asNotify(status.state);
      status.addEventListener("change", () => {
        notifyPermission = asNotify(status.state);
        if (listening) {
          report();
        }
      });
    } catch {
      notifyPermission = Notification.permission;
    }
    if (listening) {
      report();
    }
  })();
  return notifyRead;
};

/** This browser's notification permission as last read (`readNotifyPermission`), with no read of its own. */
export const notifyPermissionNow = (): NotificationPermission | "unsupported" =>
  notifyPermission;

/** This browser may show desktop notifications. */
const notificationsAllowed = (): boolean => notifyPermission === "granted";

/** An input on the page: said at once when it is the first since the load, or ends a quiet stretch. */
const touched = (at: number, before: number | null): void => {
  if (before === null || at - before > QUIET_MS) {
    report(true);
  }
};

const listen = (): void => {
  if (listening) {
    return;
  }
  listening = true;
  const changed = () => report();
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("pageshow", changed);
  window.addEventListener("pagehide", () => report(false, true));
  // A phone turned, a window resized across the phone's line: the form.
  window.addEventListener("resize", roomMoved);
  onInput(touched);
  setInterval(() => report(true), PRESENCE_BEAT_MS);
  readNotifyPermission().catch(() => undefined);
  // Idle Detection runs again on every load once it is allowed.
  detectIdle().catch(() => undefined);
};

/** The workspace: the chat focused in this tab and every chat it draws, or nothing while another page stands. */
export function presenceWorkspace(
  focused: string | null,
  chats: readonly string[]
): void {
  listen();
  front = focused;
  drawn = chats;
  report();
}

/** A project's conversation drawn on its page, while the answered call stands undone. */
export function presenceDocked(sessionId: string): () => void {
  listen();
  docked = sessionId;
  report();
  return () => {
    docked = null;
    report();
  };
}

/** The link to the hub came back: it hears this tab again now, not on the next beat. */
export function presenceAgain(): void {
  if (listening) {
    report(true);
  }
}

/** Starts this tab's beats, whatever is in front: the dashboard's layout, once. */
export function startPresence(): void {
  listen();
  report();
}

/**
 * Whose site settings the person changes a blocked permission in: Chromium's
 * and Firefox's sit behind the icon left of the address, Safari's in its
 * Settings › Websites. Chromium is told by `navigator.userAgentData`, which
 * only Chromium has.
 */
type SettingsPlace = "chromium" | "firefox" | "safari" | "other";

const placeOf = (): SettingsPlace => {
  if ("userAgentData" in navigator) {
    return "chromium";
  }
  const agent = navigator.userAgent;
  if (agent.includes("Firefox/")) {
    return "firefox";
  }
  return agent.includes("Safari/") ? "safari" : "other";
};

/** What this browser lets the presence model use, as its permissions stand now. */
export interface DeskPermissions {
  /**
   * Idle Detection: absent (Safari, Firefox, Brave, not a secure context),
   * or its permission.
   */
  readonly idle: PermissionState | "unsupported";
  /** Desktop notifications: absent, or their permission. */
  readonly notify: NotificationPermission | "unsupported";
  /** Where a blocked one is turned back on. */
  readonly place: SettingsPlace;
}

/**
 * Brave, by the check Brave names for it (its wiki, "Detecting Brave (for
 * Websites)": `navigator.brave.isBrave()`). Brave turns Idle Detection off
 * (brave-core#7054) and hides its site setting (brave-browser#18409): its
 * answer is no without a prompt, and there is no setting to change.
 */
const isBrave = async (): Promise<boolean> => {
  const { brave } = navigator;
  try {
    return (await brave?.isBrave?.()) === true;
  } catch {
    return false;
  }
};

/** This browser's permissions for the presence model, read without asking. */
export async function deskPermissions(): Promise<DeskPermissions> {
  const place = placeOf();
  await readNotifyPermission();
  const notify = notifyPermission;
  if (!idleDetectorClass() || (await isBrave())) {
    return { idle: "unsupported", notify, place };
  }
  try {
    const status = await navigator.permissions.query({
      name: "idle-detection" as PermissionName,
    });
    return { idle: status.state, notify, place };
  } catch {
    return { idle: "prompt", notify, place };
  }
}

/** This browser reports whether the person is at this computer: they said yes here. */
export const deskReportOn = (): boolean => stored("local", DESK_KEY) === "on";

/** The person answered this browser's report, yes or no. */
export const deskAnswered = (): boolean => stored("local", DESK_KEY) !== null;

/** Stops Idle Detection: the hub hears no more of this computer from this tab. */
const stopIdle = (): void => {
  stopDetector?.abort(LET_GO);
  stopDetector = undefined;
  detector = undefined;
  idleSince = undefined;
};

/**
 * Starts Idle Detection when it is granted, not turned off here and not yet
 * running, on the away clock as its threshold.
 */
async function detectIdle(): Promise<void> {
  const Detector = idleDetectorClass();
  if (!Detector || detector || !deskReportOn()) {
    return;
  }
  const { idle } = await deskPermissions();
  if (idle !== "granted") {
    return;
  }
  const running = new Detector();
  const stop = new AbortController();
  running.addEventListener("change", () => {
    if (running.userState === "idle") {
      idleSince ??= Date.now();
    } else {
      idleSince = undefined;
    }
    report(true);
  });
  await running.start({
    threshold: Math.max(LEAST_THRESHOLD_MS, threshold),
    signal: stop.signal,
  });
  stopDetector = stop;
  detector = running;
  report(true);
}

/**
 * The away clock, as the hub holds it: Idle Detection's threshold, so its
 * idle is the clock's. A running detector starts again on a new one.
 */
export function setDeskThreshold(ms: number): void {
  if (ms === threshold) {
    return;
  }
  threshold = ms;
  if (detector) {
    stopIdle();
    detectIdle().catch(() => undefined);
  }
}

/**
 * Turns this browser's report on or off, on the person's press: on asks the
 * browser first where it still may (the press's user activation stands),
 * then starts it; off stops it and is kept, so it is not offered again
 * until they turn it on.
 */
export async function setDeskReport(on: boolean): Promise<DeskPermissions> {
  if (!on) {
    store("local", DESK_KEY, "off");
    stopIdle();
    report(true);
    return deskPermissions();
  }
  const Detector = idleDetectorClass();
  const asked = Detector?.requestPermission();
  store("local", DESK_KEY, "on");
  await asked?.catch(() => undefined);
  await detectIdle();
  report(true);
  return deskPermissions();
}

/** The offer put away in this browser: its report stays off. */
export function declineDesk(): void {
  store("local", DESK_KEY, "off");
  stopIdle();
}

/** What a press asks this browser for. */
export interface DeskAsk {
  /** The CawCo agent on this computer, by its machine's name, whose report the yes turns on; null when none is here. */
  readonly agent: string | null;
  readonly idle: boolean;
  readonly notify: boolean;
}

/**
 * Asks this browser, on the person's press, for what `ask` names: each
 * browser's own prompt is requested in the press itself, before anything
 * is awaited, as a prompt needs the press's user activation and Chromium
 * queues the second behind the first. Starts Idle Detection once allowed.
 * Answers the permissions as they stand after.
 */
export function allowDesk(ask: DeskAsk): Promise<DeskPermissions> {
  const Detector = idleDetectorClass();
  const asked = [
    ask.idle && Detector ? Detector.requestPermission() : undefined,
    ask.notify
      ? Notification.requestPermission().then((answer) => {
          notifyPermission = answer;
        })
      : undefined,
  ];
  if (ask.idle) {
    store("local", DESK_KEY, "on");
  }
  return Promise.all(asked).then(async () => {
    await detectIdle();
    report(true);
    return deskPermissions();
  });
}
