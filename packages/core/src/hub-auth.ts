/**
 * Who calls the hub, as both ends name it (hub hub-auth.ts holds the rules).
 *
 * The hub runs in one of two modes, one fleet setting ("Require paired
 * devices", on from a new hub's first start; a hub from before that began
 * with it off):
 *
 * - **trusted**: being on the network is enough for the person's own
 *   devices. A request with no credential is the person.
 * - **pairing**: every request is the person only with a paired device's
 *   token, a session only with its credential, a machine only with its key's
 *   proof; anything else is anonymous and reaches only the routes listed for
 *   it.
 *
 * In both, a request that presents a session credential is that session and
 * never the person, and one that presents a browser pass
 * ({@link BROWSER_PASS_SCHEME}) is an agent's browser and never the person.
 *
 * A machine proves its key without sending it (machine-key.ts). Nothing here
 * reads a file or a key: the dashboard's pages import it.
 */

import { isPersonPass } from "./preview/routes";

/**
 * Where the hub answers: this computer alone (`here`), or the networks it is
 * on. The hub's own record of it is hub-listens.ts's; the type is here because
 * a page imports this file and that one reads the disk.
 */
export type HubListens = "here" | "network";

/** Which way the hub admits callers. */
export type HubAuthMode = "trusted" | "pairing";

/**
 * What a request is to the hub. `reader`: a paired browser's cookie with no
 * page key beside it (page-key.ts), which reads what a browser asks for with
 * no script (hub cookie-reads.ts) and does nothing: every port of the
 * browser's host is sent that cookie. `browser`: a page in a project's browser an
 * agent drives, which acts as an agent of its project and never does the
 * person's own acts (hub hub-auth.ts `browserReaches`, person-acts.ts).
 */
export type CallerKind =
  "owner" | "reader" | "session" | "machine" | "browser" | "anonymous";

/**
 * The `Authorization` scheme of a browser pass: what the agent's dashboard
 * door (agent browser/dashboard-door.ts) puts on every request a project's
 * browser makes to the dashboard, in place of whatever the page sent. A
 * request that carries it is that browser's, whatever else it carries, and
 * one whose pass the hub does not verify is refused everywhere.
 */
export const BROWSER_PASS_SCHEME = "Browser";

/**
 * What a machine's agent is handed for one of its browsers
 * (`GET /api/browser-passes/:key`): the pass its dashboard door stamps, and
 * every origin the hub knows its dashboard at, each `scheme://host:port`
 * with the port written out.
 */
export interface BrowserPass {
  /** When the pass lapses (ms epoch): its door asks for another before then. */
  expiresAt: number;
  origins: string[];
  pass: string;
}

/**
 * What `GET /api/auth` answers: the mode, what this request is, and, for a
 * paired device, which one. Any client reads it to know whether it must pair.
 */
export interface HubAuthState {
  /** The hub requires paired devices, and nothing turns that off: one made with a record of where it answers (core hub-listens.ts). A hub from before keeps its switch. */
  alwaysPairs: boolean;
  caller: CallerKind;
  /** Whether this browser, a `reader` paired before pages had keys, may bring its page's key with the cookie alone, once (`POST /api/auth/page-key`). */
  claimable: boolean;
  /** The paired device this request came from; null for anything else. */
  device: { id: string; name: string } | null;
  /** Whether other devices can reach this hub at all. */
  listens: HubListens;
  mode: HubAuthMode;
}

/** The kind of client a pairing is for. */
export type DeviceKind = "browser" | "app" | "cli";

/** A paired device, as `GET /api/devices` lists it. Its token never leaves the hub but once. */
export interface OwnerDevice {
  createdAt: number;
  id: string;
  kind: DeviceKind;
  lastAddress: string | null;
  lastUsedAt: number | null;
  name: string;
}

/**
 * A client waiting to be paired (RFC 8628 §3.2's device authorization
 * response): what it shows (`userCode`), what it polls with (`deviceCode`,
 * kept by that client alone), how often, and for how long, and where the
 * person approves it.
 */
