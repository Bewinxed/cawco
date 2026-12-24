import type {
  DeskAck,
  DeskAckHow,
  DeskAlertFrame,
  PersonView,
} from "@cawco/core/notifications";
import { type DeskState, presenceWords } from "@cawco/core/words/presence";
import { MediaQuery } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import {
  failureWords,
  hubData,
  hubReached,
  refusedOrUnreached,
} from "#lib/platform/hub-read.js";
import { keepPrefs, PRESENCE_SETTLED_PREF } from "#lib/platform/prefs.js";
import { stored, unstore } from "#lib/platform/storage.js";
import { goto } from "$app/navigation";
import { page as servedPage } from "$app/state";
import type { FrameOf } from "./hub/frames";
import { conversationHref, type InstanceIndex } from "./links";
import {
  allowDesk,
  type DeskAsk,
  type DeskPermissions,
  declineDesk,
  deskAnswered,
  deskPermissions,
  deskReportOn,
  notifyPermissionNow,
  presenceClientId,
  setDeskReport,
  setDeskThreshold,
} from "./presence";
import { firstRun } from "./stores/first-run.svelte";

/**
 * Where this browser kept a Skip before the pref did: read once and carried
 * into the pref ({@link readDesk}), then deleted.
 */
const LEGACY_SKIP = { key: "cawco-presence-onboarding", value: "skipped" };

/**
 * Tells this browser's other open tabs that its setup is settled, so none
 * asks for what was answered in one.
 */
const SETTLED_CHANNEL = "cawco-presence-settled";
let tabs: BroadcastChannel | undefined;

/** The setup's Allow presses and its Not now, counted: an answer that comes after a later one is let go. */
let presses = 0;

/** A refusal's words; the browser's name the setting. */
interface Refusal {
  readonly message: string;
  readonly title: string;
}

interface PersonState {
  /** This browser's report was answered here, yes or no (presence.ts `deskAnswered`). */
  answered: boolean;
  /** What the ask's own Allow asked for: the ask says it until it leaves (notify-ask.svelte.ts). */
  asked: DeskAsk | null;
  /** A press on its way: Appear away (`away`), the away clock (`clock`), this browser's report (`desk`), a machine by id, or this browser (`allow`). */
  pending: string | null;
  /** This browser's permissions; null until read. */
  permissions: DeskPermissions | null;
  /** The hub's or the browser's refusal of the last press: its words, and what refused. */
  refusal: Refusal | null;
  /** This browser's report was turned on here (presence.ts `deskReportOn`). */
  reportOn: boolean;
  /**
   * This browser's presence setup finished or was skipped here, as its pref
   * keeps it (`PRESENCE_SETTLED_PREF`); null until the page changes it: the
   * served value stands.
   */
  settled: boolean | null;
  /** The machine this browser is on, as the hub tied it; null when none is. */
  thisMachine: string | null;
  /** This browser's permissions were just granted from the ask: it ticks a moment, then leaves. */
  ticked: boolean;
  /** The person as the hub last said; null until read. */
  view: PersonView | null;
}

const state = $state<PersonState>({
  view: null,
  permissions: null,
  pending: null,
  refusal: null,
  asked: null,
  thisMachine: null,
  settled: null,
  ticked: false,
  reportOn: false,
  answered: false,
});

export const person = {
  get view(): PersonView | null {
    return state.view;
  },
  get permissions(): DeskPermissions | null {
    return state.permissions;
  },
  get pending(): string | null {
    return state.pending;
  },
  get refusal(): Refusal | null {
    return state.refusal;
  },
  get asked(): DeskAsk | null {
    return state.asked;
  },
  /**
   * This browser's presence setup finished or skipped: as the server read
   * its pref for the first paint, until this page settles it. The
   * ask at load stands only where it is not.
   */
  get settled(): boolean {
    return state.settled ?? servedPage.data.presenceSettled === true;
  },
  get ticked(): boolean {
    return state.ticked;
  },
};

/** The hub's word on the person: a frame, or a press's answer. Its away clock is Idle Detection's threshold. */
function takePerson(view: PersonView): void {
  state.view = view;
  setDeskThreshold(view.awayAfterMs);
}

