/**
 * Where the owner is, and which notifications are over: the shapes the hub,
 * the dashboard and the apps share (hub notifications.ts).
 *
 * Each device says three things apart: which chat it has in front and read
 * (`active` and `sessionId`), when the person last gave it input (`idleMs`),
 * and what its machine is doing, in use, idle, locked or asleep (`machine`,
 * from Chromium's Idle Detection on a tab, the desktop on a machine's
 * agent). The hub rolls every device up to one {@link Person}: here, on
 * which chat, or away. Input decides it: a chat merely open, visible and
 * focused is no input, and a machine's word can only make them away sooner.
 *
 * A notification about a session is dropped when a client had that session
 * in front, foreground and focused, at any moment since it landed: the owner
 * saw it there. One that is over is cleared on every device, by its collapse
 * id.
 */

import { HOUR_MS } from "./time";

/** Which client reports presence. */
export type PresenceClient = "web" | "ios" | "mac";

/** What a machine's own desktop says of it. */
export type MachineState = "active" | "idle" | "locked" | "asleep";

/**
 * What a device is, as its tab tells it from its pointer and its viewport
 * (dashboard presence.ts `formNow`), never from its user agent: a phone or a
 * tablet under a coarse pointer that can't hover, split at a viewport whose
 * short side is 600px (Material's compact and medium window size classes);
 * else a desk.
 */
export type DeviceForm = "phone" | "tablet" | "desk";

/**
 * One chat as a device draws it: the widths a reply has there and its
 * composer's, in CSS px as the page's CSS resolves them, each rounded to
 * {@link ROOM_STEP_PX}.
 */
export interface ChatRoom {
  /** The composer's width; absent while the chat draws none (it cannot be written to). */
  readonly composerPx?: number;
  /** The turn's whole width: what a `full` block, or a table wider than the column, takes (dashboard reply-frame.ts `data-block-wide`). */
  readonly fullPx: number;
  /** A reply's column: its words, and a block short of `full`, stand in it (dashboard reply-frame.ts, the measure never past the turn). */
  readonly measurePx: number;
  readonly sessionId: string;
}

/**
 * The room the person reads a reply in on one device (`PresenceBeat.room`):
 * what the device is, and each chat it draws with its widths, the chat in
 * front first. The hub hands the room of the device they were last active
 * on to each turn's presence line (core injected.ts `presenceLine`), so an
 * agent chooses between a block in its reply and a page in the panel by it.
 */
export interface ReadingRoom {
  readonly chats: readonly ChatRoom[];
  readonly form: DeviceForm;
}

/** A room's widths are said to this step: a pixel's drag says nothing new. */
export const ROOM_STEP_PX = 10;

/**
 * `POST /api/presence`, sent on every change and every
 * {@link PRESENCE_BEAT_MS}. A client is active on a session while `active`
 * and `sessionId` is it, until {@link PRESENCE_TTL_MS} pass without a beat.
 * The iOS and Mac apps send the first five fields alone: the chat in front,
 * and no input time, so the hub counts their coming to a chat (from none,
 * from another, from inactive) as their input, the iPhone's every beat in
 * a chat too, and the Mac's beat that says the same again as none (hub
 * notifications.ts `inputOf`).
 */
