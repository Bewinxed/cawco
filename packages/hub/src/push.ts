/**
 * Pushes to the iOS app (Projects spec §5.5, P2): alerts from the hub when
 * something newly needs you. The visible alert is safe text that never says
 * what the work said (App Review 4.5.4); the real words (the session's own
 * title, the question or the permission it asks) ride in the payload's `e`,
 * sealed with AES-256-GCM under the key the device registered, which only
 * that device and this hub hold. The app's notification service extension
 * opens it and shows it in place of the safe alert, so neither Cawrier nor
 * Apple can read it. Its `cawco` data carries the ids the app reads the
 * details by, over the tailnet, once opened.
 *
 * - **Cawrier** (apps/cawrier) holds the app's APNs key; no hub does. A phone
 *   that bought Pro enrolls a pairing there and registers the pairing's id
 *   and secret here, on a hidden route. Each push is one `POST /v1/push` to
 *   Cawrier with that secret. A pairing Cawrier no longer knows (401) or
 *   whose device is gone (410) is deleted; the app registers again on its
 *   next launch. A quiet device stays registered and is sent nothing.
 * - **Moments**: a session asks for permission or asks a question
 *   ({@link Push.onAsk}), a task enters a stage of kind `you`
 *   ({@link Push.taskChanged}). A failed attempt pushes nothing of its own:
 *   its task's move to you, by the hub (dispatch.ts) or its starter, does.
 *   Each item pushes at most once per transition: an ask once per request,
 *   and one collapse id per task.
 * - **Bursts**: the phone gets one notification per moment of attention.
 *   Every item joins the open burst ({@link QUIET_MS}, {@link BURST_MS}),
 *   and as the burst goes out each is asked again whether it still needs
 *   you and whether the gate lets it through. One left goes as itself;
 *   several go as one push under the burst's own collapse id. A burst never
 *   costs a lock-screen answer: while an ask among them is still parked,
 *   the push is the newest such ask's (its words, category and ids, so its
 *   buttons answer it) and "And 5 more need you"; with none, it names the
 *   count and the first ("6 tasks need you") and opens Needs you. An ask
 *   goes at once (a session is blocked on it); a second ask in the burst
 *   replaces it on the device under the burst's id rather than stacking,
 *   and the burst's push replaces both. An answered ask is over: it leaves
 *   the burst, and a push it led is replaced at once, by the same rule,
 *   under a fresh id (the device's word that it acted on the old one then
 *   takes nothing else down), quietly: no sound, passive, since nothing
 *   in it newly needs the person. Only what newly needs them alerts. A
 *   push that takes another's place
 *   names the one it replaces in `cawco.cleared`, so the device takes it
 *   down and never reports it as the person's dismissal. The burst's id
 *   clears once every item it named has cleared.
 *
 * - **The gate** (notifications.ts): every push about a session is offered
 *   there and dropped when a client had that session in front at any moment
 *   since the item landed, so nothing the owner saw there reaches a device
 *   afterwards.
 * - **The person gate**: while the person is here at a desk (notifications.ts
 *   `person`, the device in use not a phone or tablet) and a tab there can show a
 *   desktop notification, an item about to go out goes to that tab instead
 *   (`desk_alert`) and is held. When the person goes away (the away clock, a
 *   lock, Appear away), each held item that still needs them and landed at
 *   most one away clock (the person's setting, notifications.ts
 *   `awayAfter`) before their last input goes to the phone as it would
 *   have; an older one waits on the board (the owner's pick: "only items
 *   from the last 10 min", on the same clock). The device in use being a
 *   phone or tablet (the iPhone app, a phone's browser), or no
 *   desk tab able to show it, the push goes as before. The tab answers each
 *   desk alert (`POST /api/presence/desk-ack`); one silent for
 *   {@link DESK_ACK_MS} or unable to show it is no longer an alert target,
 *   and the item goes on: to the next tab that can show it, else to the
 *   phone while it is under one away clock old.
 *   Every visible push carries the
 *   last day's cleared collapse ids (`cawco.cleared`), and each clear queues
 *   one background push per device, at most one per device every
 *   {@link BACKGROUND_GAP_MS}, carrying the whole set: APNs keeps only the
 *   newest background push for a device, and Apple asks for "two or three
 *   per hour".
 *
 * `CAWCO_CAWRIER_ORIGIN` points every push at a stand-in for a local run.
 */
import type { ActionState } from "@cawco/core/actions";
import { type ArtifactNeed, projectPageAt } from "@cawco/core/artifact-needs";
import { askCardOf } from "@cawco/core/ask-card";
import { BROWSER_ASK_TOOL } from "@cawco/core/ask-tools";
import { fetchHeard } from "@cawco/core/bounded";
import { SHELL_TOOLS } from "@cawco/core/delegate-types";
import { boundedWhileLive } from "@cawco/core/effect/bounded";
import type { FleetWatchNotice } from "@cawco/core/fleet-watch";
import type { ArrivingAsk, PermissionRequestFrame } from "@cawco/core/frames";
import { byPerson } from "@cawco/core/harness";
import { harnessName } from "@cawco/core/harness/kinds";
import type { PairingRequest } from "@cawco/core/hub-auth";
import { type Install, installName } from "@cawco/core/install";
import { machineLabel } from "@cawco/core/machine-names";
import { DESK_ACK_MS, type DeskAlertFrame } from "@cawco/core/notifications";
import {
  DELEGATE_TYPE_PROPOSAL_TOOL,
  DESIGN_PROPOSAL_TOOL,
  PROJECT_SETTINGS_TOOL,
} from "@cawco/core/permission-presentation";
import { type InstanceRow, personsOwn } from "@cawco/core/protocol";
import { questionsOf } from "@cawco/core/question";
import type { TurnWakes } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { PermissionRequestFrameSchema } from "@cawco/core/stored-shapes";
import { DAY_MS, secondsOf } from "@cawco/core/time";
import { firstLine } from "@cawco/core/tool-presentation";
import { configurePage } from "@cawco/core/words/configure";
import { contactWords } from "@cawco/core/words/contact";
import { decidesWords } from "@cawco/core/words/decides";
import { needs as needCount } from "@cawco/core/words/helpers";
import { hubFailureWords } from "@cawco/core/words/hub-failure";
import { causeLine } from "@cawco/core/words/install";
import { mcpWords } from "@cawco/core/words/mcp";
import { pairingWords } from "@cawco/core/words/pairing";
import { presenceLogWords } from "@cawco/core/words/presence-log";
import { checkWords } from "@cawco/core/words/routine-check";
import { Effect } from "effect";
import { Elysia, problem, t } from "elysia";
import { z } from "zod";
import { isProjectConversation } from "./caw";
import type { DbShape } from "./db";
import type { PushDeviceRow } from "./db/presence";
import { hidden } from "./hidden";
import { boardTitle } from "./labels";
import type { Unwritten } from "./law-tasks";
import type { HubLifetimeShape, HubTimer } from "./lifetime";
import {
  artifactCollapseId,
  askCollapseId,
  decidedCollapseId,
  defectCollapseId,
  installCollapseId,
  machineCollapseId,
  mcpCollapseId,
  type Notifications,
  needsCollapseId,
  pairingCollapseId,
  taskCollapseId,
  turnCollapseId,
  waitFlagCollapseId,
} from "./notifications";
import { talksWithPerson } from "./roles";
import type { Decided } from "./settling-answers";
import type { TaskEvent } from "./tasks";

const CAWRIER = Bun.env.CAWCO_CAWRIER_ORIGIN ?? "https://cawrier.cawco.dev";

/** One push per collapse id inside this window: a task moved to you twice in it is one moment. */
const SAME_MOMENT_MS = 10_000;
/**
 * A burst stays open this long after its last arrival. An agent moving
 * tasks makes one tool call every few seconds (2026-10-15: six moves to
 * Review in about 25 s, six pushes), so a quiet of two such calls ends it.
 */
const QUIET_MS = 10_000;
/** And at most this long from its first: nothing held waits longer for the owner. */
const BURST_MS = 30_000;
/** How long a burst's push is kept for clearing once every item it named has cleared. */
const COVER_KEPT_MS = DAY_MS;
/** An undelivered push is worth nothing after a day. */
const EXPIRY_S = 24 * 60 * 60;
/** At most one background push per device in this window (Apple: "two or three per hour"). */
const BACKGROUND_GAP_MS = 20 * 60_000;

/**
 * The app's notification categories (the spec in the Projects plan, §5.5,
 * names their actions). A permission whose tool can run anything, or a plan,
 * is opened to be read, never approved or denied from the lock screen; any
 * other permission offers Approve, Deny and "Other…" (a denial in the
 * operator's words). A push about a session (`turn`, `task` with one)
 * offers Reply; a task no session has worked on yet only opens. A
 * question the app can answer inline goes as `question` with its options
 * sealed (`inlineOptions`): the app's notification service extension opens
 * them and gives that one push a category of its own, an action per option
 * and "Other…". A device asking to pair offers Approve and Deny. A browser
 * ask (browser-tools.ts) is opened: Take over happens in the panel.
 */
export const PUSH_CATEGORIES = {
  permission: "CAWCO_PERMISSION",
  permissionOpenOnly: "CAWCO_PERMISSION_OPEN",
  question: "CAWCO_QUESTION",
  turn: "CAWCO_TURN",
  task: "CAWCO_TASK",
  taskOpenOnly: "CAWCO_TASK_OPEN",
  needs: "CAWCO_NEEDS",
  pairing: "CAWCO_PAIRING",
  browser: "CAWCO_BROWSER",
  test: "CAWCO_TEST",
} as const;

/** A browser ask's visible body: its reason goes sealed. */
const BROWSER_ASK_BODY = "Needs you in the browser";

/** A question with more options than this is opened to be answered: three and "Other…" fill the four actions a category shows. */
// @limit external: a notification category holds up to four custom actions, so three options and "Other…" (Apple, Local and Remote Notification Programming Guide, https://developer.apple.com/library/archive/documentation/NetworkingInternet/Conceptual/RemoteNotificationsPG/SupportingNotificationsinYourApp.html)
const MAX_INLINE_OPTIONS = 3;

/**
 * How long a finished turn waits before it pushes, for a dashboard that has
 * the session in front on a visible page to say so: it marks the session
 * looked at as its turn ends (SessionSurface.svelte, `/api/seen` `look`).
 */
const LOOK_GRACE_MS = 5000;
/** A finished turn's visible body: the reply itself goes sealed. */
const TURN_ENDED = "Finished its turn";
/** A failed session's visible body: the reason goes sealed. */
const FAILED = "Failed";
/** Caw's delegate type proposal's visible title (type-proposals.ts): what it is, its project under it. */
const DELEGATE_TYPE_PROPOSAL_NAME = "Delegate type proposal";
/** A design proposal's visible title (design-system.ts): what it is, its project under it. */
const DESIGN_PROPOSAL_NAME = "Design system change";
/** A project setting Caw asked about (project-settings.ts): what it is, its project under it. */
const PROJECT_SETTING_NAME = "Project setting";