export interface PairingStart {
  deviceCode: string;
  expiresIn: number;
  /** The hub asked (its `/health` `hubId`): a device that scans the code knows it is its own hub's. */
  hubId: string;
  interval: number;
  userCode: string;
  /** Where the person approves it (§3.2 `verification_uri`): the dashboard's Configure › Devices. */
  verificationUri: string;
  /**
   * The same with the code and the hub in its query (§3.2
   * `verification_uri_complete`: "includes the user_code ... designed for
   * non-textual transmission"): what a QR beside the code carries, so a
   * paired device's camera names the hub and the pairing in one scan.
   */
  verificationUriComplete: string;
}

/**
 * A poll's answer. RFC 8628 §3.5's error codes, by name: still waiting, asked
 * too fast, denied, or expired. Approved, a browser has its cookie set and no
 * token here; any other client takes the token, once.
 */
export type PairingPoll =
  | { status: "authorization_pending" | "slow_down" }
  | { status: "access_denied" | "expired_token" }
  | {
      status: "approved";
      device: { id: string; name: string };
      token?: string;
    };

/** A pairing waiting on the person, as every paired screen shows it. */
export interface PairingRequest {
  address: string | null;
  at: number;
  kind: DeviceKind;
  /** "Chrome on Linux", "CawCo on iPhone", "cawco relay". */
  name: string;
  userCode: string;
}

/** A machine that dialled the hub without a key's proof and waits for the person. */
export interface WaitingMachine {
  address: string | null;
  hostname: string | null;
  machineId: string;
  platform: string | null;
  since: number;
}

/**
 * What every paired screen keeps current (`verb: "frames"` from the hub):
 * the mode, the pairings waiting on the person, and the machines waiting to
 * be admitted. Sent whenever any of them changes.
 */
export interface HubAuthFrame {
  /** As {@link HubAuthState}'s. */
  alwaysPairs: boolean;
  /** The hub's, of no session. */
  instanceId?: undefined;
  kind: "hub_auth";
  listens: HubListens;
  mode: HubAuthMode;
  requests: PairingRequest[];
  waiting: WaitingMachine[];
}

/** The person's own credential on a request: `Authorization: Owner <token>`. */
export const OWNER_SCHEME = "Owner";

/**
 * The browser's copy of it: HttpOnly, SameSite=Lax, Path=/. It is named for
 * its hub, `cawco-owner-<hubId>`: a browser sends a host's cookies to every
 * port of it and keeps one of a name (RFC 6265 §8.5), so two hubs on one
 * computer, both opened at `localhost`, each keep their own. On an https
 * origin it carries the `__Host-` prefix and `Secure`; on plain http (a
 * tailnet name on :3455) that prefix cannot be set, so the plain name is
 * used. Every name starts `cawco-`, which every previewed app's request is
 * stripped of (core preview/routes.ts `DASHBOARD_COOKIE`).
 *
 * `cawco-owner` alone is the name every hub gave it up to 0.1.17. It is read
 * beside the hub's own and never written or taken away here: a browser paired
 * then is given the hub's own on its next visit (hub hub-auth.ts, `GET
 * /api/auth`) and keeps the old one, which is what a rollback to such a build
 * reads and may be another hub's. The iOS app's web views still carry its
 * token under it (HubPass.swift), to a hub of either age.
 *
 * Lax, not Strict: a link from another site (a push's, a chat's) opens
 * the dashboard as this device, where Strict drew the pairing screen first.
 * OWASP Session Management: "`SameSite=Lax` permits top-level cross-site
 * navigations that use safe HTTP methods. Treat `SameSite` as defense in
 * depth against CSRF" (cheatsheetseries.owasp.org, Session Management
 * Cheat Sheet, SameSite Attribute). A cross-site write is refused before
 * any cookie is read: by its fetch metadata at the dashboard and the hub
 * (core browser-gate.ts `crossSiteRefusal`).
 */
const OWNER_COOKIE = "cawco-owner";
const SECURE_PREFIX = "__Host-";
const ownerCookieName = (hubId: string): string => `${OWNER_COOKIE}-${hubId}`;

