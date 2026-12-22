/**
 * Who this browser is to the hub (hub hub-auth.ts), and what waits on the
 * person: the pairings other devices asked for, the machines waiting to be
 * admitted. Read from `GET /api/auth` as the app opens and whenever its
 * socket closes (a hub that turned pairing on closes every socket of a
 * browser it no longer knows), and kept current by the hub's `hub_auth`
 * frames.
 *
 * A browser that must pair shows the pairing screen instead of the app: it
 * asks the hub for a code (RFC 8628 §3.1), shows it, and polls (§3.4). The
 * person approves it on a paired device; the answer sets this
 * browser's cookie (HttpOnly, so no script here ever holds the token) and
 * binds the key this page asked with (page-key.ts), and the app opens. A
 * paired browser whose page lost its key is let in again the same way, and
 * stays the device it was.
 */
import { QUIET_MS, readWithin } from "@cawco/core/bounded";
import type {
  CallerKind,
  HubAuthFrame,
  HubAuthMode,
  HubAuthState,
  HubListens,
  PairingPoll,
  PairingRequest,
  PairingStart,
  WaitingMachine,
} from "@cawco/core/hub-auth";
import { WAY_IN_FRAGMENT } from "@cawco/core/hub-auth";
import { KeptPairingSchema } from "#lib/cawco/stored-shapes.js";
import { hub } from "#lib/platform/hub.js";
import {
  failureWords,
  hubAsk,
  hubData,
  hubDone,
  hubRefusal,
} from "#lib/platform/hub-read.js";
import { leaveThePage } from "#lib/platform/leaving.js";
import { bringPageKey, makePageKey, pageKey } from "#lib/platform/page-key.js";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";
import { heardFrame, heardSince, readLeaves } from "./heard";
import { servedNeeds } from "./served-needs";

/** Where pairing stands for this browser. */
export type PairingStage =
  | { kind: "idle" }
  | { kind: "asking" }
  /** Opened by a one-time link (`cawco open`), which the hub is being handed. */
  | { kind: "entering" }
  /** That link had been used, or had lapsed. */
  | { kind: "spent" }
  | {
      kind: "waiting";
      expiresAt: number;
      userCode: string;
      /** What a QR beside the code carries (core `PairingStart`). */
      verificationUriComplete: string;
    }
  | { kind: "denied" | "expired" }
  | { kind: "failed"; message: string };

export const hubAuth = $state<{
  /** The hub requires paired devices, and offers no switch for it. */
  alwaysPairs: boolean;
  caller: CallerKind;
  device: { id: string; name: string } | null;
  /** Whether `/api/auth` has answered this page once. */
  known: boolean;
  /** Whether other devices can reach the hub at all. */
  listens: HubListens;
  mode: HubAuthMode;
  pairing: PairingStage;
  requests: PairingRequest[];
  waiting: WaitingMachine[];
  /** A `hub_auth` frame came: `requests` and `waiting` are the hub's word, not the first paint's read. */
  listed: boolean;
}>({
  alwaysPairs: false,
  caller: "owner",
  device: null,
  known: false,
  listens: "network",
  mode: "trusted",
  pairing: { kind: "idle" },
  requests: [],
  waiting: [],
  listed: false,
});

/**
 * Whether a browser whose page's server asked the hub so must pair before
 * the app opens: neither the person's paired device nor a project's browser
 * an agent drives, which its machine's dashboard door signs in (core
 * `BROWSER_PASS_SCHEME`). The server has the browser's cookies alone, so a
 * paired browser is a `reader` to it, and the app is drawn: whether its page
 * holds its key is the page's to say ({@link mustPair}).
 */
export const pairsFirst = ({
  mode,
  caller,
}: Pick<HubAuthState, "caller" | "mode">): boolean =>
  mode === "pairing" &&
  caller !== "owner" &&
  caller !== "reader" &&
  caller !== "browser";

/** This browser must pair before the app opens, by the hub's word to this page, which showed it its key (page-key.ts). */
export const mustPair = (): boolean =>
  hubAuth.known && (hubAuth.caller === "reader" || pairsFirst(hubAuth));

/** Whether the app's socket would be refused as the server drew it: a paired browser whose page holds no key yet, which {@link readAuth} settles first. */
export const lacksKey = (auth: HubAuthState | null): boolean =>
  auth?.caller === "reader" && pageKey() === null;

/**
 * What the hub said this request is, read when `mark` was heard: the mode
 * only while no `hub_auth` frame came since ({@link heardSince}).
 */