/** Tools whose approval must be read in full: a push never offers Approve for them. Every harness's shell (core `SHELL_TOOLS`), and Claude Code's own. */
const OPEN_ONLY_TOOLS: ReadonlySet<string> = new Set([
  ...SHELL_TOOLS,
  "BashOutput",
  "ExitPlanMode",
  "KillShell",
  "Task",
]);

/** What the app reads to find the item, under the payload's `cawco` key. */
type PushData =
  | {
      kind: "ask";
      instanceId: string;
      machineId: string;
      /**
       * The session whose pane the ask is drawn in when it is not its own
       * (a delegate type proposal): a tap opens that session at the card. Null otherwise.
       */
      originInstanceId: string | null;
      projectId: string | null;
      requestId: string;
    }
  | {
      /** A session the owner started finished its turn and waits on them. */
      kind: "turn";
      instanceId: string;
      machineId: string;
      projectId: string | null;
    }
  | {
      /**
       * A turn of a session the owner started left an artifact waiting on
       * them (core artifact-needs.ts): Open opens the session with it in its
       * panel at its first pending stop. The app opens the board for a kind
       * it does not know.
       */
      kind: "artifact";
      artifactId: string;
      instanceId: string;
      machineId: string;
      projectId: string | null;
    }
  | {
      kind: "task";
      /** The session of the task's newest attempt, which Reply writes to; null before any. */
      instanceId: string | null;
      machineId: string | null;
      projectId: string;
      taskId: string;
    }
  | {
      /**
       * A routine's run (routines.ts): failed twice and needs you, or, for a
       * routine in no project, delivered. Or a session made a routine
       * (`runId` null). The app opens the board for a kind it does not
       * know.
       */
      kind: "routine";
      /** Its run's session, while the hub holds it; Reply writes to it. */
      instanceId: string | null;
      machineId: string | null;
      projectId: string | null;
      routineId: string;
      /** The run; null for the notice that a session made the routine. */
      runId: string | null;
    }
  | {
      /**
       * An approved action (actions.ts) waiting for your approval, or whose
       * call may or may not have happened. Opened, never answered from the
       * lock screen: the card shows the exact call. The app opens the board
       * for a kind it does not know.
       */
      kind: "action";
      actionId: string;
      projectId: string;
    }
  | {
      /**
       * A member in Decision rules answered a card (settling.ts): opens the
       * card in Decisions. The app opens the board for a kind it does not
       * know.
       */
      kind: "decided";
      artifactId: string;
      card: string;
      /** The page's name in its project, which its Decisions address takes. */
      page: string;
      projectId: string | null;
    }
  | {
      /**
       * A defect of CawCo's own that is on no task (law-tasks.ts), with no
       * open task to show: opens its project. The app opens the board for a
       * kind it does not know.
       */
      kind: "project";
      projectId: string;
    }
  | {
      /** Several things need you at once (a burst): opens Needs you. */
      kind: "needs";
      count: number;
    }
  | {
      /** A device asks to pair: Approve and Deny answer it by its code. */
      kind: "pairing";
      userCode: string;
    }
  | {
      /** An install of a machine ended: opens its window on its outcome. */
      kind: "install";
      installId: string;
    }
  | {
      /**
       * The hub's sign-in to a fleet MCP server ended without the person
       * (fleet-mcp.ts `#end`): it is signed in to again from Configure ›
       * MCP servers. The app opens the board for a kind it does not know.
       */
      kind: "mcp";
      server: string;
    }
  | {
      /**
       * The hub has heard nothing from a machine with sessions on it for
       * `MACHINE_LOST_MS` (machine-contact.ts): opens Needs you. The app
       * opens the board for a kind it does not know.
       */
      kind: "machine";
      machineId: string;
    }
  | { kind: "test" };

/** One option of a question answered from the push: its action is `ANSWER_<id>`, `id` its index among the question's options. */
export interface PushOption {
  readonly id: string;
  readonly label: string;
  /**
   * Its asker recommends it (the question option's `recommended`). An action
   * button on the lock screen is a title alone until the app gives it an
   * icon (UNNotificationActionIcon, apps/apple on hold), so the push carries
   * the mark for it and its title stays the label.
   */
  readonly recommended?: true;
}

/**
 * An alert's words; `subtitle` is the item's project, absent when it is the
 * title. `options` are a question's, sealed with the rest: the agent wrote them.
 */
interface Alert {
  readonly body: string;
  readonly options?: readonly PushOption[];
  readonly subtitle?: string;
  readonly title: string;
}

interface Notification {
  readonly category: string;
  readonly collapseId: string;
  readonly data: PushData;
  /** APNs' `thread-id`: what the device groups the push with. */
  readonly group: string;
  /**
   * It replaces one because the person acted (an ask answered, here or
   * elsewhere): nothing newly needs them, so it updates in place without a
   * sound and at the passive interruption level. Only what newly needs the
   * person alerts.
   */
  readonly quiet?: boolean;
  /** The real words, sealed for each device into `e`; the app shows them in place of `shown`. */
  readonly sealed: Alert;
  /** The alert Cawrier and Apple see: never what the work said (see `sessionName`). */
  readonly shown: Alert;
}

/** What an ask's visible name reads of its session's row. */
interface AskRow {
  readonly id: string;
  readonly projectId?: string | null;
  readonly title: string | null;
  readonly titleSource: string | null;
}

/** What the visible alert says under a name: the status line. */
const NEEDS_YOU = "Needs you";

/** An alert, its project as the subtitle unless it is the title. */
const alertOf = (
  title: string,
  project: string | null,
  body: string = NEEDS_YOU
): Alert =>
  project && project !== title
    ? { title, subtitle: project, body }
    : { title, body };

/** One item that needs you, held in its burst until it goes out. */
interface Arrival {
  /** An ask: a session is blocked on it, so it goes at once. */
  readonly ask: boolean;
  /** The session it is about, for the gate; null when none. */
  readonly instanceId: string | null;
  readonly landedAt: Date;
  readonly notification: Notification;
  /** Still needs you as it goes out: an ask still parked, a task still in a `you` stage, a turn not looked at. */
  readonly still: () => boolean | Promise<boolean>;
}

/** Items that arose close together, from one actor or several: one notification. */
interface Burst {
  readonly firstAt: number;
  /**
   * The collapse id a push naming more than one of its items goes under: a
   * fresh one each time an answered ask's push is replaced, so the device's
   * late word that it acted on the old one never takes the new one down.
   */
  id: string;
  /**
   * By collapse id, in the order they arose: a second arrival under one id
   * (a task moved to you again) is the same item, newer words.
   */
  readonly items: Map<string, Arrival>;
  /** The ask whose buttons what it shows carries; null when it shows one item alone or nothing to answer. */
  lead: string | null;
  /** How many times its push was replaced after an answer: the next id's suffix. */
  replaced: number;
  /** What the device shows of it: one item's own collapse id, the burst's id, or nothing yet. */
  showing: string | null;
  /** The items what it shows counted, in the order they arose. */
  shown: readonly Arrival[];
  timer?: HubTimer;
}

const idOf = (item: Arrival): string => item.notification.collapseId;

/** What a burst's items are, when they are all one thing: "6 tasks need you". */
/**
 * Where a desk alert opens when that is a place of the dashboard's own: a
 * member's answer opens its card in the project's Decisions, a defect on no
 * task its project. Null: it opens by its session.
 */
const deskPath = (data: PushData): string | null => {
  if (data.kind === "project") {
    return `/project/${encodeURIComponent(data.projectId)}`;
  }
  return data.kind === "decided" && data.projectId
    ? projectPageAt(data.projectId, data.page, data.card)
    : null;
};

const NOUNS: Partial<Record<PushData["kind"], string>> = {
  ask: "asks",
  turn: "sessions",
  task: "tasks",
  routine: "routines",
  action: "approved actions",
};

/** An alert that names the first of `count` items: its own title, then how many more. */
const firstOf = (alert: Alert, count: number): string =>
  `${alert.title}, and ${count - 1} more`;

/**
 * One push for several items: the count and what they are, the first
 * item's own name (its safe one shown, its real one sealed) and how many
 * more, its project when they share one. It opens Needs you.
 */
const burstOf = (id: string, items: readonly Arrival[]): Notification => {
  const count = items.length;
  const nouns = new Set(
    items.map((item) => NOUNS[item.notification.data.kind])
  );
  const [noun] = nouns.size === 1 ? [...nouns] : [undefined];
  const title = needCount(count, "you", noun);
  const projects = new Set(
    items.map((item) => item.notification.shown.subtitle)
  );
  const [project] = projects.size === 1 ? [...projects] : [undefined];
  const first = items[0].notification;
  return {
    shown: alertOf(title, project ?? null, firstOf(first.shown, count)),
    sealed: alertOf(title, project ?? null, firstOf(first.sealed, count)),
    category: PUSH_CATEGORIES.needs,
    collapseId: id,
    group: "needs",
    data: { kind: "needs", count },
  };
};

/**
 * Several items led by an ask still parked: the ask's own words first, its
 * category and data, so its buttons answer it from the lock screen, then
 * how many more need you.
 */
const askAmong = (
  id: string,
  ask: Notification,
  count: number
): Notification => {
  const more = `And ${needCount(count - 1, "you", "more")}`;
  return {
    ...ask,
    collapseId: id,
    shown: { ...ask.shown, body: `${ask.shown.body}\n${more}` },
    sealed: { ...ask.sealed, body: `${ask.sealed.body}\n${more}` },
  };
};

/**
 * What a burst sends for `items` (each still needing you): one item as
 * itself; several under the burst's id, led by the newest ask among them
 * so a burst never costs a lock-screen answer, else Open only as the burst.
 * `lead` is the ask whose buttons it carries.
 */
const pushOf = (
  id: string,
  items: readonly Arrival[]
): { lead: string | null; notification: Notification } => {
  const [first] = items;
  if (items.length === 1) {
    return { lead: null, notification: first.notification };
  }
  const ask = items.findLast((item) => item.ask);
  return ask
    ? {
        lead: idOf(ask),
        notification: askAmong(id, ask.notification, items.length),
      }
    : { lead: null, notification: burstOf(id, items) };
};

/** The hub's log line for a burst's send: what went, under which id, led by and replacing what. */
const sentLine = (
  notification: Notification,
  ids: readonly string[],
  lead: string | null,
  replacing: readonly string[]
): string => {
  const what =
    ids.length === 1
      ? "sent"
      : `${ids.length} in one (${ids.join(", ")})${lead ? `, led by ${lead}` : ""}`;
  const instead =
    replacing.length > 0 ? `, replacing ${replacing.join(", ")}` : "";
  return `[notify] push ${notification.collapseId}: ${what}${instead}${notification.quiet ? ", quietly" : ""}`;
};

/** Cawrier refuses a payload over APNs' 4096 bytes (apps/cawrier `MAX_PAYLOAD_BYTES`). */
// @limit external: APNs' payload, 4,096 bytes (https://developer.apple.com/documentation/usernotifications/generating-a-remote-notification)
const MAX_PAYLOAD_BYTES = 4096;
/** AES-GCM's IV and tag around the ciphertext: CryptoKit's `SealedBox.combined`. */
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** A device's push key: 32 random bytes, standard base64 with padding. */
const KEY = /^[A-Za-z0-9+/]{43}=$/u;