/** Kept for the next load and told to the other tabs: this browser's presence setup is settled. */
function settle(): void {
  if (state.settled === true) {
    return;
  }
  state.settled = true;
  keepPrefs({ [PRESENCE_SETTLED_PREF]: "1" });
  tabs?.postMessage(null);
}

/** Hears a setup settled in another tab of this browser; returns its stop. */
export function startSettled(): () => void {
  const opened = new BroadcastChannel(SETTLED_CHANNEL);
  tabs = opened;
  opened.onmessage = async () => {
    state.settled = true;
    state.reportOn = deskReportOn();
    state.answered = deskAnswered();
    if (state.permissions) {
      state.permissions = await deskPermissions();
    }
  };
  return () => {
    opened.close();
    tabs = undefined;
  };
}

/** The last press's refusal goes with the next press, and the ask it stood on with it. */
function clearRefusal(): void {
  if (state.refusal) {
    state.refusal = null;
    state.asked = null;
  }
}

/** This browser's own state (its report, its answer), read as the client starts. */
export function readDesk(): void {
  if (stored("local", LEGACY_SKIP.key) === LEGACY_SKIP.value) {
    settle();
  }
  unstore("local", LEGACY_SKIP.key);
  state.reportOn = deskReportOn();
  state.answered = deskAnswered();
}

/**
 * A `person` frame: the person, whole. The greeting's names the machine
 * the hub ties this socket's address to, and with it this browser's
 * permissions land: alone, the ask would flash on a computer whose
 * agent already reads it.
 */
export async function takePersonFrame(frame: FrameOf<"person">): Promise<void> {
  takePerson(frame.person);
  if (frame.thisMachine === undefined) {
    return;
  }
  const permissions = await deskPermissions();
  state.thisMachine = frame.thisMachine;
  state.permissions = permissions;
  // Nothing left to ask here: the setup was finished before. A phone is
  // never asked, so nothing is settled there.
  if (!(onPhone() || person.settled || leftToAsk())) {
    settle();
  }
}

/** Runs one press against the hub: its answer is the view, its refusal said in words. */
async function press(key: string, view: Promise<PersonView>): Promise<void> {
  state.pending = key;
  clearRefusal();
  try {
    takePerson(await view);
  } catch (error) {
    state.refusal = {
      message: failureWords(error),
      title: presenceWords.refused,
    };
  } finally {
    state.pending = null;
  }
}

/** Appear away on or off: agents go quiet and the phone gets pushes while it is on. */
export const setAppearAway = (on: boolean): Promise<void> =>
  press("away", hubData(hub.api.person.away.post({ on }), refusedOrUnreached));

/** The away clock, ms: how long without input on any device before the person is away. */
export const setAwayAfter = (awayAfterMs: number): Promise<void> =>
  press(
    "clock",
    hubData(
      hub.api.person["away-clock"].post({ awayAfterMs }),
      refusedOrUnreached
    )
  );

/** Whether a machine's desktop counts toward whether the person is here. */
export const setMachineCounts = (
  machineId: string,
  counts: boolean
): Promise<void> =>
  press(
    machineId,
    hubData(
      hub.api.person.devices({ machineId }).post({ counts }),
      refusedOrUnreached
    )
  );

/** How long the ask's tick stands before it leaves. */
const TICK_MS = 2400;

/**
 * This computer's CawCo agent, as the hub lists it (its agent could read
 * its desktop, `activityReadable`): the one the hub ties this browser to by
 * the address it asks from. Undefined when none is.
 */
const agentHere = () =>
  state.thisMachine === null
    ? undefined
    : (state.view?.devices ?? []).find(
        (device) => device.id === state.thisMachine
      );

/** What says whether the person is at this computer: its CawCo agent, this browser's Idle Detection, or nothing. */
const deskSource = (): "agent" | "browser" | "none" => {
  if (agentHere()) {
    return "agent";
  }
  return state.permissions?.idle === "unsupported" ? "none" : "browser";
};

/** Nothing to ask a browser for. */
const NO_ASK: DeskAsk = { agent: null, idle: false, notify: false };