function takeAuth(state: HubAuthState, mark: number): void {
  if (!heardSince("hub_auth", mark)) {
    hubAuth.mode = state.mode;
    hubAuth.alwaysPairs = state.alwaysPairs;
    hubAuth.listens = state.listens;
  }
  hubAuth.caller = state.caller;
  hubAuth.device = state.device;
  hubAuth.known = true;
}

/** The hub's frame: the mode, the pairings and machines waiting on the person. */
export function takeAuthFrame(frame: HubAuthFrame): void {
  heardFrame("hub_auth");
  hubAuth.mode = frame.mode;
  hubAuth.alwaysPairs = frame.alwaysPairs;
  hubAuth.listens = frame.listens;
  hubAuth.requests = frame.requests;
  hubAuth.waiting = frame.waiting;
  hubAuth.listed = true;
}

/** The pairings other devices ask for, by the hub's frame: their codes are read by no cookie alone, so the first paint has none. */
export const pairingRequests = (): PairingRequest[] => hubAuth.requests;

/** The machines waiting to be admitted, as drawn: the hub's frame's, else the first paint's read. */
export const waitingMachines = (): WaitingMachine[] =>
  hubAuth.listed
    ? hubAuth.waiting
    : (servedNeeds()?.admissions ?? hubAuth.waiting);

/** `/api/auth`'s answer to this page; null for none within {@link QUIET_MS}. */
async function askAuth(): Promise<HubAuthState | null> {
  const read = await readWithin(QUIET_MS, (signal) =>
    hubAsk(hub.api.auth.get({ fetch: { signal } }))
  );
  return read.kind === "answered" && read.value.ok ? read.value.value : null;
}

let reading: Promise<void> | null = null;

/**
 * Reads `/api/auth` again; one read at a time, let go after
 * {@link QUIET_MS} with no answer (its connection died with the page
 * asleep), so the next one is asked rather than joined to it.
 */
export function readAuth(): Promise<void> {
  reading ??= (async () => {
    try {
      const mark = readLeaves();
      let read = await askAuth();
      // A paired browser whose page's key the hub does not know: it may bring
      // it, once, or another tab just did (page-key.ts).
      if (
        read?.caller === "reader" &&
        (read.claimable || pageKey() !== null) &&
        (await bringPageKey())
      ) {
        read = (await askAuth()) ?? read;
      }
      if (read) {
        takeAuth(read, mark);
      }
    } catch {
      // The hub out of reach: the connection band says so, and the next close reads again.
    } finally {
      reading = null;
    }
  })();
  return reading;
}

let polling: ReturnType<typeof setTimeout> | undefined;

/**
 * The pairing this tab asked for, kept in the tab's own storage (DESIGN.md,
 * The Work Outlives Its Surface Rule): a reload shows the same code while it
 * is still valid and goes on polling for it, never minting another, and a
 * denial or an expiry is said again until the person starts over. The device
 * code is this browser's own handle on its ask (RFC 8628 §3.2), the one
 * thing it polls with; the token the approval sets is an HttpOnly cookie,
 * never kept here.
 */
const KEPT = "cawco:pairing";

export interface KeptPairing {
  deviceCode?: string;
  /** Seconds between polls, as the hub last asked. */
  interval?: number;
  stage: PairingStage;
}

const keep = (kept: KeptPairing | null) =>
  kept ? writeJson(KEPT, kept, "session") : unstore("session", KEPT);

/** Sets the stage, and keeps it with what polls it. */
function stageTo(
  stage: PairingStage,
  poll?: { deviceCode: string; interval: number }
): void {
  hubAuth.pairing = stage;
  keep(
    stage.kind === "asking" || stage.kind === "entering"
      ? null
      : { stage, ...poll }
  );
}

/**
 * Where this tab's pairing stood before a reload, brought back: a code
 * still valid is shown and polled again; a denial or an expiry is said
 * again. False when there is nothing to bring back, so a code is asked for.
 */
export function resumePairing(): boolean {
  const kept = readJson(KEPT, KeptPairingSchema.nullable(), null, "session");
  if (
    !kept ||
    kept.stage.kind === "idle" ||
    kept.stage.kind === "asking" ||
    kept.stage.kind === "entering"
  ) {
    return false;
  }
  const { stage } = kept;
  if (stage.kind !== "waiting") {
    hubAuth.pairing = stage;
    return true;
  }
  if (!kept.deviceCode || stage.expiresAt <= Date.now()) {
    stageTo({ kind: "expired" });
    return true;
  }
  hubAuth.pairing = stage;
  pollFor(kept.deviceCode, (kept.interval ?? 5) * 1000);
  return true;
}

/** The app opens in place of the pairing screen: paired, or no longer asked to pair. */
function openApp(): void {
  keep(null);
  leaveThePage(() => location.reload());
}