const utf8 = new TextEncoder();
/** The sealed alert's UTF-8 JSON, as WebCrypto takes it. */
type Plaintext = Uint8Array<ArrayBuffer>;
const byteLength = (text: string): number => utf8.encode(text).length;

/**
 * The payload APNs gets, `e` the sealed alert in base64, `cawco.cleared` the
 * collapse ids the device takes down as it shows this one.
 */
const payloadOf = (
  notification: Notification,
  e: string,
  cleared: readonly string[]
) => ({
  aps: {
    alert: notification.shown,
    // Apple: "passive — the system adds the notification to the notification
    // list without lighting up the screen or playing a sound".
    ...(notification.quiet
      ? { "interruption-level": "passive" }
      : { sound: "default" }),
    category: notification.category,
    "thread-id": notification.group,
    "mutable-content": 1,
  },
  e,
  cawco: { ...notification.data, cleared },
});

/**
 * The longest cut of `text` (whole code points, then "…") that `fits`, or
 * undefined when not even "…" does. Bytes grow with every code point kept,
 * so the longest is found by halving.
 */
const longestCut = (
  text: string,
  fits: (cut: string) => boolean
): string | undefined => {
  const points = Array.from(text);
  const cutAt = (kept: number) => `${points.slice(0, kept).join("")}…`;
  if (!fits(cutAt(0))) {
    return undefined;
  }
  let fitting = 0;
  let over = points.length;
  while (over - fitting > 1) {
    const middle = Math.floor((fitting + over) / 2);
    if (fits(cutAt(middle))) {
      fitting = middle;
    } else {
      over = middle;
    }
  }
  return cutAt(fitting);
};

/**
 * The sealed alert's plaintext, `{"v":1,…}` as UTF-8, cut to fit the payload:
 * the body first, then the title; the visible alert and a question's options
 * are never cut. Its sealed size is the same for every device, so it is
 * fitted once per push.
 */
const plaintextOf = (
  notification: Notification,
  cleared: readonly string[]
): Plaintext => {
  const room =
    MAX_PAYLOAD_BYTES -
    byteLength(JSON.stringify(payloadOf(notification, "", cleared)));
  // Base64 writes each 3 bytes as 4 characters, padded to a whole 4.
  const limit = Math.floor(room / 4) * 3 - IV_BYTES - TAG_BYTES;
  const { subtitle, options } = notification.sealed;
  const encode = (title: string, body: string): Plaintext =>
    utf8.encode(
      JSON.stringify({
        v: 1,
        title,
        ...(subtitle ? { subtitle } : {}),
        body,
        ...(options ? { options } : {}),
      })
    );
  const fits = (title: string, body: string) =>
    encode(title, body).length <= limit;
  const whole = notification.sealed;
  if (fits(whole.title, whole.body)) {
    return encode(whole.title, whole.body);
  }
  const shorterBody = longestCut(whole.body, (cut) => fits(whole.title, cut));
  if (shorterBody !== undefined) {
    return encode(whole.title, shorterBody);
  }
  const shorterTitle = longestCut(whole.title, (cut) => fits(cut, "…"));
  if (shorterTitle === undefined) {
    throw new Error("The visible alert alone fills the push.");
  }
  return encode(shorterTitle, "…");
};

/** AES-256-GCM under the device's key: `IV ‖ ciphertext ‖ tag`, base64. */
const seal = async (key: string, plaintext: Plaintext): Promise<string> => {
  const sealer = await crypto.subtle.importKey(
    "raw",
    Buffer.from(key, "base64"),
    "AES-GCM",
    false,
    ["encrypt"]
  );
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, tagLength: TAG_BYTES * 8 },
    sealer,
    plaintext
  );
  return Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64");
};

/** One device's answer from Cawrier. */
export interface PushOutcome {
  readonly name: string;
  /** The pairing is gone (401 or 410) and the device with it. */
  readonly pruned: boolean;
  readonly reason: string | null;
  /** HTTP status, or 0 when Cawrier could not be reached. */
  readonly status: number;
}

export interface PushServices {
  /**
   * Whether artifact `id`, raised at `raisedAt`, still waits on the person
   * and has not been looked at since: a look at the artifact clears its
   * push, never a look at its session.
   */
  readonly artifactWaiting: (id: string, raisedAt: number) => boolean;
  readonly db: DbShape;
  /** Shows an item on the desk tab the person uses, in place of a phone push. */
  readonly desk: (frame: DeskAlertFrame) => void;
  readonly lifetime: HubLifetimeShape;
  /** The one gate every push about a session goes through. */
  readonly notifications: Notifications;
  /** How many of the session's commands still running are servers, as its machine reads them now (core `CONTROL_SESSION_SERVERS`); 0 when it can't say. */
  readonly serving: (
    row: Pick<InstanceRow, "id" | "machineId">
  ) => Promise<number>;
  /** A task as a read shows it; undefined when it cannot be read. */
  readonly task: (
    projectId: string,
    taskId: string
  ) => Promise<{ kind: string | null; title: string } | undefined>;
}

/** Which category an ask goes as: a question, a permission to open, or one Approve may answer. */
/** What Cawrier says of a push it refused, as far as the hub reads it. */
const CAWRIER_REFUSAL = z.object({
  error: z.string().optional(),
  reason: z.string().optional(),
});

/**
 * What a push reads of an ask's payload: its permission request's fields,
 * and the project an ask no session row stands behind names itself (a
 * memory proposal, memory.ts).
 */
const PUSHED_ASK = PermissionRequestFrameSchema.unwrap().partial().extend({
  projectId: z.string().optional(),
});

/**
 * `envelope`'s ask as a push says it: a permission request with its
 * presentation stamped, under its request id, and not one routed to the
 * asker's parent; undefined for any other.
 */
const pushedAskOf = (envelope: ArrivingAsk) => {
  const read = PUSHED_ASK.safeParse(envelope.payload);
  if (!read.success) {
    return;
  }
  const payload = read.data;
  const { presentation } = payload;
  const requestId = envelope.requestId ?? payload.requestId;
  return payload.kind === "permission_request" &&
    presentation &&
    requestId &&
    payload.routedTo !== "parent"
    ? { payload, presentation, requestId }
    : undefined;
};

const askCategory = (
  payload: Partial<PermissionRequestFrame>
): (typeof PUSH_CATEGORIES)[keyof typeof PUSH_CATEGORIES] => {
  const tool = payload.toolName ?? "";
  if (tool === BROWSER_ASK_TOOL) {
    return PUSH_CATEGORIES.browser;
  }
  if (payload.requestKind === "question" || tool === "AskUserQuestion") {
    return PUSH_CATEGORIES.question;
  }
  return OPEN_ONLY_TOOLS.has(tool) || tool.startsWith("mcp__")
    ? PUSH_CATEGORIES.permissionOpenOnly
    : PUSH_CATEGORIES.permission;
};

/**
 * What an ask's push says under its title: a question in its card's order
 * (core ask-card.ts), what waits on it, what changed since the person left
 * (its first paragraph, so the question after it is seen), then the
 * question, the title already saying where it comes from; a permission what
 * waits on it, then its summary.
 */
const askBody = (
  payload: Partial<PermissionRequestFrame>,
  {
    summary,
    detail,
    waits,
  }: { detail?: string; summary: string; waits?: string },
  category: string
): string => {
  if (category !== PUSH_CATEGORIES.question) {
    return [waits, summary].filter(Boolean).join("\n");
  }
  const [since] = askCardOf(payload.input ?? {})?.since?.split("\n\n") ?? [];
  return [detail, since, summary].filter(Boolean).join("\n");
};

/**
 * The options a question push answers with, or undefined when it is opened
 * to be answered: a session's AskUserQuestion (core `questionsOf`, the
 * reading the app's card and the dashboard share) of one single-choice
 * question with one to {@link MAX_INLINE_OPTIONS} options. Several questions,
 * a multi-select (one tap can't say several picks), more options, a look
 * question and one with an option that can't be undone stay Open only.
 */
const inlineOptions = (
  payload: Partial<PermissionRequestFrame>,
  instanceId: string
): PushOption[] | undefined => {
  if (!instanceId) {
    return undefined;
  }
  const questions = questionsOf(payload.toolName ?? "", payload.input ?? {});
  // A look question opens where its pictures are, and one with an option
  // that can't be undone where that option says so (core ask-card.ts).
  const card = askCardOf(payload.input ?? {});
  const opens = card?.questions.some(
    (one) =>
      one.kind === "look" || one.options.some((option) => option.irreversible)
  );
  const options =
    !opens && questions?.length === 1 && !questions[0].multiSelect
      ? questions[0].options
      : [];
  if (options.length === 0 || options.length > MAX_INLINE_OPTIONS) {
    return undefined;
  }
  return options.map((option, index) => ({
    id: String(index),
    label: option.label,
    ...(option.recommended ? { recommended: true as const } : {}),
  }));
};

/**
 * What one push asks of Cawrier beside the pairing: a visible alert under its
 * collapse id, or a background push (`apns-push-type: background`, priority
 * 5) that carries only data.
 */
type PushBody =
  | { collapseId: string; payload: Record<string, unknown> }
  | { pushType: "background"; payload: Record<string, unknown> };

/** "Cawrier did not answer within N s". */
const cawrierSilent = (after: number): string =>
  `Cawrier did not answer within ${secondsOf(after)} s`;

/**
 * One POST to Cawrier for this device, its body made here (a visible alert
 * is sealed per device); never throws. `reason` is Cawrier's sentence, or
 * APNs' reason it passed on; status 0 is no HTTP answer, its reason saying
 * when that was no answer in time.
 */