/**
 * What this browser is still to be asked for, nothing on before the yes:
 * notifications while still to answer; and this computer's agent's report
 * while it is off (its agent can read the desktop), else this browser's Idle
 * Detection while not yet answered here and not blocked. Never on a phone
 * or tablet: the hub shows an alert on a computer's tab alone (hub
 * notifications.ts `deskTab`), and the app is what reaches a phone.
 */
export const deskAsks = (): DeskAsk => {
  if (onPhone()) {
    return NO_ASK;
  }
  const { permissions } = state;
  const source = deskSource();
  const agent = agentHere();
  return {
    agent: source === "agent" && agent && !agent.counts ? agent.name : null,
    idle:
      source === "browser" && permissions?.idle !== "denied" && !state.answered,
    notify: permissions?.notify === "default",
  };
};

/** This browser is still to be asked for something. */
export const leftToAsk = (): boolean => {
  const ask = deskAsks();
  return ask.agent !== null || ask.idle || ask.notify;
};

/**
 * This device's report of whether the person is at this computer, as the
 * presence menu says it: on (its agent's report, or this browser's, turned
 * on by the person), off, blocked in the browser's site settings, or
 * unavailable (no agent here and no Idle Detection: Safari, Firefox, Brave).
 */
export const deskState = (): DeskState => {
  const source = deskSource();
  if (source === "agent") {
    return agentHere()?.counts ? "on" : "off";
  }
  if (source === "none") {
    return "unavailable";
  }
  if (state.permissions?.idle === "denied") {
    return "blocked";
  }
  return state.permissions?.idle === "granted" && state.reportOn ? "on" : "off";
};

/**
 * The presence menu's switch, on the person's press: this computer's
 * agent's report on or off on the hub; else this browser's, on asking the
 * browser where it still may and starting it, off stopping it, either kept.
 * A refusal names the setting and where to turn it on.
 */
export async function setAtComputer(on: boolean): Promise<void> {
  const agent = deskSource() === "agent" ? state.thisMachine : null;
  if (agent) {
    await setMachineCounts(agent, on);
    return;
  }
  state.pending = "desk";
  clearRefusal();
  try {
    state.permissions = await setDeskReport(on);
    state.reportOn = deskReportOn();
    state.answered = deskAnswered();
    if (on) {
      state.refusal = blockedHere();
    }
  } catch (error) {
    state.refusal = {
      message: error instanceof Error ? error.message : String(error),
      title: presenceWords.notAsked,
    };
  } finally {
    state.pending = null;
  }
}

/**
 * Site settings this browser blocks for CawCo, by the names it shows them:
 * Idle Detection only where it counts ({@link deskAsks}' rule),
 * notifications always.
 */
const blockedNames = (after: DeskPermissions): string[] => [
  ...(after.notify === "denied"
    ? [presenceWords.notifications(after.place)]
    : []),
  ...(after.idle === "denied" && deskSource() === "browser"
    ? [presenceWords.deviceUse]
    : []),
];

/**
 * What this browser blocks and where to turn it on; null when nothing is,
 * and on a phone, which is asked for nothing ({@link deskAsks}).
 */
export const blockedHere = (): Refusal | null => {
  const { permissions } = state;
  const names = permissions && !onPhone() ? blockedNames(permissions) : [];
  if (!permissions || names.length === 0) {
    return null;
  }
  return {
    title: presenceWords.blocked(names),
    message: presenceWords.unblock(permissions.place, names.length > 1),
  };
};

/** Turns on the report of the CawCo agent on `machineId`; its refusal in words, null once it is on. */
async function countAgent(machineId: string): Promise<Refusal | null> {
  try {
    takePerson(
      await hubData(
        hub.api.person.devices({ machineId }).post({ counts: true }),
        refusedOrUnreached
      )
    );
    return null;
  } catch (error) {
    return { title: presenceWords.refused, message: failureWords(error) };
  }
}

/**
 * Asks this browser, on the person's press, for what is left to ask
 * ({@link deskAsks}): from the ask at load (`ask`) or the presence menu
 * (`menu`), with the browser's own prompts. A refusal names each setting it
 * blocks and where to turn it on. A prompt closed with no answer leaves the
 * ask standing.
 */