/** Any hub's owner cookie, by its name: what a dashboard's server, which knows no hub's id, tells it by. */
const ANY_OWNER_COOKIE = /^(?:__Host-)?cawco-owner(?:-.+)?$/u;
export const isOwnerCookie = (name: string): boolean =>
  ANY_OWNER_COOKIE.test(name);

/** The name of one `name=value` of a `Cookie` header, or of a `Set-Cookie`. */
export const cookieName = (pair: string): string =>
  pair.slice(0, Math.max(pair.indexOf("="), 0)).trim();

/**
 * Of a browser's `Cookie` value, the cookies a hub reads: the paired
 * device's and its preview passes (preview/routes.ts), as one value; none
 * without any. What a dashboard forwards to the hub, over HTTP and on its
 * socket alike: the dashboard's own cookies (its prefs, a kept place, the
 * Home Screen app's screen) stay with the dashboard.
 */
export const hubCookiesOf = (
  cookie: string | null | undefined
): string | undefined =>
  cookie
    ?.split(";")
    .map((part) => part.trim())
    .filter((part) => {
      const name = cookieName(part);
      return isOwnerCookie(name) || isPersonPass(name);
    })
    .join("; ") || undefined;

/** A machine's proof over HTTP: `<machineId> <unix ms> <nonce> <mac>`. */
export const MACHINE_PROOF_HEADER = "x-cawco-machine-proof";

/** How far a proof's clock may stand from the hub's, either way. */
export const MACHINE_PROOF_SKEW_MS = 120_000;

/** Why the hub refuses a request in pairing mode: one sentence each client shows. */
export const PAIRING_REQUIRED =
  "This hub requires paired devices. Pair this device: it shows a code to approve from a paired device.";

/** The fragment a one-time way in is carried in (`cawco open`): `#enter=<token>`, which no request, log or referrer ever holds. */
export const WAY_IN_FRAGMENT = "enter";
/** How long a way in stands before it is used. Our choice: the walk from a terminal to a browser, on another computer at most. */
export const WAY_IN_MS = 15 * 60_000;

/** The token in `Authorization: Owner <token>`. */
export const ownerTokenOf = (
  authorization: string | null | undefined
): string | undefined =>
  authorization?.startsWith(`${OWNER_SCHEME} `)
    ? authorization.slice(OWNER_SCHEME.length + 1).trim() || undefined
    : undefined;

/**
 * The tokens hub `hubId` reads in a browser's cookies, its own name's before
 * the name every hub had ({@link OWNER_COOKIE}), each set over http, https or
 * both. Another hub's own cookie is never read.
 */
export const ownerCookieTokens = (
  cookie: string | null | undefined,
  hubId: string
): string[] => {
  const parts = (cookie ?? "").split(";");
  return [ownerCookieName(hubId), OWNER_COOKIE].flatMap((named) =>
    parts.flatMap((part) => {
      const name = cookieName(part);
      const value = part.slice(part.indexOf("=") + 1).trim();
      return value && (name === named || name === `${SECURE_PREFIX}${named}`)
        ? [value]
        : [];
    })
  );
};

/**
 * How long a browser keeps its pairing between visits, in seconds: 400 days,
 * the most a browser keeps any cookie (RFC 6265bis §5.5), set again on each
 * visit (hub hub-auth.ts, `GET /api/auth`). With none it went as the browser
 * closed, and the next visit met the pairing screen. What ends it is the
 * person removing the device.
 */
const OWNER_COOKIE_S = 400 * 24 * 60 * 60;

/**
 * Hub `hubId`'s owner cookie as one `Set-Cookie` value.
 *
 * This cookie says which paired browser is asking and lets it read, never
 * act: a browser sends a cookie to every port of its host (RFC 6265 §8.5),
 * so every other server the person's browser visits on this name,
 * `localhost` above all, is handed this one. What acts is the page's key
 * beside it (page-key.ts), in this origin's own storage, which no other port
 * reads. A preview never gets the cookie (preview/routes.ts strips it).
 */
export const ownerCookie = (
  token: string,
  hubId: string,
  secure: boolean
): string =>
  `${secure ? SECURE_PREFIX : ""}${ownerCookieName(hubId)}=${token}; Path=/; Max-Age=${OWNER_COOKIE_S}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