export interface PresenceBeat {
  /** The chat `sessionId` is in front and read: the window visible, focused and taking input. */
  readonly active: boolean;
  /**
   * This tab may show desktop notifications (the Notification permission is
   * granted): the hub hands its desk alerts only to a tab that can show
   * them. Web only.
   */
  readonly alerts?: boolean;
  readonly client: PresenceClient;
  /** Stable per browser tab or app install. */
  readonly clientId: string;
  /**
   * How long since the last input anywhere on this computer, ms as of
   * `saidAt`, as Chromium's Idle Detection reads it once the person granted
   * it and left it on (its threshold the away clock): 0 while it says the
   * person is active, the clock plus the time since it said idle after.
   * The hub reads it as it reads an opted-in machine's desktop: it keeps the
   * person here (elsewhere, with the tab hidden) while the computer sees
   * input. Absent while Idle Detection does not run, and while locked.
   */
  readonly deskIdleMs?: number;
  /**
   * This tab runs on a phone or tablet (a coarse pointer that can't hover):
   * while it has the person's newest input, what needs them goes to the
   * phone, never to a desk tab. The iOS app is one by its `client`. Web only.
   */
  readonly handheld?: boolean;
  /**
   * How long since the person's last input on this client, ms as of
   * `saidAt`: on a tab, the page's own last key, pointer press or move,
   * wheel or touch, a preview frame's included (dashboard reload.svelte.ts
   * `heardInput`); absent while it has had none since it loaded. Never the
   * machine's idle reading: that is `machine`. Web only, for now.
   */
  readonly idleMs?: number;
  /**
   * The machine, as Chromium's Idle Detection reads it once the person
   * allowed it; absent where the browser has none (Safari, Firefox) or it
   * is not allowed.
   */
  readonly machine?: MachineState;
  /**
   * The room the person reads in here ({@link ReadingRoom}), sent again
   * whenever a width or the form changes. Absent from a client that does not
   * measure one (the apps, for now): the hub then names no room. Web only.
   */
  readonly room?: ReadingRoom;
  /**
   * When the client said this, epoch ms on its own clock. Beats can land out
   * of order (two connections, a page's last beacon), so the hub keeps the
   * newest said and drops an older one.
   */
  readonly saidAt: number;
  /** The session in front, or null when none is. */
  readonly sessionId: string | null;
  /**
   * Every chat drawn on this page while it is visible, focused or not: each
   * group's chosen tab, a project's docked conversation. What says the
   * person is on a chat (hub notifications.ts `rollup`), where `active` says
   * only what the notification gate holds back. Absent, an app's: its active
   * chat alone. Web only.
   */
  readonly showing?: readonly string[];
}

/**
 * A machine's activity as its desktop reads it (agent activity.ts), on its
 * agent's heartbeat. `idleMs` is the time since the last keyboard or pointer
 * input there; `source` names what read it, for the hub's log.
 */
export interface MachineActivity {
  /**
   * `idleMs` is only how long the agent has heard no input since it began to
   * listen: the last input was before that, nobody there knows when.
   */
  readonly atLeast?: boolean;
  readonly idleMs: number;
  readonly source: string;
  readonly state: MachineState;
}

/** How often a client beats. */
export const PRESENCE_BEAT_MS = 30_000;
/** A client silent this long no longer has its chat in front. */
export const PRESENCE_TTL_MS = 60_000;
/**
 * A tab silent this long is no longer one a desk alert goes to. Its last
 * input still counts toward the away clock, and a lock it said last still
 * holds the person away until fresh input (hub notifications.ts `rollup`).
 * Longer than a beat because a hidden tab's timers run at most once a minute
 * (Chrome's intensive throttling).
 */
export const DEVICE_TTL_MS = 150_000;
/**
 * A machine's agent silent this long shows no desktop state in the presence
 * menu: three of its 15 s heartbeats missed, as a Mac asleep stops beating.
 * A lock it said last still holds the person away (hub notifications.ts
 * `rollup`).
 */
export const MACHINE_TTL_MS = 45_000;
/**
 * The away clock until the person sets their own (the owner's pick: 5
 * minutes, "configurable"): no input on any device this long, and the
 * person is away. The same clock says how far back a push held at a desk
 * follows them to the phone once they are away (the owner's "only items
 * from the last 10 min", on this clock): it went only if it landed at most
 * one away clock before their last input.
 */
export const AWAY_AFTER_DEFAULT_MS = 5 * 60_000;
/** The away clocks the presence menu offers, ms. Our call, the default among them. */
export const AWAY_AFTER_CHOICES_MS = [
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
  30 * 60_000,
  HOUR_MS,
] as const;

/**
 * How long the tab a desk alert went to has to answer it: a tab that says
 * nothing in this time is gone (closed without its last beacon, its
 * machine asleep), is no longer an alert target, and the item goes on to
 * the next place. Our call: a live tab's socket hears a frame within
 * milliseconds, hidden or not.
 */