/**
 * Whether the hub stopped asking this browser to pair (paired devices no
 * longer required: its asks ended with them), and the app opens.
 */
async function pairingOver(): Promise<boolean> {
  await readAuth();
  if (mustPair()) {
    return false;
  }
  openApp();
  return true;
}

/**
 * The one-time way in this page was opened with (`cawco open`, the
 * installer's link), taken out of its address: a used link left there would
 * be copied, kept and opened again. Null for a page opened without one.
 */
export function takeWayIn(): string | null {
  const token = new URLSearchParams(location.hash.slice(1)).get(
    WAY_IN_FRAGMENT
  );
  if (token === null) {
    return null;
  }
  history.replaceState(
    history.state,
    "",
    `${location.pathname}${location.search}`
  );
  return token;
}

/** The hub's status for a way in that was used, or lapsed (hub hub-auth.ts, `way-in-spent`). */
const WAY_IN_GONE = 410;

/** Hands the hub the way in this page was opened with: this browser is paired and the app opens, or the link is said to be spent. */
export async function enterByLink(token: string): Promise<void> {
  stageTo({ kind: "entering" });
  makePageKey();
  try {
    const answer = await hubAsk(hub.api.pair.enter.post({ token }));
    if (answer.ok) {
      openApp();
      return;
    }
    if (!(await pairingOver())) {
      stageTo(
        answer.refused.response?.status === WAY_IN_GONE
          ? { kind: "spent" }
          : {
              kind: "failed",
              message: hubRefusal(answer.refused).message,
            }
      );
    }
  } catch (error) {
    stageTo({ kind: "failed", message: failureWords(error) });
  }
}

/** Asks the hub for a code and waits for the person's answer. */
export async function startPairing(): Promise<void> {
  clearTimeout(polling);
  stageTo({ kind: "asking" });
  makePageKey();
  let started: PairingStart;
  try {
    started = await hubData(hub.api.pair.post({ kind: "browser" }));
  } catch (error) {
    if (!(await pairingOver())) {
      stageTo({ kind: "failed", message: failureWords(error) });
    }
    return;
  }
  stageTo(
    {
      kind: "waiting",
      userCode: started.userCode,
      expiresAt: Date.now() + started.expiresIn * 1000,
      verificationUriComplete: started.verificationUriComplete,
    },
    { deviceCode: started.deviceCode, interval: started.interval }
  );
  pollFor(started.deviceCode, started.interval * 1000);
}

/** Polls the hub for the answer to `deviceCode` every `interval` ms (RFC 8628 §3.4). */
function pollFor(deviceCode: string, every: number): void {
  clearTimeout(polling);
  let interval = every;
  const poll = async () => {
    let answer: PairingPoll;
    try {
      answer = await hubData(hub.api.pair.poll.post({ deviceCode }));
    } catch {
      // A poll that did not reach the hub: the next one asks again.
      polling = setTimeout(poll, interval);
      return;
    }
    switch (answer.status) {
      case "approved":
        // The cookie came with this answer: the app opens as this device.
        openApp();
        return;
      case "access_denied":
        stageTo({ kind: "denied" });
        return;
      case "expired_token":
        if (!(await pairingOver())) {
          stageTo({ kind: "expired" });
        }
        return;
      case "slow_down":
        interval += 5000;
        if (hubAuth.pairing.kind === "waiting") {
          stageTo(hubAuth.pairing, { deviceCode, interval: interval / 1000 });
        }
        break;
      case "authorization_pending":
        break;
    }
    polling = setTimeout(poll, interval);
  };
  polling = setTimeout(poll, interval);
}

/** The person's answer to another device's pairing, by the code it shows. */
export const answerPairing = (userCode: string, approve: boolean) =>
  hubDone(
    approve
      ? hub.api.pair.requests({ userCode }).approve.post()
      : hub.api.pair.requests({ userCode }).deny.post()
  );

/** The person's answer to a machine waiting to be admitted. */
export const answerMachine = (machineId: string, admit: boolean) =>
  hubDone(
    admit
      ? hub.api.machines.waiting({ machineId }).admit.post()
      : hub.api.machines.waiting({ machineId }).refuse.post()
  );

/**
 * Turns the setting on or off. On, this browser is the first paired device:
 * the answer sets its cookie, and the hub closes every socket it no longer
 * trusts, this tab's among them, which opens again as this device.
 */
export async function setPairingRequired(required: boolean): Promise<void> {
  if (required) {
    makePageKey();
  }
  await hubDone(hub.api.auth.pairing.put({ required, kind: "browser" }));
  await readAuth();
}