const post = (
  device: PushDeviceRow,
  body: () => Promise<PushBody>
): Effect.Effect<{ status: number; reason: string | null }> =>
  Effect.tryPromise(body).pipe(
    Effect.flatMap((made) => {
      const sent = JSON.stringify({
        pairingId: device.pairingId,
        expiration: Math.floor(Date.now() / 1000) + EXPIRY_S,
        ...made,
      });
      return boundedWhileLive((alive) =>
        Effect.tryPromise(async (signal) => {
          const response = await fetchHeard(
            `${CAWRIER}/v1/push`,
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${device.secret}`,
                "content-type": "application/json",
              },
              body: sent,
              signal,
            },
            alive
          );
          if (response.ok) {
            return { status: response.status, reason: null };
          }
          const read = CAWRIER_REFUSAL.safeParse(
            await response.json().catch(() => ({}))
          );
          const answer = read.success ? read.data : {};
          return {
            status: response.status,
            reason: answer.reason ?? answer.error ?? null,
          };
        })
      );
    }),
    Effect.catchTag("Unanswered", ({ after }) =>
      Effect.succeed({ status: 0, reason: cawrierSilent(after) })
    ),
    // No HTTP answer: status 0, with no reason to give.
    Effect.orElseSucceed(() => ({ status: 0, reason: null }))
  );

/**
 * Removes a device: Cawrier wipes its pairing first, which frees the
 * purchase's seat, then the hub forgets it. When Cawrier does not take it,
 * the hub still forgets the device and logs why; the seat then frees itself
 * at the pairing's alarm. False when no device has that pairing.
 */
const removeDevice = (
  db: DbShape,
  pairingId: string
): Effect.Effect<boolean> => {
  const device = db.push.devices().find((row) => row.pairingId === pairingId);
  if (!device) {
    return Effect.succeed(false);
  }
  return boundedWhileLive((alive) =>
    Effect.tryPromise(async (signal) => {
      const response = await fetchHeard(
        `${CAWRIER}/v1/unenroll`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${device.secret}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ pairingId }),
          signal,
        },
        alive
      );
      if (response.status === 204) {
        return;
      }
      const read = CAWRIER_REFUSAL.safeParse(
        await response.json().catch(() => ({}))
      );
      const answer = read.success ? read.data : {};
      return `Cawrier answered ${response.status} ${answer.error ?? ""}`;
    })
  ).pipe(
    Effect.catchTag("Unanswered", ({ after }) =>
      Effect.succeed(cawrierSilent(after))
    ),
    Effect.catch(({ cause }) =>
      Effect.succeed(
        `Cawrier not reached: ${cause instanceof Error ? cause.message : String(cause)}`
      )
    ),
    Effect.map((why) => {
      if (why) {
        console.warn(
          `[push] ${device.name}: unenroll — ${why}; removed here, its seat frees at the pairing's alarm`
        );
      }
      return db.push.dropDevice(pairingId);
    })
  );
};

export const createPush = ({
  artifactWaiting,
  db,
  desk,
  lifetime,
  notifications,
  serving,
  task,
}: PushServices) => {
  /**
   * Asks parked now that push took, by request id: a replayed or
   * re-escalated ask is not a new moment. Which it took is kept across a
   * restart too (db `askPushes`): one parked again as the hub starts is not.
   */
  const asked = new Set<string>();
  /** When each collapse id last went out. */
  const recent = new Map<string, number>();
  /** Sessions whose running turn the operator interrupted: its end pushes nothing. */
  const stopped = new Set<string>();
  /** By session: when its last turn ended, and how many of the background tasks it left running may end by themselves ({@link leftRunning}). */
  const leftAt = new Map<string, { at: number; tasks: number }>();
  /** By pairing: the clear count the device was last handed the whole cleared set at. */
  const told = new Map<string, number>();
  /** By pairing: when its last background push went. */
  const backgroundAt = new Map<string, number>();
  /** By pairing: the background push waiting out its gap. */
  const queued = new Map<string, HubTimer>();
  /** Installs whose outcome the person acted on: their item no longer needs them. */
  const settledInstalls = new Set<string>();
  /** Answers by a member in Decision rules he picked again or opened, by collapse id: over, if still held. */
  const seenDecisions = new Set<string>();

  /** Records what Cawrier said for a device: taken, pairing gone (the device goes) or refused. */
  const settle = (
    device: PushDeviceRow,
    status: number,
    reason: string | null
  ): boolean => {
    if (status === 200) {
      db.push.noteResult(device.pairingId, null);
      return false;
    }
    const pruned =
      (status === 401 || status === 410) &&
      db.push.dropDevice(device.pairingId);
    if (!pruned) {
      db.push.noteResult(
        device.pairingId,
        reason ??
          (status ? `Cawrier answered ${status}` : "Cawrier not reached")
      );
    }
    console.warn(
      `[push] ${device.name}: ${status} ${reason ?? ""}${pruned ? " — pairing gone, removed" : ""}`
    );
    return pruned;
  };

  const awake = (): PushDeviceRow[] =>
    db.push.devices().filter((device) => !device.quiet);

  /**
   * Sends one notification to every device that is not quiet (or to the ones
   * given), carrying the cleared ids: a device that takes it has been handed
   * every clear so far. `replacing` are the ids of what it takes the place
   * of, carried with them: the device takes those down as the hub's doing.
   */
  const deliver = Effect.fnUntraced(function* (
    notification: Notification,
    to?: PushDeviceRow[],
    replacing: readonly string[] = []
  ) {
    const devices = to ?? awake();
    const count = notifications.clearCount();
    const cleared = [...new Set([...replacing, ...notifications.carried()])];
    const plaintext = plaintextOf(notification, cleared);
    // Every device at once, each settled as its own answer lands.
    return yield* Effect.forEach(
      devices,
      Effect.fnUntraced(function* (device): Effect.fn.Return<PushOutcome> {
        const { status, reason } = yield* post(device, async () => ({
          collapseId: notification.collapseId,
          payload: payloadOf(
            notification,
            await seal(device.key, plaintext),
            cleared
          ),
        }));
        const pruned = settle(device, status, reason);
        if (status === 200) {
          told.set(device.pairingId, count);
        }
        return { name: device.name, status, reason, pruned };
      }),
      { concurrency: "unbounded" }
    );
  });

  /** Sends now; a push already shown under its collapse id is replaced by it (`apns-collapse-id`). */
  const replace = (
    notification: Notification,
    replacing: readonly string[] = []
  ): void => {
    if (awake().length > 0) {
      notifications.shown(notification.collapseId);
    }
    lifetime.fork(
      `push ${notification.collapseId} replaced`,
      deliver(notification, undefined, replacing)
    );
  };

  /** Collapse ids the device shows as themselves (a burst of one), until they clear: what a quiet update may replace in place. */
  const alone = new Set<string>();
  notifications.onCleared((ids) => {
    for (const id of ids) {
      alone.delete(id);
    }
  });

  /** The burst items arrive into, while it is open. */
  let open: Burst | undefined;
  /**
   * By the collapse id of a burst's push that named several items: its
   * burst, and the items not cleared yet. When the last clears, so does
   * the burst's push.
   */
  const covers = new Map<
    string,
    { at: number; burst: Burst; outstanding: Set<string> }
  >();

  notifications.onCleared((ids, via) => {
    const now = Date.now();
    for (const [id, cover] of covers) {
      if (ids.includes(id) || now - cover.at > COVER_KEPT_MS) {
        covers.delete(id);
        continue;
      }
      for (const item of ids) {
        cover.outstanding.delete(item);
      }
      if (cover.outstanding.size === 0) {
        covers.delete(id);
        notifications.clear([id], via);
      }
    }
  });

  /**
   * Sends `items` for `burst` (one as itself, several under `id`, led by
   * the newest ask among them: `pushOf`), in place of whatever the burst
   * showed before, which the push names in `cawco.cleared` so the device
   * takes it down. `quiet` when the person acted and nothing newly needs
   * them: it updates without a sound, passive.
   */
  const send = (
    burst: Burst,
    items: readonly Arrival[],
    id: string,
    quiet = false
  ): void => {
    const pushed = pushOf(id, items);
    const { lead } = pushed;
    const notification = quiet
      ? { ...pushed.notification, quiet }
      : pushed.notification;
    const replacing =
      burst.showing && burst.showing !== notification.collapseId
        ? [burst.showing]
        : [];
    if (burst.showing) {
      covers.delete(burst.showing);
    }
    const now = Date.now();
    const ids = items.map(idOf);
    for (const one of ids) {
      recent.set(one, now);
    }
    if (items.length > 1) {
      // Each item is outstanding under its own id too: its clear (an ask
      // settled, a session looked at) reaches `covers`.
      for (const one of ids) {
        notifications.shown(one);
      }
      covers.set(notification.collapseId, {
        at: now,
        burst,
        outstanding: new Set(ids),
      });
    }
    for (const one of ids) {
      if (items.length === 1) {
        alone.add(one);
      } else {
        alone.delete(one);
      }
    }
    burst.showing = notification.collapseId;
    burst.shown = items;
    burst.lead = lead;
    console.log(sentLine(notification, ids, lead, replacing));
    replace(notification, replacing);
  };

  /** Shows what of `burst` still needs you, unless the device already shows all of it. */
  const show = (burst: Burst, items: readonly Arrival[]): void => {
    const shown = new Set(burst.shown.map(idOf));
    if (items.every((item) => shown.has(idOf(item)))) {
      return;
    }
    send(burst, items, burst.id);
  };

  /** An item the device was shown that still needs you: an ask still parked, anything else not cleared. */
  const stillShown = (item: Arrival, outstanding: ReadonlySet<string>) =>
    item.notification.data.kind === "ask"
      ? asked.has(item.notification.data.requestId)
      : outstanding.has(idOf(item));

  /**
   * An ask was answered (or otherwise settled): it is over, and leaves the
   * open burst at once. A burst push it led (its buttons) is replaced at
   * once by what is left, under a fresh id and by the same rule: led by the
   * newest ask still parked, else Open only, or the last item as itself;
   * with nothing left it comes down.
   */
  const answered = (requestId: string): void => {
    const id = askCollapseId(requestId);
    open?.items.delete(id);
    settleAtDesk(id);
    const [shownId, cover] =
      [...covers].find(([, one]) => one.burst.lead === id) ?? [];
    if (!(shownId && cover)) {
      return;
    }
    const { burst } = cover;
    const rest = burst.shown.filter(
      (item) => idOf(item) !== id && stillShown(item, cover.outstanding)
    );
    if (rest.length === 0) {
      covers.delete(shownId);
      burst.showing = null;
      burst.shown = [];
      burst.lead = null;
      notifications.clear([shownId], "settled");
      return;
    }
    burst.replaced += 1;
    burst.id = `${needsCollapseId(burst.firstAt)}-${burst.replaced}`;
    console.log(
      `[notify] push ${shownId}: ${id} was answered, replaced by what is left`
    );
    // The person acted: what is left is not new, so it updates quietly.
    send(burst, rest, burst.id, true);
  };

  /**
   * Asks each item of `burst` (only its asks when `ask` is the one that just
   * arrived) whether it still needs you, and each the device doesn't show
   * yet whether the gate lets it through; what fails either leaves the
   * burst for good. Then shows what is left.
   */
  const goOut = async (burst: Burst, ask: Arrival | null): Promise<void> => {
    const entries = [...burst.items].filter(([, item]) => !ask || item.ask);
    const still = await Promise.all(
      entries.map(([, item]) =>
        Promise.resolve()
          .then(item.still)
          .catch(() => true)
      )
    );
    const shown = new Set(burst.shown.map(idOf));
    const live: Arrival[] = [];
    for (const [index, [id, item]] of entries.entries()) {
      if (burst.items.get(id) !== item) {
        continue;
      }
      const over = !still[index];
      if (over) {
        console.log(
          `[notify] push ${id}: over before ${burst.id} went out, not counted`
        );
      }
      const passes =
        over ||
        shown.has(id) ||
        notifications.passes({
          collapseId: id,
          instanceId: item.instanceId,
          landedAt: item.landedAt.getTime(),
        });
      if (over || !passes) {
        burst.items.delete(id);
        continue;
      }
      live.push(item);
    }
    if (ask && !live.includes(ask)) {
      return;
    }
    const going = holdAtDesk(burst, live, shown);
    if (going.length > 0) {
      show(burst, going);
    }
  };

  /**
   * Items held while the person was at a desk, by collapse id: shown there
   * as a desktop notification, and sent to the phone only if they leave
   * while it still needs them ({@link releaseFromDesk}).
   */
  const atDesk = new Map<string, Arrival>();

  /**
   * THE PERSON GATE: with the person here at a desk and a tab there that can
   * show it, each item the device doesn't show yet goes to that tab and is
   * held, leaving its burst; what is left goes on to the phone. The phone in
   * use, or no tab able to show it, holds nothing.
   */
  const holdAtDesk = (
    burst: Burst,
    live: readonly Arrival[],
    shown: ReadonlySet<string>
  ): Arrival[] => {
    const person = notifications.person();
    if (person.state !== "here" || person.inUse?.handheld) {
      return [...live];
    }
    const tab = notifications.deskTab();
    if (!tab) {
      if (live.some((item) => !shown.has(idOf(item)))) {
        console.log(
          `[notify] push ${burst.id}: the person is at a desk, but no tab there can show a desktop notification, so it goes to the phone`
        );
      }
      return [...live];
    }
    const going: Arrival[] = [];
    for (const item of live) {
      const id = idOf(item);
      if (shown.has(id)) {
        going.push(item);
        continue;
      }
      burst.items.delete(id);
      atDesk.set(id, item);
      alertDesk(tab, item);
      console.log(
        `[notify] ${presenceLogWords.heldAtDesk(id)}; shown on tab ${shortId(tab)}`
      );
    }
    return going;
  };

  /** Each desk alert waiting on its tab's answer, by collapse id: the tab, and the deadline's timer. */
  const unanswered = new Map<string, { tab: string; timer: HubTimer }>();

  /**
   * Shows a held item on `tab` and waits {@link DESK_ACK_MS} for its answer:
   * a tab that says nothing is gone, and the item goes on ({@link deskOn}).
   */
  const alertDesk = (tab: string, item: Arrival): void => {
    const id = idOf(item);
    const { sealed } = item.notification;
    lifetime.cancel(unanswered.get(id)?.timer);
    unanswered.set(id, {
      tab,
      timer: lifetime.after("push desk ack missed", DESK_ACK_MS, () => {
        unanswered.delete(id);
        console.log(
          `[notify] push ${id}: tab ${shortId(tab)} did not answer its desk alert in ${DESK_ACK_MS / 1000} s; it is no longer an alert target`
        );
        notifications.dropDeskTab(tab);
        deskOn(id);
      }),
    });
    desk({
      kind: "desk_alert",
      to: tab,
      collapseId: id,
      // An artifact's alerts share its tag: a later one alerts again in the earlier's place.
      renotify: item.notification.data.kind === "artifact",
      title: sealed.title,
      body: sealed.subtitle
        ? `${sealed.subtitle} · ${sealed.body}`
        : sealed.body,
      path: deskPath(item.notification.data),
      session: item.instanceId,
    });
  };

  /**
   * A held item whose tab is gone or refused it, sent to the next place: the
   * next tab that can show it, while the person is still at the desk; else
   * the phone, as long as it landed within one away clock; else it
   * waits on the board.
   */
  const deskOn = (id: string): void => {
    const item = atDesk.get(id);
    if (!item) {
      return;
    }
    const person = notifications.person();
    const tab =
      person.state === "here" && !person.inUse?.handheld
        ? notifications.deskTab()
        : undefined;
    if (tab) {
      console.log(`[notify] push ${id}: shown on tab ${shortId(tab)} instead`);
      alertDesk(tab, item);
      return;
    }
    atDesk.delete(id);
    const age = Date.now() - item.landedAt.getTime();
    if (age > notifications.awayAfter()) {
      console.log(
        `[notify] push ${id}: no tab can show it and it landed ${(age / 60_000).toFixed(1)} min ago; it waits on the board`
      );
      return;
    }
    console.log(
      `[notify] push ${id}: no tab at the desk can show it, so it goes to the phone`
    );
    arrive(item, false);
  };

  /** A tab's answer: taken, or refused (it can't show one), which sends the item on at once. */
  notifications.onDeskAck(({ clientId, collapseId, how }) => {
    const waiting = unanswered.get(collapseId);
    if (waiting?.tab !== clientId) {
      return;
    }
    lifetime.cancel(waiting.timer);
    unanswered.delete(collapseId);
    if (how !== "refused") {
      return;
    }
    console.log(
      `[notify] push ${collapseId}: tab ${shortId(clientId)} can't show a desktop notification; it is no longer an alert target`
    );
    notifications.dropDeskTab(clientId);
    deskOn(collapseId);
  });

  /** A held item that is over: its tab's answer is no longer waited on. */
  const settleAtDesk = (id: string): void => {
    atDesk.delete(id);
    lifetime.cancel(unanswered.get(id)?.timer);
    unanswered.delete(id);
  };

  /**
   * The person left the desk: each held item that still needs them and
   * landed at most one away clock before their last input goes to
   * the phone, through a burst as it would have; older ones wait on the board.
   */
  const releaseFromDesk = (lastInputAt: number): void => {
    const floor = lastInputAt - notifications.awayAfter();
    for (const [id, item] of atDesk) {
      settleAtDesk(id);
      const landed = item.landedAt.getTime();
      if (landed < floor) {
        console.log(
          `[notify] push ${id}: held at the desk, not sent: it landed ${((lastInputAt - landed) / 60_000).toFixed(1)} min before the person stopped`
        );
        continue;
      }
      console.log(
        `[notify] push ${id}: the person is away, so what was held at the desk goes to the phone`
      );
      arrive(item, false);
    }
  };

  notifications.onPerson((now, before) => {
    if (now.state === "away" && before.state === "here") {
      releaseFromDesk(now.lastInputAt ?? Date.now());
    }
  });

  notifications.onCleared((ids) => {
    for (const id of ids) {
      settleAtDesk(id);
    }
  });

  /**
   * A push about session `row`: who it is and `said` where the lock screen
   * shows it, `text`'s first line (else `said`) sealed, under `collapseId`.
   */
  const sessionNotification = (
    row: InstanceRow,
    said: string,
    text: string | undefined,
    collapseId: string
  ): Notification => {
    const project = projectName(row.projectId);
    return {
      shown: alertOf(sessionName(row.id) ?? "A session", project, said),
      sealed: alertOf(boardTitle(row), project, firstLine(text) ?? said),
      category: PUSH_CATEGORIES.turn,
      collapseId,
      group: row.projectId ?? row.id,
      data: {
        kind: "turn",
        instanceId: row.id,
        machineId: row.machineId,
        projectId: row.projectId ?? null,
      },
    };
  };

  /**
   * An item that needs you joins the open burst, or opens one; the burst
   * goes out {@link QUIET_MS} after its last arrival, at most
   * {@link BURST_MS} after its first. An ask goes out at once. With `once`,
   * an item whose collapse id went out a moment ago is that moment: a task
   * moved into a `you` stage twice in it reaches here twice. A push whose every send is news (a
   * session's finished turn) arrives without it.
   */
  const arrive = (item: Arrival, once = true): void => {
    const { collapseId } = item.notification;
    const now = Date.now();
    for (const [id, at] of recent) {
      if (now - at > SAME_MOMENT_MS) {
        recent.delete(id);
      }
    }
    if (once && recent.has(collapseId)) {
      return;
    }
    const burst: Burst = open ?? {
      id: needsCollapseId(now),
      firstAt: now,
      items: new Map(),
      lead: null,
      replaced: 0,
      showing: null,
      shown: [],
    };
    open = burst;
    burst.items.set(collapseId, item);
    if (!item.ask) {
      console.log(`[notify] push ${collapseId}: held for ${burst.id}`);
    }
    lifetime.cancel(burst.timer);
    burst.timer = lifetime.after(
      "push burst sent",
      Math.min(QUIET_MS, burst.firstAt + BURST_MS - now),
      () => {
        if (open === burst) {
          open = undefined;
        }
        lifetime.fork(
          "needs-you push",
          Effect.tryPromise(() => goOut(burst, null))
        );
      }
    );
    if (item.ask) {
      lifetime.fork(
        "ask push",
        Effect.tryPromise(() => goOut(burst, item))
      );
    }
  };

  /** Nobody has looked at the session since `at`: what it pushed about then still needs you. */
  /**
   * The turn's push when it left an artifact waiting on the person: the
   * artifact's ask as its sealed body, under the artifact's own collapse id
   * so a revision's push replaces it, Open only (`CAWCO_TASK_OPEN`,
   * the Open-only category). About no session for the
   * gate: a look at the artifact clears it (`still`), never a look at its
   * session, and its own work running does not hold it, since the artifact
   * waits on the person whatever else runs.
   */
  const artifactLeft = (
    row: InstanceRow,
    left: ArtifactNeed,
    endedAt: Date
  ): boolean => {
    // Answered or looked at within the grace: the turn is an ordinary one.
    if (!artifactWaiting(left.artifactId, left.raisedAt)) {
      return false;
    }
    const project = projectName(row.projectId ?? null);
    arrive(
      {
        ask: false,
        instanceId: null,
        landedAt: endedAt,
        still: () => artifactWaiting(left.artifactId, left.raisedAt),
        notification: {
          shown: alertOf(sessionName(row.id) ?? "A session", project),
          sealed: alertOf(
            boardTitle(row),
            project,
            firstLine(left.ask) ?? NEEDS_YOU
          ),
          category: PUSH_CATEGORIES.taskOpenOnly,
          collapseId: artifactCollapseId(left.artifactId),
          group: row.projectId ?? row.id,
          data: {
            kind: "artifact",
            artifactId: left.artifactId,
            instanceId: row.id,
            machineId: row.machineId,
            projectId: row.projectId ?? null,
          },
        },
      },
      false
    );
    return true;
  };

  const unseenSince = (instanceId: string, at: Date): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    return !(row?.seenAt && row.seenAt.getTime() >= at.getTime());
  };

  /**
   * What the session's turn leaves it waiting on that is its own, in words,
   * or undefined when it waits on the person alone: the work items it
   * delegated still starting or running (a declared wait is a running
   * item's) or queued for a machine, and the open waits on the steps of its
   * plan, whose end wakes it (step-waits.ts). Its background tasks are
   * {@link leftRunning}'s.
   */
  const ownWork = (instanceId: string): string | undefined => {
    const delegates =
      db.liveWorkItemsOf(instanceId).length +
      // A held queued delegate is not at work: it waits on its parent.
      db
        .queuedWorkItems()
        .filter(
          (waiting) =>
            waiting.parentInstanceId === instanceId &&
            waiting.requestUnread === null
        ).length;
    const parts = [
      [delegates, "delegate(s) at work"],
      [db.planWaitsOpen(instanceId), "wait(s) on its plan"],
    ] as const;
    const said = parts
      .filter(([count]) => count > 0)
      .map(([count, what]) => `${count} ${what}`);
    return said.length > 0 ? said.join(", ") : undefined;
  };

  /**
   * The background tasks its harness counts (`wakes`) as the turn that ended
   * at `endedAt` left them: `running`, and how many of those the turn does
   * not wait on (`older`): in a turn the person's own send started, what
   * the turn before left running (a watcher, a long build), since that turn
   * answered them and they wait on the answer.
   */
  const leftRunning = (
    instanceId: string,
    wakes: TurnWakes | undefined,
    endedAt: Date
  ): { older: number; running: number } => {
    const running = wakes?.background ?? 0;
    const before = leftAt.get(instanceId);
    leftAt.set(instanceId, { at: endedAt.getTime(), tasks: running });
    if (running === 0 || !before) {
      return { older: 0, running };
    }
    const { read } = db.latestSends(instanceId);
    const answersThem =
      !!read?.body.origin &&
      byPerson(read.body.origin) &&
      (read.readAt?.getTime() ?? 0) >= before.at;
    return { older: answersThem ? before.tasks : 0, running };
  };

  /**
   * How many of the tasks `left` ({@link leftRunning}) by `row`'s turn that
   * ended at `endedAt` it waits on: never one that only serves, which its
   * machine names now. A session left with servers alone is not at work on
   * any list either (db `noteOnlyServes`).
   */
  const tasksWaitedOn = async (
    row: InstanceRow,
    left: { older: number; running: number },
    endedAt: Date
  ): Promise<number> => {
    if (left.running === 0) {
      return 0;
    }
    const tasks = Math.max(0, left.running - (await serving(row)));
    const last = leftAt.get(row.id);
    if (last?.at === endedAt.getTime()) {
      leftAt.set(row.id, { ...last, tasks });
    }
    if (tasks === 0 && db.planWaitsOpen(row.id) === 0) {
      db.noteOnlyServes(row.id, endedAt);
    }
    return Math.max(0, tasks - left.older);
  };

  /**
   * One background push to a device, carrying the whole cleared set, when it
   * has clears it was not handed yet (a visible push since hands them too).
   */
  const background = Effect.fnUntraced(function* (pairingId: string) {
    const device = awake().find((row) => row.pairingId === pairingId);
    const count = notifications.clearCount();
    if (!device || (told.get(pairingId) ?? 0) >= count) {
      return;
    }
    const cleared = notifications.carried();
    if (cleared.length === 0) {
      return;
    }
    backgroundAt.set(pairingId, Date.now());
    const { status, reason } = yield* post(device, async () => ({
      pushType: "background",
      payload: { aps: { "content-available": 1 }, cawco: { cleared } },
    }));
    settle(device, status, reason);
    if (status === 200) {
      told.set(pairingId, count);
    }
  });

  /** Ids cleared: each awake device gets a background push now, or when its gap since the last is out. */
  notifications.onCleared(() => {
    const now = Date.now();
    for (const { pairingId } of awake()) {
      if (queued.has(pairingId)) {
        continue;
      }
      const wait = Math.max(
        0,
        (backgroundAt.get(pairingId) ?? 0) + BACKGROUND_GAP_MS - now
      );
      queued.set(
        pairingId,
        lifetime.after("push pairing queue", wait, () => {
          queued.delete(pairingId);
          lifetime.fork("background push", background(pairingId));
        })
      );
    }
  });

  /** A routine's push opens its task, or the routine itself while it has none. */
  const routineOpens = (routine: {
    projectId: string;
    routineId: string;
    taskId: string | null;
  }): PushData =>
    routine.taskId
      ? {
          kind: "task",
          instanceId: null,
          machineId: null,
          projectId: routine.projectId,
          taskId: routine.taskId,
        }
      : {
          kind: "routine",
          instanceId: null,
          machineId: null,
          projectId: routine.projectId,
          routineId: routine.routineId,
          runId: null,
        };

  const projectName = (projectId: string | null | undefined): string | null =>
    (projectId ? db.project(projectId)?.name : undefined) ?? null;

  /**
   * A visible push title crosses Cawrier and APNs and shows on a lock screen
   * (App Review 4.5.4), so it never carries what the work said: not the title
   * a session's first message gave it, not a title the agent gave itself, not
   * its folder. Only a name the owner gave it, else "<harness> on <machine>".
   * The real title goes sealed.
   */
  const sessionName = (instanceId: string): string | undefined => {
    const [row] = instanceId ? db.getInstancesByIds([instanceId]) : [];
    if (!row) {
      return undefined;
    }
    const owned = row.titleSource === "owner" ? row.title?.trim() : undefined;
    if (owned) {
      return owned;
    }
    const harness = harnessName(row.harness);
    const host = db
      .machineFacts()
      .find((agent) => agent.machineId === row.machineId)?.hostname;
    return host ? `${harness} on ${machineLabel(host)}` : harness;
  };

  /** An ask's visible name: the owner's title for its session, Caw for a project's conversation, else {@link sessionName}. */
  const askName = (row: AskRow | undefined, instanceId: string): string => {
    const owned = row?.titleSource === "owner" ? row.title?.trim() : undefined;
    if (owned) {
      return owned;
    }
    if (row && isProjectConversation(row, db.conversationOf)) {
      return "Caw";
    }
    return sessionName(instanceId) || "A session";
  };

  /**
   * An ask's visible title: a proposal and a project setting by what they
   * are ("Delegate type proposal", "Project setting"), never by what they say;
   * any other by its session ({@link askName}).
   */
  const askTitle = (
    row: AskRow | undefined,
    payload: Partial<PermissionRequestFrame>,
    instanceId: string
  ): string => {
    if (payload.toolName === DELEGATE_TYPE_PROPOSAL_TOOL) {
      return DELEGATE_TYPE_PROPOSAL_NAME;
    }
    if (payload.toolName === DESIGN_PROPOSAL_TOOL) {
      return DESIGN_PROPOSAL_NAME;
    }
    if (payload.toolName === PROJECT_SETTINGS_TOOL) {
      return PROJECT_SETTING_NAME;
    }
    return askName(row, instanceId);
  };

  return {
    /**
     * The promise edge of a device's removal: Cawrier wipes its pairing,
     * then the hub forgets it (see removeDevice). False when no device has
     * that pairing.
     */
    removeDevice: (pairingId: string): Promise<boolean> =>
      lifetime.run(removeDevice(db, pairingId)),
    /**
     * A session is blocked on you: a permission or a question.
     * Call wherever the ask reaches the operator; a request is pushed once
     * however often it is called.
     */
    onAsk(envelope: ArrivingAsk): void {
      const pushed = pushedAskOf(envelope);
      if (!pushed || asked.has(pushed.requestId)) {
        return;
      }
      const { payload, presentation, requestId } = pushed;
      asked.add(requestId);
      // Taken once, whichever hub took it: one parked again as the hub
      // starts (a design proposal, design-system.ts `start`) was pushed by
      // the hub that first parked it. Its mark goes as its wait ends
      // (server.ts, as an ask settles, its browser is handed back, or the
      // next start finds it parked no more).
      if (!db.askPushes.take(requestId, new Date())) {
        return;
      }
      const instanceId = envelope.instanceId ?? payload.instanceId ?? "";
      const [row] = instanceId ? db.getInstancesByIds([instanceId]) : [];
      // An ask with no session row (a memory proposal) is its project's.
      const projectId = row?.projectId ?? payload.projectId ?? null;
      const project = projectName(projectId);
      // The ask's presentation, stamped as it parked (ask-presentation.ts):
      // the session as the board names it, and the needs-you card's line.
      const { asker } = presentation;
      const category = askCategory(payload);
      const body = askBody(payload, presentation, category);
      const options = inlineOptions(payload, instanceId);
      const browser = payload.toolName === BROWSER_ASK_TOOL;
      arrive({
        ask: true,
        instanceId: instanceId || null,
        landedAt: new Date(),
        still: () => asked.has(requestId),
        notification: {
          shown: alertOf(
            // A proposal and a project setting are named by what they are,
            // never by what they say.
            askTitle(row, payload, instanceId),
            project,
            browser ? BROWSER_ASK_BODY : undefined
          ),
          sealed: {
            ...alertOf(asker, project, body),
            ...(options ? { options } : {}),
          },
          category,
          collapseId: askCollapseId(requestId),
          group: projectId ?? instanceId,
          data: {
            kind: "ask",
            instanceId,
            machineId: envelope.machineId,
            originInstanceId: payload.originInstanceId ?? null,
            projectId,
            requestId,
          },
        },
      });
    },

    /** An ask left the pending list: a later ask can never reuse its id, so its mark goes. */
    onSettled(requestId: string): void {
      asked.delete(requestId);
      answered(requestId);
    },

    /** A turn of the session is under way: a stop asked before it is not this turn's. */
    turnBegan(instanceId: string): void {
      stopped.delete(instanceId);
    },

    /** The operator (or a session for them) interrupted the session: the turn it cuts pushes nothing. */
    interrupted(instanceId: string): void {
      stopped.add(instanceId);
    },

    /**
     * A session's turn ended with its result, and no standing instruction
     * answered it (server.ts, at the turn's end; a turn cut by a restart has
     * no result and never comes here). Pushes when the session is one the
     * person's own that talks with them (core `personsOwn`, roles.ts
     * `talksWithPerson`: no work item, no triage); not stopped by them; and
     * waiting on them, not on work of its own ({@link ownWork} and
     * {@link leftRunning}, read as the turn ends, its servers aside, which
     * its machine names once the wait below is over): that work's end starts its next turn, and the end of the
     * turn that leaves it waiting on nothing pushes. A delegate's and a
     * triage run's turns end all day with nothing for them, and an
     * orchestrator's end each time it waits on its delegates: pushed, each
     * would buzz the phone over a session that is still working (Apple's
     * HIG, Notifications: "Avoid sending multiple notifications for the same
     * thing, even if someone hasn't responded"). A `silent` turn (it
     * ended on no_reply_needed with no text after, server.ts
     * `endsOnNoReply`) has nothing for them and pushes nothing: its push
     * would replace the last turn's, which quoted words, with none.
     * It waits {@link LOOK_GRACE_MS} first: a dashboard or an app that
     * opens the session marks it looked at (`/api/seen` `look`), and then
     * nothing goes. Then it joins the burst, which drops it if the session
     * was looked at meanwhile or the gate finds a client had it in front at
     * any moment since the turn ended. One collapse id per session, never
     * deduplicated: a newer turn's push replaces the older on the device
     * however soon after it comes.
     */
    turnEnded(
      instanceId: string,
      reply: string | undefined,
      endedAt: Date,
      wakes: TurnWakes | undefined,
      silent: boolean,
      left?: ArtifactNeed
    ): void {
      const running = leftRunning(instanceId, wakes, endedAt);
      if (stopped.delete(instanceId) || silent) {
        return;
      }
      const own = ownWork(instanceId);
      const finished = async (): Promise<void> => {
        const [row] = db.getInstancesByIds([instanceId]);
        if (!(row && personsOwn(row) && talksWithPerson(row))) {
          return;
        }
        const tasks = await tasksWaitedOn(row, running, endedAt);
        if (left && artifactLeft(row, left, endedAt)) {
          return;
        }
        if (!unseenSince(instanceId, endedAt)) {
          return;
        }
        if (own || tasks > 0) {
          console.log(
            `[notify] push ${turnCollapseId(instanceId)}: not sent, it waits on its own work (${[own, tasks > 0 ? `${tasks} background task(s) running` : ""].filter(Boolean).join(", ")})`
          );
          return;
        }
        arrive(
          {
            ask: false,

            instanceId,

            landedAt: endedAt,

            still: () => unseenSince(instanceId, endedAt),

            notification: sessionNotification(
              row,
              TURN_ENDED,
              reply,
              turnCollapseId(instanceId)
            ),
          },

          false
        );
      };
      lifetime.after("push look grace", LOOK_GRACE_MS, () => {
        lifetime.fork("turn push", Effect.tryPromise(finished));
      });
    },

    /**
     * A task changed (tasks.ts `listen`). Pushes when it entered a stage of
     * kind `you` by anyone but you.
     */
    taskChanged(event: TaskEvent): void {
      if (event.kind === "changed" || event.actor.mover === "you") {
        return;
      }
      const { projectId, id } = event;
      const at = new Date();
      task(projectId, id)
        .then((view) => {
          if (view?.kind !== "you") {
            return;
          }
          const alert = alertOf(view.title, projectName(projectId));
          // The newest attempt's session, still on the hub: Reply writes to it.
          const [attempt] = db.projectAttempts(projectId, id);
          const [row] = attempt
            ? db.getInstancesByIds([attempt.instanceId])
            : [];
          arrive({
            ask: false,
            instanceId: row?.id ?? null,
            landedAt: at,
            // Moved on (or back) before the burst went out: not counted.
            still: async () => (await task(projectId, id))?.kind === "you",
            notification: {
              shown: alert,
              sealed: alert,
              category: row
                ? PUSH_CATEGORIES.task
                : PUSH_CATEGORIES.taskOpenOnly,
              collapseId: taskCollapseId(projectId, id),
              group: projectId,
              data: {
                kind: "task",
                instanceId: row?.id ?? null,
                machineId: row?.machineId ?? null,
                projectId,
                taskId: id,
              },
            },
          });
        })
        .catch(() => undefined);
    },

    /**
     * A task's wait on a pull request closed unmerged or an Actions run gone
     * red (wait-flags.ts): told once per wait, opening the task. Named by
     * the task's title, as a task in a `you` stage is; what it waits on goes
     * sealed. Counted while the wait still reads flagged (`still`).
     */
    waitFlagged(flagged: {
      /** What it waits on and why it can no longer settle, in one line. */
      line: string;
      projectId: string;
      still: () => boolean | Promise<boolean>;
      target: string;
      taskId: string;
      title: string;
    }): void {
      const { projectId, taskId } = flagged;
      const project = projectName(projectId);
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: flagged.still,
        notification: {
          shown: alertOf(flagged.title, project),
          sealed: alertOf(flagged.title, project, flagged.line),
          category: PUSH_CATEGORIES.taskOpenOnly,
          collapseId: waitFlagCollapseId(projectId, taskId, flagged.target),
          group: projectId,
          data: {
            kind: "task",
            instanceId: null,
            machineId: null,
            projectId,
            taskId,
          },
        },
      });
      console.log(`[push] task ${projectId}/${taskId}: a wait is flagged`);
    },

    /**
     * A design change the person approved is not on the default branch
     * (design-system.ts), closed or refused there: their answer took its ask
     * off every screen, so this says it, under the ask's own collapse id. It
     * opens the session that proposed it, else the project. `line` goes
     * sealed.
     */
    approvalNotIn(said: {
      instanceId: string;
      line: string;
      projectId: string;
      proposal: string;
    }): void {
      const { projectId } = said;
      const [row] = db.getInstancesByIds([said.instanceId]);
      const project = projectName(projectId);
      arrive({
        ask: false,
        instanceId: row?.id ?? null,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf(DESIGN_PROPOSAL_NAME, project),
          sealed: alertOf(DESIGN_PROPOSAL_NAME, project, said.line),
          category: row ? PUSH_CATEGORIES.turn : PUSH_CATEGORIES.needs,
          collapseId: askCollapseId(said.proposal),
          group: projectId,
          data: row
            ? {
                kind: "turn",
                instanceId: row.id,
                machineId: row.machineId,
                projectId,
              }
            : { kind: "project", projectId },
        },
      });
      console.log(`[push] ${said.proposal}: an approved change is not in`);
    },

    /**
     * A defect the hub found in its own code is on no task (law-tasks.ts
     * `unwritten`): the board does not show it, so this does. It opens the
     * defect's open task, else the project. Why goes sealed: it may name a
     * file.
     */
    defectUnwritten({ law, projectId, taskId, why }: Unwritten): void {
      const project = projectName(projectId);
      const collapseId = defectCollapseId(law);
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf(hubFailureWords.defectUnwritten, project),
          sealed: alertOf(
            hubFailureWords.defectUnwritten,
            project,
            hubFailureWords.defectUnwrittenWhy(why)
          ),
          category: taskId
            ? PUSH_CATEGORIES.taskOpenOnly
            : PUSH_CATEGORIES.needs,
          collapseId,
          group: projectId,
          data: taskId
            ? {
                kind: "task",
                instanceId: null,
                machineId: null,
                projectId,
                taskId,
              }
            : { kind: "project", projectId },
        },
      });
      console.log(`[push] ${law} is on no task: arrives as ${collapseId}`);
    },

    /**
     * A routine that needs you (routines.ts, §5.5): a slot that failed
     * twice, three failing slots, its deadline passed with no stop, or a
     * run's question. One push (`CAWCO_TASK`) that opens its task; Reply
     * writes to the run's session while the hub holds it. Named by the
     * routine's name, which its maker gave it, so it goes sealed; the
     * visible title is "Routine".
     */
    routine(run: {
      failed: boolean;
      instanceId: string | null;
      name: string;
      output: string | null;
      projectId: string;
      routineId: string;
      runId: string | null;
      /** Its task; null while it is not filed. */
      taskId: string | null;
    }): void {
      const [row] = run.instanceId
        ? db.getInstancesByIds([run.instanceId])
        : [];
      const project = projectName(run.projectId);
      const body = run.failed ? NEEDS_YOU : "Delivered";
      const { taskId } = run;
      arrive({
        ask: false,
        instanceId: row?.id ?? null,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf("Routine", project, body),
          sealed: alertOf(
            run.name,
            project,
            firstLine(run.output ?? "") || body
          ),
          category:
            row && taskId ? PUSH_CATEGORIES.task : PUSH_CATEGORIES.taskOpenOnly,
          collapseId: `routine-${run.routineId}`,
          group: run.projectId,
          data: taskId
            ? {
                kind: "task",
                instanceId: row?.id ?? null,
                machineId: row?.machineId ?? null,
                projectId: run.projectId,
                taskId,
              }
            : {
                kind: "routine",
                instanceId: row?.id ?? null,
                machineId: row?.machineId ?? null,
                projectId: run.projectId,
                routineId: run.routineId,
                runId: run.runId,
              },
        },
      });
      console.log(
        `[push] routine ${run.routineId} run ${run.runId ?? "none"}: ${run.failed ? "needs you" : "delivered"}`
      );
    },

    /**
     * A session made a routine (routines.ts `announce`): you hear of it once,
     * beside its line on the routine's thread, opening its task. Its
     * name and what it said are the agent's words, so they go sealed; the
     * visible words are "Routine" and "New routine".
     */
    routineMade(made: {
      /** The sealed line under its name: its schedule and when it turns off. */
      line: string;
      name: string;
      projectId: string;
      routineId: string;
      taskId: string | null;
    }): void {
      const project = projectName(made.projectId);
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf("Routine", project, "New routine"),
          sealed: alertOf(made.name, project, made.line),
          category: PUSH_CATEGORIES.taskOpenOnly,
          collapseId: `routine-made-${made.routineId}`,
          group: made.projectId,
          data: routineOpens(made),
        },
      });
      console.log(`[push] routine ${made.routineId}: made, announced`);
    },

    /**
     * A session changed the command a routine's check runs (routines.ts
     * `commandChanged`): beside its line on the routine's thread, opening
     * its task. The routine's name is the agent's words, so it goes sealed;
     * the line is the hub's own, so both say it.
     */
    routineCheckChanged(changed: {
      name: string;
      projectId: string;
      routineId: string;
      taskId: string | null;
    }): void {
      const project = projectName(changed.projectId);
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf("Routine", project, checkWords.changedNote),
          sealed: alertOf(changed.name, project, checkWords.changedNote),
          category: PUSH_CATEGORIES.taskOpenOnly,
          collapseId: `routine-check-${changed.routineId}`,
          group: changed.projectId,
          data: routineOpens(changed),
        },
      });
      console.log(`[push] routine ${changed.routineId}: check changed`);
    },

    /**
     * Fleet watch tells you about a session (fleet-watch.ts): a triage said
     * so, or its project's Caw is off. The session push's shape (opens the
     * session, Reply writes to it); the visible words say "Fleet watch" and
     * "Needs you", the sealed ones the session and what was noticed.
     */
    watchNotice(notice: FleetWatchNotice): void {
      const [row] = db.getInstancesByIds([notice.instanceId]);
      const project = projectName(notice.projectId);
      arrive({
        ask: false,
        instanceId: notice.instanceId,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf("Fleet watch", project, NEEDS_YOU),
          sealed: alertOf(
            row ? boardTitle(row) : "A session",
            project,
            firstLine(notice.title)
          ),
          // A deleted session has no page to open and takes no reply.
          category: row ? PUSH_CATEGORIES.turn : PUSH_CATEGORIES.needs,
          collapseId: `watch-${notice.workspaceId ?? notice.instanceId}-${notice.cause}`,
          group: notice.projectId ?? notice.instanceId,
          data: row
            ? {
                kind: "turn",
                instanceId: notice.instanceId,
                machineId: notice.machineId,
                projectId: notice.projectId,
              }
            : { kind: "needs", count: 1 },
        },
      });
      console.log(`[push] fleet watch ${notice.instanceId}: needs you`);
    },

    /**
     * A session failed to start, or its process died (server.ts
     * `processFailed`). Pushes for the sessions {@link turnEnded} pushes for,
     * the ones the owner started: a delegate's failure is its parent's to
     * hear. Under the session's turn collapse id, so it replaces a finished
     * turn's push and a look at the session takes it down. The visible words
     * say who and "Failed", the sealed ones the reason's first line.
     */
    sessionFailed(instanceId: string, reason: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      if (!(row && personsOwn(row) && talksWithPerson(row))) {
        return;
      }
      arrive(
        {
          ask: false,

          instanceId,

          landedAt: new Date(),

          still: () => true,

          notification: sessionNotification(
            row,
            FAILED,
            reason,
            turnCollapseId(instanceId)
          ),
        },

        false
      );
      console.log(`[push] session ${instanceId}: failed`);
    },

    /**
     * An approved action needs you (actions.ts): it waits for your approval,
     * it failed, or its call may or may not have happened. The permission
     * push's shape, Open only; the visible words say "Approved action" and
     * the state, the sealed ones the connection and `said` (the proposer's
     * reason, or why it failed).
     */
    action(action: {
      connection: string;
      id: string;
      projectId: string;
      said: string;
      state: Extract<ActionState, "proposed" | "failed" | "unknown">;
    }): void {
      const project = projectName(action.projectId);
      const { body, ask } = {
        proposed: { body: NEEDS_YOU, ask: "approve?" },
        failed: { body: "Failed", ask: "it failed" },
        unknown: { body: "May or may not have run", ask: "check it" },
      }[action.state];
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: () => true,
        notification: {
          shown: alertOf("Approved action", project, body),
          sealed: alertOf(
            `${action.connection}: ${ask}`,
            project,
            firstLine(action.said) || body
          ),
          category: PUSH_CATEGORIES.permissionOpenOnly,
          collapseId: `action-${action.id}`,
          group: action.projectId,
          data: {
            kind: "action",
            actionId: action.id,
            projectId: action.projectId,
          },
        },
      });
      console.log(`[push] action ${action.id}: ${action.state}`);
    },

    /**
     * A device asks to pair (hub-auth.ts `asked`): pushed at once and on its
     * own, never folded into a burst, so its Approve and Deny always answer
     * it from the lock screen. Named as its Needs you card names it, with
     * the card's sentence and the code the asking device shows.
     */
    pairing(request: PairingRequest): void {
      const alert = alertOf(
        request.name,
        null,
        pairingWords.asks(request.userCode)
      );
      const collapseId = pairingCollapseId(request.userCode);
      console.log(`[push] pairing ${request.userCode}: sent as ${collapseId}`);
      replace({
        shown: alert,
        sealed: alert,
        category: PUSH_CATEGORIES.pairing,
        collapseId,
        group: "pairing",
        data: { kind: "pairing", userCode: request.userCode },
      });
    },

    /**
     * An install of a machine ended while nobody may be watching (installs.ts):
     * its outcome in its band row's own line (core install.ts `causeLine`:
     * where it failed and why), the machine as the title. It arrives as any
     * item does, so the burst and the person gate decide where it goes (the
     * owner: "the notification primitive is who decides where the
     * notification goes based on activity and presence"). The person's act
     * on the outcome makes it over and takes it down ({@link installSettled}).
     */
    install(install: Install): void {
      const collapseId = installCollapseId(install.id);
      const alert = alertOf(installName(install), null, causeLine(install));
      settledInstalls.delete(install.id);
      console.log(
        `[push] install ${install.id} ${install.state}: arrives as ${collapseId}`
      );
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        // Acted on before its burst went out, or while held at a desk: over.
        still: () => !settledInstalls.has(install.id),
        notification: {
          shown: alert,
          sealed: alert,
          category: PUSH_CATEGORIES.needs,
          collapseId,
          group: "install",
          data: { kind: "install", installId: install.id },
        },
      });
    },

    /**
     * A member in Decision rules answered a card, and its answers are told
     * each time (settling.ts): one push per answer, its title the member
     * and the question, its body the pick and why, sealed. Picked again or
     * opened before it goes, it is over ({@link decidedSeen}).
     */
    decided(decided: Decided): void {
      const collapseId = decidedCollapseId(decided.artifactId, decided.card);
      seenDecisions.delete(collapseId);
      const project = projectName(decided.projectId);
      const title = decidesWords.pushTitle(decided.member, decided.question);
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: () => !seenDecisions.has(collapseId),
        notification: {
          shown: alertOf(decided.member, project, decidesWords.pushShown),
          sealed: alertOf(
            title,
            project,
            decidesWords.pushBody(decided.label, decided.why)
          ),
          category: PUSH_CATEGORIES.taskOpenOnly,
          collapseId,
          group: decided.projectId ?? "decided",
          data: {
            kind: "decided",
            artifactId: decided.artifactId,
            card: decided.card,
            page: decided.page,
            projectId: decided.projectId,
          },
        },
      });
    },

    /** He picked that card again, or opened it: its answer's push comes down. */
    decidedSeen(artifactId: string, card: string): void {
      const collapseId = decidedCollapseId(artifactId, card);
      seenDecisions.add(collapseId);
      open?.items.delete(collapseId);
      settleAtDesk(collapseId);
      notifications.clear([collapseId], "settled");
    },

    /** The person acted on that install's outcome, here or anywhere: it is over, and its push comes down. */
    installSettled(id: string): void {
      settledInstalls.add(id);
      const collapseId = installCollapseId(id);
      open?.items.delete(collapseId);
      settleAtDesk(collapseId);
      notifications.clear([collapseId], "settled");
    },

    /**
     * The hub's sign-in to a fleet MCP server ended without the person
     * (fleet-mcp.ts `#end`): Needs you's item, in its words, its reason
     * (the provider's) sealed. It arrives as any item does, so the burst and
     * the person gate decide where it goes; signed in again before it goes
     * out, it is over ({@link mcpSignedIn}).
     */
    mcpSignInEnded(ended: { at: Date; name: string; why: string }): void {
      const collapseId = mcpCollapseId(ended.name);
      const title = mcpWords.signInAgain(ended.name);
      const body = mcpWords.signInEnded(configurePage("mcp"));
      console.log(
        `[push] ${ended.name}'s sign-in ended: arrives as ${collapseId}`
      );
      arrive({
        ask: false,
        instanceId: null,
        landedAt: ended.at,
        still: () => {
          const row = db.getMcpOauth(ended.name);
          return Boolean(row && !row.tokens && row.endedAt);
        },
        notification: {
          shown: alertOf(title, null, body),
          sealed: alertOf(title, null, `${body}\n${ended.why}`),
          category: PUSH_CATEGORIES.needs,
          collapseId,
          group: "mcp",
          data: { kind: "mcp", server: ended.name },
        },
      });
    },

    /**
     * The hub lost a machine with sessions on it (machine-contact.ts): Needs
     * you's item, in its words. It arrives as any item does; heard from
     * again before it goes out, it is over ({@link machineBack}).
     */
    machineLost(lost: {
      /** The machine the hub runs on (core `contactWords`). */
      hub: boolean;
      machineId: string;
      minutes: number;
      name: string;
      still: () => boolean;
    }): void {
      const collapseId = machineCollapseId(lost.machineId);
      const alert = alertOf(
        contactWords.lostTitle(lost.name, lost.hub),
        null,
        contactWords.lostLine(lost.name, lost.minutes, lost.hub)
      );
      console.log(`[push] ${lost.name} is lost: arrives as ${collapseId}`);
      arrive({
        ask: false,
        instanceId: null,
        landedAt: new Date(),
        still: lost.still,
        notification: {
          shown: alert,
          sealed: alert,
          category: PUSH_CATEGORIES.needs,
          collapseId,
          group: "machine",
          data: { kind: "machine", machineId: lost.machineId },
        },
      });
    },

    /** A lost machine answered again: its push, if it went, comes down. */
    machineBack(machineId: string): void {
      const collapseId = machineCollapseId(machineId);
      open?.items.delete(collapseId);
      settleAtDesk(collapseId);
      notifications.clear([collapseId], "settled");
    },

    /** A fleet MCP server signed in to: an ended sign-in's push, if it went, comes down. */
    mcpSignedIn(name: string): void {
      const collapseId = mcpCollapseId(name);
      open?.items.delete(collapseId);
      settleAtDesk(collapseId);
      notifications.clear([collapseId], "settled");
    },

    /** That pairing was answered, here or anywhere, or expired: its push comes down. */
    pairingSettled(userCode: string): void {
      notifications.clear([pairingCollapseId(userCode)], "settled");
    },

    /** A test: a push to the devices given, quiet ones too; the promise edge of its delivery. */
    async test(devices: PushDeviceRow[]): Promise<{ outcomes: PushOutcome[] }> {
      return {
        outcomes: await lifetime.run(
          deliver(
            {
              shown: alertOf(
                "Test from Caw",
                null,
                "Notifications work. When an agent needs you, it arrives like this."
              ),
              sealed: alertOf(
                "Test from Caw",
                null,
                "Notifications work, end to end encrypted. When an agent needs you, it arrives like this."
              ),
              category: PUSH_CATEGORIES.test,
              collapseId: "test",
              group: "test",
              data: { kind: "test" },
            },
            devices
          )
        ),
      };
    },
  };
};