export const DESK_ACK_MS = 5000;

/**
 * How a tab took a desk alert (`POST /api/presence/desk-ack`): shown as a
 * desktop notification, seen in the page itself (the person is on the
 * tab), or refused (this browser may not show one).
 */
export type DeskAckHow = "notification" | "page" | "refused";

/** A tab's answer to a desk alert it was named for. */
export interface DeskAck {
  readonly clientId: string;
  readonly collapseId: string;
  readonly how: DeskAckHow;
}

/** One device as the person's presence menu lists it: a machine whose agent reads its desktop. */
export interface PresenceDevice {
  /** It counts toward whether you're here: the person turned it on (off until they do). */
  readonly counts: boolean;
  /** The machine's id. */
  readonly id: string;
  /** The machine's name, as the fleet shows it. */
  readonly name: string;
  /** What its desktop says now; null when it hasn't said for {@link MACHINE_TTL_MS}. */
  readonly state: MachineState | null;
}

/**
 * The person, as the hub rolls every device up (hub notifications.ts
 * `rollup`), in order: Appear away first; then a lock or sleep newer than
 * every input means away at once; then away once the away clock
 * passes with no input on any device, whatever is open; else here, on the
 * chat in front on the device that had the newest input.
 */
export interface Person {
  /** The person turned Appear away on. */
  readonly manual: boolean;
  /** A chat they are in, the first of those in sight where they are (hub notifications.ts `chatsOn`); null when elsewhere or away. */
  readonly on: string | null;
  /** Away: since their last input or the lock, epoch ms; null when here, or no device has ever said. */
  readonly since: number | null;
  readonly state: "here" | "away";
}

/** The socket's `person` frame, and `GET /api/person` beside its {@link PersonRead}: the person, their away clock, and the machines that can count toward it. */
export interface PersonView extends Person {
  /** The away clock, ms: the person's setting, else {@link AWAY_AFTER_DEFAULT_MS}. */
  readonly awayAfterMs: number;
  readonly devices: readonly PresenceDevice[];
}

/**
 * `GET /api/person`: the view, and the machine the asking browser is on, as
 * the hub ties it by the address the request came from (hub
 * notifications.ts `machineAt`); null when no one machine is. Each browser
 * reads its own: the `person` frame, the same to every dashboard, never
 * carries it.
 */
export interface PersonRead extends PersonView {
  readonly thisMachine: string | null;
}

/** Hub-originated: the person and the machines that count, whole, on each change. */
export interface PersonFrame {
  instanceId?: undefined;
  kind: "person";
  person: PersonView;
  /**
   * The machine the hub ties the socket's address to, as `GET /api/person`
   * answers it (`PersonRead`): sent in a dashboard's greeting alone, where
   * it is that dashboard's; absent from every frame after.
   */
  thisMachine?: string | null;
}

/**
 * The socket frame that shows something that needs the person on the
 * desk they are at, in place of a phone push (hub push.ts): the tab named
 * `to` shows it as a desktop notification, and answers with a
 * {@link DeskAck}. Its words are the real ones: it never leaves the
 * person's network.
 */
export interface DeskAlertFrame {
  body: string;
  /** The notification's tag: a newer one under it replaces the older. */
  collapseId: string;
  instanceId?: undefined;
  kind: "desk_alert";
  /** Where it opens when that is a place of the dashboard's own (a decision card), as its path; null: by `session`. */
  path: string | null;
  /**
   * A newer alert under its tag alerts again rather than replacing the older
   * in silence: an artifact's (one tag per artifact).
   */
  renotify: boolean;
  /** Where it opens: the session it is about; null opens Needs you. */
  session: string | null;
  title: string;
  /** The tab to show it: the one in use, by its presence id. */
  to: string;
}

/** How a device let go of a notification. */
export type DismissVia = "open" | "action" | "dismiss";

/** The socket frame every connected client gets as soon as ids clear. */
export interface NotificationsClearedFrame {
  readonly collapseIds: readonly string[];
  readonly type: "notificationsCleared";
}