export async function allowHere(from: "ask" | "menu"): Promise<void> {
  const ask = deskAsks();
  presses += 1;
  const mine = presses;
  state.asked = from === "ask" ? ask : null;
  state.pending = "allow";
  state.refusal = null;
  // The browser's prompts first, in the press itself (presence.ts).
  const allowed = allowDesk(ask);
  const agent = ask.agent === null ? null : state.thisMachine;
  try {
    const permissions = await allowed;
    if (mine !== presses) {
      // Not now was pressed while the browser's prompt stood.
      state.permissions = permissions;
      return;
    }
    const refused = agent ? await countAgent(agent) : null;
    state.permissions = permissions;
    state.reportOn = deskReportOn();
    state.answered = deskAnswered();
    if (!leftToAsk()) {
      settle();
    }
    state.refusal = refused ?? blockedHere();
    if (state.refusal || state.asked === null) {
      return;
    }
    if (leftToAsk()) {
      state.asked = null;
      return;
    }
    state.ticked = true;
    setTimeout(closeAsk, TICK_MS);
  } catch (error) {
    state.refusal = {
      message: error instanceof Error ? error.message : String(error),
      title: presenceWords.notAsked,
    };
  } finally {
    if (mine === presses) {
      state.pending = null;
    }
  }
}

/** The ask leaves, its answer given: its tick or its refusal was read. */
export function closeAsk(): void {
  state.ticked = false;
  state.refusal = null;
  state.asked = null;
}

/** Not now: this browser is not asked again; the presence menu still offers it. */
export function skipHere(): void {
  presses += 1;
  state.pending = null;
  // A report turned on here before is not what was asked about: it stays.
  if (deskAsks().idle) {
    declineDesk();
    state.reportOn = false;
    state.answered = true;
  }
  settle();
  closeAsk();
}

/**
 * The ask at load stands: once this browser's permissions are read, while
 * something is still to ask here and it was never answered, and past its own
 * Allow until that is done with. A new hub's onboarding is never
 * interrupted: the ask waits until it is over.
 */
export const askStands = (): boolean =>
  state.asked !== null ||
  (state.permissions !== null &&
    !person.settled &&
    !firstRun.owed &&
    !firstRun.leaving &&
    leftToAsk());

const phoneQuery = new MediaQuery("(pointer: coarse) and (hover: none)");
/**
 * The dashboard is on a phone (a touch screen with no hover): the
 * presence words name the phone, its touches and its lock rather than this
 * computer's keys, pointer and tabs.
 */
export const onPhone = (): boolean => phoneQuery.current;

/** This tab's answer to a desk alert it was named for: the hub sends the item on when none comes. */
const answerDesk = (collapseId: string, how: DeskAckHow): void => {
  const ack: DeskAck = { clientId: presenceClientId(), collapseId, how };
  hubReached(
    hub.api.presence["desk-ack"].post(ack, { fetch: { keepalive: true } })
  ).catch((error: unknown) => {
    // Unanswered, the hub sends it to the next place itself.
    console.warn("[cawco] desk alert not answered:", error);
  });
};

/**
 * A desk alert for this tab: shown as a desktop notification while this
 * browser allows them and the person is not on this tab (visible and
 * focused, its Needs you already shows it), the hub's words as they are; a
 * click brings the tab forward at the session it is about. Each is
 * answered: shown, seen in the page, or refused when this browser may not
 * show one, so the hub sends it to the next place.
 */
export function showDeskAlert(
  frame: DeskAlertFrame,
  index: InstanceIndex
): void {
  if (frame.to !== presenceClientId()) {
    return;
  }
  if (notifyPermissionNow() !== "granted") {
    answerDesk(frame.collapseId, "refused");
    return;
  }
  if (document.visibilityState === "visible" && document.hasFocus()) {
    answerDesk(frame.collapseId, "page");
    return;
  }
  // MDN: `renotify` "specifying whether the user should be notified after a
  // new notification replaces an old one"; it needs the tag, which is always set.
  const shown = new Notification(frame.title, {
    body: frame.body,
    tag: frame.collapseId,
    renotify: frame.renotify,
  });
  answerDesk(frame.collapseId, "notification");
  shown.onclick = () => {
    window.focus();
    shown.close();
    goto(
      frame.path ??
        (frame.session ? conversationHref(frame.session, index) : "/")
    ).catch(() => undefined);
  };
}