export type Push = ReturnType<typeof createPush>;

/** What Settings shows of a device; the secret never leaves the hub but for Cawrier, the key never. */
const deviceView = (device: PushDeviceRow) => ({
  id: device.pairingId,
  name: device.name,
  platform: device.platform,
  quiet: device.quiet,
  registeredAt: device.createdAt.getTime(),
  lastSentAt: device.lastSentAt?.getTime() ?? null,
  lastError: device.lastError,
});

/** A pairing id as the app mints it: a lowercase v4 uuid. */
const PAIRING_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
/** A pairing secret: 32 random bytes, base64url without padding. */
const SECRET = /^[A-Za-z0-9_-]{43}$/u;

export const pushRoutes = (db: DbShape, push: Push) =>
  new Elysia()
    // ── Settings: the devices and the test ───────────────────────────────
    .get("/api/push", () => ({ devices: db.push.devices().map(deviceView) }))
    // A test to one device, or without a pairing id to every registered
    // device. Elysia hands an absent body over as `{}`.
    .post(
      "/api/push/test",
      { body: t.Optional(t.Object({ pairingId: t.Optional(t.String()) })) },
      async ({ body }) => {
        const devices = db.push.devices();
        const pairingId = body?.pairingId;
        if (pairingId !== undefined) {
          const device = devices.find((row) => row.pairingId === pairingId);
          return device
            ? await push.test([device])
            : problem(404, {
                code: "device-no-longer-registered",
                detail: "That device is no longer registered.",
              });
        }
        return devices.length > 0
          ? await push.test(devices)
          : problem(409, {
              code: "no-phone-registered-yet",
              detail:
                "No phone is registered yet. Open CawCo on your phone and allow notifications.",
            });
      }
    )
    .put(
      "/api/push/devices/:id",
      { body: t.Object({ quiet: t.Boolean() }) },
      ({ params, body }) =>
        db.push.setQuiet(params.id, body.quiet)
          ? { ok: true }
          : problem(404, {
              code: "device-no-longer-registered",
              detail: "That device is no longer registered.",
            })
    )
    .delete("/api/push/devices/:id", async ({ params }) =>
      (await push.removeDevice(params.id))
        ? { ok: true }
        : problem(404, {
            code: "device-no-longer-registered",
            detail: "That device is no longer registered.",
          })
    )
    // ── The app: register and unregister its pairing (hidden) ────────────
    .post(
      "/api/push/register",
      {
        ...hidden,
        body: t.Object({
          pairingId: t.String(),
          secret: t.String(),
          key: t.String(),
          name: t.String(),
          platform: t.Union([
            t.Literal("ios"),
            t.Literal("ipados"),
            t.Literal("macos"),
          ]),
          quiet: t.Optional(t.Boolean()),
        }),
      },
      ({ body }) => {
        if (!PAIRING_ID.test(body.pairingId)) {
          return problem(400, {
            code: "pairing-id-not-lowercase",
            detail: "The pairing id is not a lowercase v4 uuid.",
          });
        }
        if (!SECRET.test(body.secret)) {
          return problem(400, {
            code: "pairing-secret-not-32",
            detail:
              "The pairing secret is not 32 bytes in base64url (43 characters).",
          });
        }
        if (!KEY.test(body.key)) {
          return problem(400, {
            code: "push-key-not-32",
            detail:
              "The push key is not 32 bytes in padded base64 (44 characters).",
          });
        }
        const device = db.push.putDevice({
          pairingId: body.pairingId,
          secret: body.secret,
          key: body.key,
          name: body.name.trim() || "iPhone",
          platform: body.platform,
          quiet: body.quiet,
        });
        return { ok: true, quiet: device.quiet };
      }
    )
    .post(
      "/api/push/unregister",
      { ...hidden, body: t.Object({ pairingId: t.String() }) },
      async ({ body }) => ({
        ok: true,
        removed: await push.removeDevice(body.pairingId),
      })
    );
