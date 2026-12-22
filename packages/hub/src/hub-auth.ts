/**
 * Who may call the hub (core hub-auth.ts names the two modes).
 *
 * Every request is one class: a **session**
 * (`Authorization: Bearer <its credential>`), the **owner** (a paired app's
 * or command's token, `Authorization: Owner <token>`, or a paired browser's
 * cookie with its page's key, core page-key.ts), a **reader** (a paired
 * device's cookie with no key, which any port of the browser's host is sent:
 * it reads what cookie-reads.ts lists and does nothing), a
 * **machine** (its key's proof, core machine-key.ts), or **anonymous**.
 * Every route is the owner's unless it is listed below ({@link RULES}), or is
 * a session's read of its artifact, which is that session's alone
 * ({@link sessionReadOf}): a route that is added starts closed (hub-auth
 * audit §3.1).
 *
 * - **trusted**: anonymous is the owner: being on the network is enough for
 *   the person's own devices. A hub from before new ones began paired is in
 *   it until the person turns pairing on; a newer one only once it is open to
 *   its network and the person turns pairing off.
 * - **pairing** ("Require paired devices", and every new hub from its first
 *   start, core hub-listens.ts): anonymous reaches only the open routes. A machine is admitted with an Admit click, and
 *   proves its key at every connection with an HMAC over the hub's nonce
 *   (Tailscale's device approval: "a new device that accesses your network
 *   displays a notification that the device is awaiting approval",
 *   https://tailscale.com/kb/1099/device-approval). Each owner client pairs
 *   once, let in by a one-time link the hub's own user is given (`cawco
 *   open`), or approved from a paired device or the app's push, in RFC 8628's
 *   shape ("instructs the user to review the authorization request on a
 *   secondary device", https://www.rfc-editor.org/rfc/rfc8628 §1); the card
 *   shows the code the client shows, so a remote ask is told apart (§5.4).
 *   The hub keeps each token's sha256 alone (OWASP Session Management: "If
 *   read-only disclosure of the store is in your threat model, store a
 *   one-way verifier instead").
 *
 * The mode is one rule for every way a request reaches the hub: the
 * tailnet, the LAN, and a machine's SSH forward (ssh-door.ts) alike. Any
 * local user of a machine reaches the hub by whichever of these its machine
 * uses, so a program on a machine added over SSH is the caller a program on
 * a tailnet machine is (owner, 2026-11-22: "any machine connected to cawco,
 * whether via ssh or tailnet, should have feature parity").
 *
 * In both, a request that presents a session credential is that session,
 * never the owner: it is refused on every route not listed for sessions,
 * however its other headers read. What decides is the credential presented,
 * not anything a session can change by leaving a header out.
 *
 * A request that presents a browser pass (core `BROWSER_PASS_SCHEME`) is a
 * page in a project's browser an agent drives, in either mode: the agent's
 * dashboard door puts the pass on every request that browser makes to the
 * dashboard, in place of whatever the page sent (agent
 * browser/dashboard-door.ts), and a preview of the hub's own ports carries
 * it too (agent preview.ts), so no request of that browser reaches the hub
 * without it, whatever the agent has the page do. It acts as an agent of
 * its project: every route the person reaches but the person's own acts
 * (person-acts.ts), refused to every caller that is not the person, and a
 * fleet setting, which its agent's admin tools write.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { ARTIFACT_SESSION_PATH } from "@cawco/core/artifact-session";
import { pageOrigin } from "@cawco/core/browser-gate";
import {
  CLIENT_ADDRESS_HEADER,
  DASHBOARD_RELAY_HEADER,
  dashboardRelayToken,
} from "@cawco/core/dashboard-relay";
import {
  BROWSER_PASS_SCHEME,
  type CallerKind,
  type DeviceKind,
  type HubAuthFrame,
  type HubAuthMode,
  type HubAuthState,
  type HubListens,
  MACHINE_PROOF_HEADER,
  MACHINE_PROOF_SKEW_MS,
  type OwnerDevice,
  ownerCookie,
  ownerCookieTokens,
  ownerTokenOf,
  PAIRING_REQUIRED,
  type PairingPoll,
  type PairingRequest,
  type PairingStart,
  WAY_IN_MS,
  type WaitingMachine,
} from "@cawco/core/hub-auth";
import { isLoopbackHost } from "@cawco/core/hub-listens";
import { INSTALL_CODE_HEADER } from "@cawco/core/install";
import { httpProof, sameMac, socketProof } from "@cawco/core/machine-key";
import { pageKeyOf } from "@cawco/core/page-key";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { connectWords } from "@cawco/core/words/connect";
import {
  listensWords,
  PAGE_OLDER,
  WAY_IN_SPENT,
} from "@cawco/core/words/listens";
import { Context } from "effect";
import { Elysia, problem, t } from "elysia";
import type { WriteKeyring } from "./artifacts/write-key";
import { cookieReads } from "./cookie-reads";
import type { HubAuthDb } from "./db/hub-auth";
import { hidden } from "./hidden";
import type { RecordHubEvent } from "./hub-record";
import type { RouteSet } from "./machine-answers";
import {
  FLEET_SETTING_WORDS,
  fleetSettingWrite,
  personActOf,
} from "./person-acts";
import { hubSecrets } from "./secret-box";
import { SSH_FORWARD_HEADER, viaSshForward } from "./ssh-door";

/** A machine's own row, which its join wait reads (cli await-joined.ts). */
const AGENT_ROW = /^\/api\/agents\/([^/]+)$/u;

/** What a request is, once its credential is read. */
export type Caller =
  | {
      kind: "owner";
      device: { id: string; name: string } | null;
      /** The sha256 of the page key it proved itself with; null for one that has none (the app, the command, a trusted hub's browser). */
      key: string | null;
    }
  /** A paired device's cookie alone; `claimable`: its first page may still bring a key with it. */
  | {
      kind: "reader";
      device: { id: string; name: string };
      claimable: boolean;
    }
  /** `instanceId` null: a Bearer that names no session. Still a session: never the owner. */
  | { kind: "session"; instanceId: string | null }
  | { kind: "machine"; machineId: string }
  /**
   * A project's browser an agent drives, by the pass its machine's dashboard
   * door stamped; `pass` null: one the hub does not verify, refused
   * everywhere. Still a browser: never the owner.
   */
  | { kind: "browser"; pass: BrowserPassHolder | null }
  | { kind: "anonymous" };

/** Whose browser a verified pass is: the machine that runs it, and its key (core `BrowserKey`). */
export interface BrowserPassHolder {
  key: string;
  machineId: string;
}

/**
 * Who a route is for, besides the hub, who reaches every route, and the
 * owner, who reaches every route but `machine-proof` (once paired devices
 * are required) and `session-read`:
 * - `open`: anyone. Public (`/health`, `/install.sh`), a pairing's start and
 *   poll, or a route that authenticates its own caller (the git remote, a
 *   tool call, a credential's ack, the machine socket).
 * - `tool`: a session, or a machine relaying its sessions' calls through
 *   its loopback gateway (agent mcp-oauth.ts), which signs each one.
 * - `session`: a session's own work-item calls.
 * - `session-read`: the session the path names alone ({@link sessionReadOf}),
 *   never the owner.
 * - `machine`: what a machine's agent and CLI read and report over HTTP.
 * - `machine-proof`: a machine alone, once paired devices are required.
 */
type Access =
  "open" | "tool" | "session" | "session-read" | "machine" | "machine-proof";

/** Every route that is not the owner's alone, by method (`*` any) and path. */
const RULES: readonly [string, RegExp, Access][] = [
  ["GET", /^\/health$/u, "open"],
  ["GET", /^\/install\.sh$/u, "open"],
  // A command route's installer says how it ended; its one-time code is its credential.
  ["POST", /^\/api\/installs\/code\/[^/]+\/ended$/u, "open"],
  ["GET", /^\/api\/auth$/u, "open"],
  ["POST", /^\/api\/pair$/u, "open"],
  ["POST", /^\/api\/pair\/poll$/u, "open"],
  // A browser paired before pages had keys brings its page's, once: the
  // handler takes it from a claimable reader alone.
  ["POST", /^\/api\/auth\/page-key$/u, "open"],
  // A one-time way in is its own credential (`cawco open`).
  ["POST", /^\/api\/pair\/enter$/u, "open"],
  ["GET", /^\/ws$/u, "open"],
  // An artifact tab's socket reads its caller at its open and refuses it
  // there with a close the tab can read (server.ts, ARTIFACT_SESSION_REFUSED).
  ["GET", /^\/ws\/artifact-session\/[^/]+$/u, "open"],
  ["*", /^\/git\//u, "open"],
  // The preview server's link and asks: each refuses all but a request on
  // loopback with the server's token (preview-control.ts).
  ["*", /^\/__cawco-preview\//u, "open"],
  ["POST", /^\/api\/delegation\/call\/[^/]+$/u, "open"],
  ["POST", /^\/api\/session-identities\/ack$/u, "open"],
  ["*", /^\/mcp\/cawco$/u, "open"],
  ["*", /^\/mcp\/fleet\/[^/]+$/u, "tool"],
  ["GET", /^\/api\/delegation\/tools$/u, "tool"],
  ["GET", /^\/api\/instances$/u, "tool"],
  ["*", /^\/api\/work-items(?:\/.*)?$/u, "session"],
  [
    "GET",
    /^\/api\/binary-updates\/(?:settings|latest|release|hub-readiness)$/u,
    "machine",
  ],
  ["GET", /^\/api\/binary-updates\/artifacts\/[^/]+\/[^/]+$/u, "machine"],
  ["POST", /^\/api\/binary-updates\/hub-fence$/u, "machine"],
  // A release just published on a machine (scripts/release.ts): the hub looks
  // at its release host now, not when its cached release ages out.
  ["POST", /^\/api\/binary-updates\/check$/u, "machine"],
  ["PUT", /^\/api\/binary-updates\/machines\/[^/]+\/state$/u, "machine"],
  // What the fleet does with a copy of a tool CawCo doesn't run, which a
  // build's pins ask before they go on ahead of its swap (agent
  // pin-record.ts `fleetToolUpdates`).
  ["GET", /^\/api\/tool-updates$/u, "machine"],
  // A file a reader attached, by the hash a send names: the session's
  // machine fetches it (agent attachments.ts).
  ["GET", /^\/api\/files\/[0-9a-f]{64}$/u, "machine"],
  // The names previews stand on, which a machine's browser containers map
  // when they resolve to its loopback (agent container-host.ts).
  ["GET", /^\/api\/preview-names$/u, "machine"],
  // A machine's own row and busy count; the fleet's list stays the person's.
  ["GET", /^\/api\/agents\/[^/]+$/u, "machine"],
  ["GET", /^\/api\/agents\/[^/]+\/busy$/u, "machine"],
  // Where a project's large files live, and a .lfsconfig its git-lfs refused (agent host-lfs.ts).
  ["GET", /^\/api\/lfs\/projects\/[^/]+$/u, "machine"],
  ["POST", /^\/api\/lfs\/projects\/[^/]+\/refused$/u, "machine"],
  ["POST", /^\/api\/session-identities\/install$/u, "machine-proof"],
  // A browser's pass for its dashboard door, and the dashboard's origins
  // (browser-passes.ts): its machine's agent alone, for its own browsers.
  ["GET", /^\/api\/browser-passes\/[^/]+$/u, "machine"],
  // A folder move's bytes between two machines (folder-move-relay.ts): each
  // side a machine's agent; the token names one copy's stream.
  ["PUT", /^\/api\/folder-moves\/relay\/[^/]+$/u, "machine"],
  ["GET", /^\/api\/folder-moves\/relay\/[^/]+$/u, "machine"],
];

/** A browser view's routes (browser-routes.ts), where the view's own client sends a Bearer that is no credential of the hub's. */
const BROWSER_VIEW = /^\/ws\/browser\/[^/]+\/[^/]+\/(?:api(?:\/.*)?|cdp)$/u;

/** The refusal of a project's browser's request: a pass the hub did not give, or a fleet setting its agent's admin tools write. */
const browserRefusal = (verified: boolean) =>
  verified
    ? problem(403, {
        code: "browser-fleet-setting",
        detail: FLEET_SETTING_WORDS,
      })
    : problem(403, {
        code: "browser-pass-refused",
        detail:
          "This browser's pass is not one the hub gave, so it reaches nothing.",
      });

/**
 * Whether a project's browser reaches `method path`, of access `access`, as
 * an agent of its project: every route of the person's, the hub's word on
 * what it is (`/api/auth`), an artifact's own tab's socket (which reads
 * its caller at its open, server.ts), and the reads of the session and tool routes
 * the dashboard draws from (`/api/instances`, a work item). Never an MCP
 * endpoint, git, a machine's route or another open route that reads its own
 * caller: none of them is the dashboard's.
 */
const browserReaches = (
  access: Access | "owner",
  method: string,
  path: string
): boolean =>
  access === "owner" ||
  path === "/api/auth" ||
  path.startsWith(ARTIFACT_SESSION_PATH) ||
  ((access === "tool" || access === "session") &&
    (method === "GET" || method === "HEAD") &&
    !path.startsWith("/mcp/"));

/** Machine routes that name a machine: a machine reaches them for itself alone. */
const OWN_MACHINE: readonly RegExp[] = [
  /^\/api\/binary-updates\/machines\/([^/]+)\/state$/u,
  /^\/api\/agents\/([^/]+)$/u,
  /^\/api\/agents\/([^/]+)\/busy$/u,
];

const namesAnother = (path: string, machineId: string): boolean =>
  OWN_MACHINE.some((pattern) => {
    const named = pattern.exec(path)?.[1];
    return named !== undefined && decodeURIComponent(named) !== machineId;
  });

/**
 * A session's read of an artifact (`GET /api/instances/:id/artifacts/:artifact`,
 * artifacts/routes.ts, the `artifact_read` tool's route): it counts as that
 * session hearing the person's answers on it (artifacts/service.ts stamps
 * `readSeq`), and answers it has heard settle with nothing sent to it
 * (artifacts/needs.ts `answersUnheard`). So it answers that session's own
 * credential, never the person, a machine or another session: a read by any of them would tell the
 * hub the session heard what it never read (the artifacts probe's leg 5,
 * de28a8786). The person reads an artifact at its `/view`.
 */
const SESSION_READ = /^\/api\/instances\/([^/]+)\/artifacts\/([^/]+)$/u;
/** The person's routes beside the session read, at its depth (artifacts/routes.ts): the router takes a fixed segment before `:artifact`. */
const SESSION_READ_SIBLINGS: ReadonlySet<string> = new Set([
  "comments",
  "conversation",
  "design-map",
  "list",
  "search",
]);

/** A path segment decoded; one no URI decodes stays as it came, and names no session. */
const decoded = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** The session a request for `method path` is that session's read of an artifact for, by its id; null when it is no such read. */
export const sessionReadOf = (method: string, path: string): string | null => {
  const verb = method === "HEAD" ? "GET" : method;
  const [, instance, artifact] = SESSION_READ.exec(path) ?? [];
  return verb === "GET" &&
    instance !== undefined &&
    artifact !== undefined &&
    !SESSION_READ_SIBLINGS.has(artifact)
    ? decoded(instance)
    : null;
};

/** The refusal of a session read to anyone but its session, in words. */
const sessionReadRefused = (caller: Caller, path: string, named: string) =>
  caller.kind === "session"
    ? artifactToolWords.sessionReadOthers(path, named)
    : artifactToolWords.sessionReadRefused(path, named);

const accessOf = (method: string, path: string): Access | "owner" => {
  if (sessionReadOf(method, path) !== null) {
    return "session-read";
  }
  const verb = method === "HEAD" ? "GET" : method;
  for (const [ruleMethod, pattern, access] of RULES) {
    if ((ruleMethod === "*" || ruleMethod === verb) && pattern.test(path)) {
      return access;
    }
  }
  return "owner";
};

/** Who reaches each access, a project's browser ({@link browserReaches}) and a reader ({@link cookieReads}) aside. */
const ALLOWED: Record<
  Access | "owner",
  ReadonlySet<Exclude<CallerKind, "browser" | "reader">>
> = {
  open: new Set(["owner", "session", "machine", "anonymous"]),
  tool: new Set(["owner", "session", "machine"]),
  session: new Set(["owner", "session"]),
  "session-read": new Set(["session"]),
  machine: new Set(["owner", "machine"]),
  "machine-proof": new Set(["machine"]),
  owner: new Set(["owner"]),
};

/** RFC 8628 §6.1's alphabet: base-20, no vowels, nothing read two ways. */
const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
/** How long a pairing waits on the person (RFC 8628 §3.2 `expires_in`). */
const PAIRING_TTL_MS = 10 * 60_000;
/** How often its client polls (RFC 8628 §3.2 `interval`, the default 5 s). */
const POLL_INTERVAL_S = 5;
/** Pairings held at once; the oldest goes past it, so a flood of asks buries no real one for long. */
const PAIRINGS_HELD = 20;
/** How long the asks of one browser's older pages count together: longer than the dashboard takes to serve the hub's build. */
const OLDER_PAGES_MS = 60_000;
/** How often a device's last use is written, at most. */
const TOUCH_EVERY_MS = 60_000;
/** How long one approved CLI run may act as the person. */
const CLI_RUN_MS = 15 * 60_000;

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const newToken = (): string => randomBytes(32).toString("base64url");

const userCode = (): string => {
  const pick = () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${pick()}${pick()}${pick()}-${pick()}${pick()}${pick()}`;
};

/** A user agent's browser, first match wins (Edge's says Chrome too, Chrome's says Safari). */
const BROWSERS: readonly [RegExp, string][] = [
  [/Edg\//u, "Edge"],
  [/Firefox\//u, "Firefox"],
  [/Chrome\//u, "Chrome"],
  [/Safari\//u, "Safari"],
];
/** Its system, first match wins (an iPhone's says Mac OS X). */
const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone/u, "iPhone"],
  [/iPad/u, "iPad"],
  [/Android/u, "Android"],
  [/Mac OS X|Macintosh/u, "macOS"],
  [/Windows/u, "Windows"],
  [/Linux/u, "Linux"],
];

/** "Chrome on Linux", from a browser's user agent; "A browser" when it says nothing known. */
export const browserName = (userAgent: string | null): string => {
  const ua = userAgent ?? "";
  const browser =
    BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? "A browser";
  const os = SYSTEMS.find(([pattern]) => pattern.test(ua))?.[1];
  return os ? `${browser} on ${os}` : browser;
};

/** A client's own name for itself, on one line. */
const cleanName = (name: string | undefined, fallback: string): string =>
  name?.replace(/\s+/gu, " ").trim() || fallback;

interface Pairing extends PairingRequest {
  /** Set once approved: the device made, and its token until the client takes it. */
  approved?: { device: { id: string; name: string }; token?: string };
  denied?: true;
  deviceCode: string;
  /** The paired browser that asks, by its cookie: its page lost its key, or stands at another origin of its host. Approved, it stays that device. */
  deviceId?: string;
  expiresAt: number;
  polledAt: number;
}

interface Waiting extends WaitingMachine {
  admit: (key: string) => void;
  /** Ends the connection with nothing granted: its machine connects again, and proves what it holds then. */
  close: (reason: string) => void;
  /**
   * Held for an SSH add of its machine that is still proving the key it
   * wrote there (server.ts `holdWaiting`): listed nowhere, never the
   * person's to admit or refuse. The add is the person's consent; the key's
   * proof, on any call of the machine's, closes it so it connects again with
   * that key ({@link proves}), and the add's end closes it with the add's
   * forward.
   */
  quiet: boolean;
  /** Which connection holds this place, so a closing older one leaves a newer one be. */
  socket: string;
  /** The person refused the machine: said on the connection, which then ends. */
  turnAway: (reason: string) => void;
}

/** What the server does as the person changes the mode or a device. */
export interface HubAuthHooks {
  /** A pairing waits on the person: the app's push. */
  readonly asked: (request: PairingRequest) => void;
  /** Whatever every paired screen shows changed: the mode, a pairing, a waiting machine. */
  readonly changed: (frame: HubAuthFrame) => void;
  /**
   * A machine's join wait named an install's one-time code (cli
   * await-joined.ts): the install hears it, ties the machine to itself and
   * admits it when it waits (installs.ts `heard`).
   */
  readonly installCode: (code: string, machineId: string) => void;
  /**
   * Pairing was just turned on: every machine connected now is admitted and
   * handed its key.
   */
  readonly pairingOn: () => void;
  /**
   * A pairing no longer waits on the person: answered, past its time,
   * pushed out by newer asks, or ended as pairing was turned off. Its push comes down.
   */
  readonly settled: (userCode: string) => void;
}

export interface HubAuthDeps {
  /** The hub requires paired devices, and nothing turns that off (config.ts `HUB_ALWAYS_PAIRS`). */
  readonly alwaysPairs: boolean;
  /** Whose browser a pass is (browser-passes.ts), or undefined for one the hub does not verify. */
  readonly browserPass: (pass: string) => BrowserPassHolder | undefined;
  /** The dashboard's address, https when one is known: where a pairing is approved. */
  readonly dashboard: () => string;
  readonly db: HubAuthDb;
  readonly hubId: () => string;
  /** Where this hub answers: `here`, this computer alone (config.ts `HUB_LISTENS`). */
  readonly listens: HubListens;
  /** The hub's record of refusals and holds (hub-record.ts). */
  readonly recordHubEvent: RecordHubEvent;
  /** The session a Bearer names (session-identity.ts). */
  readonly session: (
    authorization: string
  ) => { instanceId: string } | undefined;
  /**
   * The keys SSH adds wrote to their machines that no machine has proven
   * yet, by their record (ssh-tunnels.ts `admit`), and what becomes of one
   * once a machine proves it.
   */
  readonly sshKeys: {
    readonly adopted: (id: string, machineId: string) => void;
    readonly pending: () => { id: string; key: string }[];
  };
}

/** The refusal of a page that shows no key where one would be bound: it is from before pages had them. */
const pageOlder = () =>
  problem(412, { code: "page-older-than-hub", detail: PAGE_OLDER });

/** The refusal of a page's key brought with a cookie that may bring none. */
const keyHeld = () =>
  problem(409, { code: "page-key-held", detail: PAIRING_REQUIRED });

/** A header reader: a Request's, or a socket's plain record. */
type Headers = (name: string) => string | null | undefined;

/** The address a request came from, as Bun's server read it. */
export const addressOf = (
  server: {
    requestIP: (request: Request) => { address: string } | null;
  } | null,
  request: Request
): string | null => server?.requestIP(request)?.address ?? null;

let relayToken: string | undefined;

/** Whether a request carries the dashboard's server's proof (core dashboard-relay.ts). */
const fromDashboard = (header: Headers): boolean => {
  const said = header(DASHBOARD_RELAY_HEADER);
  if (!said) {
    return false;
  }
  relayToken ??= dashboardRelayToken(hubSecrets().derive);
  return sameMac(relayToken, said);
};

/**
 * The address a request came from: `address`, the connection's own, or, on a
 * request the dashboard's server or the SSH door proves it relayed, the one
 * it names. Any program on this computer reaches the hub from loopback, so
 * an address named without that proof is not read.
 */
export const clientAddressOf = (
  header: Headers,
  address: string | null
): string | null =>
  (address !== null &&
  isLoopbackHost(address) &&
  (viaSshForward(header(SSH_FORWARD_HEADER)) || fromDashboard(header))
    ? header(CLIENT_ADDRESS_HEADER)
    : undefined) ?? address;

export const createHubAuth = ({
  alwaysPairs,
  browserPass,
  dashboard,
  db,
  hubId,
  listens,
  recordHubEvent,
  session,
  sshKeys,
}: HubAuthDeps) => {
  let hooks: HubAuthHooks | undefined;
  const pairings = new Map<string, Pairing>();
  const waiting = new Map<string, Waiting>();
  /**
   * Machines the person refused, by id, with the words they were refused
   * in: a register of one that proves no key is refused at once in those
   * words, never held again, until the person admits it or an SSH add of
   * it gives it a key it proves ({@link proves}). Kept in memory: an agent
   * that heard the refusal waits for a new key on its own side (agent
   * daemon.ts `awaitNewKey`); this covers a build from before that.
   */
  const refusals = new Map<string, string>();
  const touched = new Map<string, number>();
  /** CLI runs the person approved, by their token's sha256, until they expire. */
  const runs = new Map<
    string,
    { expiresAt: number; id: string; name: string }
  >();
  /** The ways in not used yet, by their token's sha256, until each lapses. */
  const ways = new Map<string, number>();
  /** Every open socket of the person's, by its id: whose it is, and how it closes. */
  const sockets = new Map<
    string,
    { close: () => void; deviceId: string | null; key: string | null }
  >();
  /** The asks answered so that their page loads again ({@link olderPage}), by who asked: how many, since when. */
  const reloads = new Map<string, { asks: number; since: number }>();
  /** Their device codes, each polled once. */
  const reloading = new Set<string>();
  /** Machine proofs taken within the skew window: each is taken once. */
  const spent = new Map<string, number>();

  /** A hub made with a record of where it answers always requires pairing; one from before, as its person set it. */
  const mode = (): HubAuthMode =>
    alwaysPairs || db.pairingRequired() ? "pairing" : "trusted";

  /** A pairing leaves the table; one still unanswered settles as it goes. */
  const drop = (deviceCode: string, pairing: Pairing) => {
    pairings.delete(deviceCode);
    if (!(pairing.approved || pairing.denied)) {
      hooks?.settled(pairing.userCode);
    }
  };

  const sweep = () => {
    const now = Date.now();
    for (const [code, pairing] of pairings) {
      if (pairing.expiresAt <= now) {
        drop(code, pairing);
      }
    }
    for (const [mac, until] of spent) {
      if (until <= now) {
        spent.delete(mac);
      }
    }
    for (const [hash, until] of ways) {
      if (until <= now) {
        ways.delete(hash);
      }
    }
    for (const [who, { since }] of reloads) {
      if (since + OLDER_PAGES_MS <= now) {
        reloads.delete(who);
      }
    }
  };

  /**
   * An open socket of the person's: held from its open to its end, so that
   * what lets it stand going (its device removed, its page's key replaced,
   * pairing turned on) closes it. Every route that opens one holds it here
   * and lets it go as it closes ({@link releaseSocket}).
   */
  const holdSocket = (
    id: string,
    caller: Extract<Caller, { kind: "owner" }>,
    close: () => void
  ): void => {
    sockets.set(id, {
      close,
      deviceId: caller.device?.id ?? null,
      key: caller.key,
    });
  };
  const releaseSocket = (id: string): void => {
    sockets.delete(id);
  };
  const closeSockets = (
    ended: (socket: { deviceId: string | null; key: string | null }) => boolean
  ): void => {
    for (const [id, socket] of sockets) {
      if (ended(socket)) {
        sockets.delete(id);
        socket.close();
      }
    }
  };

  const frame = (): HubAuthFrame => {
    sweep();
    return {
      kind: "hub_auth",
      alwaysPairs,
      mode: mode(),
      listens,
      requests: [...pairings.values()]
        .filter((pairing) => !(pairing.approved || pairing.denied))
        .map(({ address, at, kind, name, userCode: code }) => ({
          address,
          at,
          kind,
          name,
          userCode: code,
        })),
      waiting: [...waiting.values()]
        .filter((one) => !one.quiet)
        .map(({ address, hostname, machineId, platform, since }) => ({
          address,
          hostname,
          machineId,
          platform,
          since,
        })),
    };
  };

  const changed = () => hooks?.changed(frame());

  /**
   * Paired devices no longer required: the hub trusts its network again,
   * and every device and machine key is forgotten. Nothing waits on the
   * person any more: each pairing asked for ends, its push with it, and each
   * machine held to be admitted is closed, granted nothing, so its agent
   * connects again and is taken as any on the network is. The person's switch
   * (`PUT /api/auth/pairing`) acts only while they are required;
   * `cawco pairing off` (hub-requests.ts) writes the setting and forgets
   * them whatever the mode (`always`), as the command always has.
   *
   * Refused in words by a hub that always pairs, whoever asks: a browser that
   * lost its way in has `cawco open`.
   */
  const pairingOff = (always: boolean): void => {
    if (alwaysPairs) {
      throw new Error(listensWords.pairingStays);
    }
    const was = mode();
    if (was !== "pairing" && !always) {
      return;
    }
    db.setPairingRequired(false);
    runs.clear();
    ways.clear();
    touched.clear();
    for (const [deviceCode, pairing] of pairings) {
      drop(deviceCode, pairing);
    }
    const held = [...waiting.values()];
    waiting.clear();
    for (const one of held) {
      one.close("This hub no longer requires paired devices: connect again.");
    }
    if (was === "pairing") {
      console.log("[hub-auth] paired devices are no longer required");
      changed();
    }
  };

  /**
   * Whether `machineId` proves a key `check` accepts: its own, or one an SSH
   * add wrote to its machine over its own connection (ssh-tunnels.ts
   * `admit`), which is its own from then on. An SSH add is the person
   * admitting that machine; the key is what the machine proves it with.
   *
   * A connection of that machine's still held for the person (one its agent
   * opened before the add wrote the key, through the forward the add opened
   * again: it registered with nothing to prove, and an agent the install
   * left running never registers again on its own) is closed, granted
   * nothing, so its agent connects again and proves the key. Anyone else on
   * the box who knocked as that machine proves nothing on their next
   * connection, and is refused as a forged register (server.ts
   * `registerProven`). `socket` is the connection this proof came on, which
   * stands.
   */
  const proves = (
    machineId: string,
    check: (key: string) => boolean,
    socket?: string
  ): boolean => {
    const key = db.machineKey(machineId);
    if (key && check(key)) {
      return true;
    }
    const given = sshKeys.pending().find((one) => check(one.key));
    if (!given) {
      return false;
    }
    db.putMachineKey(machineId, given.key);
    sshKeys.adopted(given.id, machineId);
    console.log(
      `[hub-auth] machine ${machineId} proved the key its SSH add gave it: admitted`
    );
    refusals.delete(machineId);
    const held = waiting.get(machineId);
    if (held && held.socket !== socket) {
      waiting.delete(machineId);
      held.close(
        "This machine proved the key its SSH add gave it: connect again with it."
      );
      console.log(
        `[hub-auth] machine ${machineId}'s connection held since ${new Date(held.since).toISOString()} closed: it connects again with that key`
      );
    }
    changed();
    return true;
  };

  /** The machine whose proof this header carries, once; undefined for any other header. */
  const machineOf = (
    header: string,
    method: string,
    path: string
  ): string | undefined => {
    const [machineId, at, nonce, mac] = header.split(" ");
    const when = Number(at);
    if (
      !(machineId && nonce && mac && Number.isFinite(when)) ||
      Math.abs(Date.now() - when) > MACHINE_PROOF_SKEW_MS ||
      spent.has(mac)
    ) {
      return;
    }
    const signed = (key: string) =>
      sameMac(
        httpProof(key, {
          at: when,
          hubId: hubId(),
          machineId,
          method,
          nonce,
          path,
        }),
        mac
      );
    if (!proves(machineId, signed)) {
      return;
    }
    spent.set(mac, Date.now() + 2 * MACHINE_PROOF_SKEW_MS);
    return machineId;
  };

  const deviceOf = (token: string, address: string | null) => {
    const hash = sha256(token);
    const run = runs.get(hash);
    if (run) {
      if (run.expiresAt > Date.now()) {
        return {
          claimable: false,
          device: { id: run.id, name: run.name },
          kind: "cli" as const,
        };
      }
      runs.delete(hash);
    }
    const row = db.deviceByHash(hash);
    if (!row) {
      return;
    }
    const now = Date.now();
    if (now - (touched.get(row.id) ?? 0) > TOUCH_EVERY_MS) {
      touched.set(row.id, now);
      db.touchDevice(row.id, new Date(now), address);
    }
    return {
      claimable: row.claimable,
      device: { id: row.id, name: row.name },
      kind: row.kind,
    };
  };

  /** The paired browser whose cookie a request carries, key or none. */
  const browserOf = (header: Headers, address: string | null) =>
    ownerCookieTokens(header("cookie"))
      .map((token) => deviceOf(token, address))
      .find((one) => one?.kind === "browser")?.device;

  /**
   * The person's device behind a request: whole, or a reader. The app's and
   * the command's token is whole in the header they send it in. In a cookie
   * any device's is sent to every port of its host, and a browser's token is
   * that cookie wherever it is presented: it is whole only beside a key of
   * that device's.
   */
  const personOf = (
    header: Headers,
    address: string | null
  ): Extract<Caller, { kind: "owner" | "reader" }> | undefined => {
    const token = ownerTokenOf(header("authorization"));
    const sent = token ? deviceOf(token, address) : undefined;
    if (sent && sent.kind !== "browser") {
      return { kind: "owner", device: sent.device, key: null };
    }
    const said = pageKeyOf(header);
    const key = said ? sha256(said) : null;
    let reader: Extract<Caller, { kind: "reader" }> | undefined;
    for (const one of [
      sent,
      ...ownerCookieTokens(header("cookie")).map((cookie) =>
        deviceOf(cookie, address)
      ),
    ]) {
      if (!one) {
        continue;
      }
      const { claimable, device, kind } = one;
      if (
        key !== null &&
        kind === "browser" &&
        db.pageKeys(device.id).includes(key)
      ) {
        return { kind: "owner", device, key };
      }
      reader ??= {
        kind: "reader",
        device,
        claimable: claimable && kind === "browser",
      };
    }
    return reader;
  };

  /**
   * What a request is, by what it presents, in this order: the hub's own
   * secret; a browser's pass (whatever else it carries); a session's
   * Bearer (whatever else it carries); a paired device ({@link personOf}); a
   * machine's proof; nothing. In trusted mode, nothing (and a token no
   * device holds, and a cookie with no key) is the owner.
   */
  const classify = (
    header: Headers,
    method: string,
    path: string,
    address: string | null
  ): Caller => {
    const authorization = header("authorization");
    const passScheme = `${BROWSER_PASS_SCHEME} `;
    if (authorization?.startsWith(passScheme)) {
      return {
        kind: "browser",
        pass: browserPass(authorization.slice(passScheme.length)) ?? null,
      };
    }
    if (authorization?.startsWith("Bearer ")) {
      const named = session(authorization)?.instanceId;
      // A browser view's neko client sends a Bearer of its own making, which
      // the view's routes swap for the viewer's neko session
      // (browser-routes.ts): there, one that names no session is no
      // credential, and the request is the one it would be without it. A
      // session's own credential is that session there as everywhere.
      if (named || !BROWSER_VIEW.test(path)) {
        return { kind: "session", instanceId: named ?? null };
      }
    }
    const person = personOf(header, address);
    if (person?.kind === "owner") {
      return person;
    }
    const proof = header(MACHINE_PROOF_HEADER);
    const machineId = proof ? machineOf(proof, method, path) : undefined;
    if (machineId) {
      return { kind: "machine", machineId };
    }
    return mode() === "trusted"
      ? { kind: "owner", device: person?.device ?? null, key: null }
      : (person ?? { kind: "anonymous" });
  };

  /** Whether `caller` may reach `method path` in the hub's mode. */
  const allows = (caller: Caller, method: string, path: string): boolean => {
    // A cookie alone reaches what anyone does, and the reads listed for it:
    // never a write, never a socket, never a route nobody listed.
    if (caller.kind === "reader") {
      return accessOf(method, path) === "open" || cookieReads(method, path);
    }
    // The person's own acts are theirs alone, whoever else asks.
    if (caller.kind !== "owner" && personActOf(method, path)) {
      return false;
    }
    const access = accessOf(method, path);
    if (caller.kind === "browser") {
      return (
        caller.pass !== null &&
        browserReaches(access, method, path) &&
        !fleetSettingWrite(method, path)
      );
    }
    if (caller.kind === "machine" && namesAnother(path, caller.machineId)) {
      return false;
    }
    if (access === "session-read") {
      return (
        caller.kind === "session" &&
        caller.instanceId === sessionReadOf(method, path)
      );
    }
    if (access === "machine-proof" && mode() === "trusted") {
      return caller.kind === "owner" || caller.kind === "machine";
    }
    return ALLOWED[access].has(caller.kind);
  };

  /** The answer to a request its caller may not make, by what the caller is. */
  const gateRefusal = (
    caller: Caller,
    method: string,
    path: string,
    set: RouteSet
  ) => {
    if (caller.kind === "browser" && !caller.pass) {
      return browserRefusal(false);
    }
    // Neither is anyone the person let act. An MCP client told 401 starts
    // OAuth discovery against the hub (fleet-mcp.ts): a refused one is told
    // the hub is unavailable to it instead.
    if (caller.kind === "anonymous" || caller.kind === "reader") {
      set.headers["x-cawco-pairing"] = "required";
      return problem(path.startsWith("/mcp/") ? 503 : 401, {
        code: "pairing-required",
        detail: PAIRING_REQUIRED,
      });
    }
    const personAct = personActOf(method, path);
    if (personAct) {
      return problem(403, { code: "person-act", detail: personAct });
    }
    if (caller.kind === "browser") {
      return browserRefusal(true);
    }
    const read = sessionReadOf(method, path);
    if (read !== null) {
      return problem(403, {
        code: "session-read-refused",
        detail: sessionReadRefused(caller, path, read),
      });
    }
    if (caller.kind === "session") {
      return problem(403, {
        code: "person-route",
        detail: `A session's credential reaches its own tools and work items, never the person's routes: ${method} ${path} is the person's.`,
      });
    }
    if (caller.kind === "machine") {
      return problem(403, {
        code: "person-route",
        detail: `A machine's proof reaches what machines read and report, never the person's routes: ${method} ${path} is the person's.`,
      });
    }
    return problem(403, {
      code: "machine-route",
      detail: `${method} ${path} needs a machine's proof of its key: an admitted machine's agent makes this call.`,
    });
  };

  /** Each request's caller as the gate classified it, for its handler ({@link callerOf}). */
  const gated = new WeakMap<Request, Caller>();

  /**
   * The gate every request passes once it is no cross-site one: undefined to
   * go on, or the refusal. Its address is {@link clientAddressOf}'s.
   */
  const gate = (request: Request, address: string | null, set: RouteSet) => {
    const path = new URL(request.url).pathname;
    const header: Headers = (name) => request.headers.get(name);
    // A command route's join wait asks after its own row with its install's
    // code, admitted or not: the code is heard before anything is refused.
    const code = request.method === "GET" ? header(INSTALL_CODE_HEADER) : null;
    const asked = code ? AGENT_ROW.exec(path)?.[1] : undefined;
    if (code && asked) {
      hooks?.installCode(code, decodeURIComponent(asked));
    }
    const caller = classify(
      header,
      request.method,
      path,
      clientAddressOf(header, address)
    );
    gated.set(request, caller);
    if (allows(caller, request.method, path)) {
      return;
    }
    console.warn(
      `[hub-auth] refused ${caller.kind} ${request.method} ${path}${caller.kind === "session" ? ` (session ${caller.instanceId ?? "unknown"})` : ""}`
    );
    recordHubEvent({
      kind: "request-refused",
      caller: caller.kind,
      machineId: caller.kind === "machine" ? caller.machineId : null,
      method: request.method,
      path,
    });
    return gateRefusal(caller, request.method, path, set);
  };

  const state = (caller: Caller): HubAuthState => ({
    alwaysPairs,
    mode: mode(),
    listens,
    caller: caller.kind,
    claimable: caller.kind === "reader" && caller.claimable,
    device:
      caller.kind === "owner" || caller.kind === "reader"
        ? caller.device
        : null,
  });

  const listDevices = (): OwnerDevice[] =>
    db.devices().map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      createdAt: row.createdAt.getTime(),
      lastUsedAt: row.lastUsedAt?.getTime() ?? null,
      lastAddress: row.lastAddress,
    }));

  /**
   * A device made now: its row, and its token, which leaves the hub this
   * once. A CLI command's is no device the person keeps: it is held in
   * memory for {@link CLI_RUN_MS}, one run's approval, and listed nowhere.
   */
  const addDevice = (
    name: string,
    kind: DeviceKind,
    address: string | null
  ): { device: { id: string; name: string }; token: string } => {
    const token = newToken();
    const id = crypto.randomUUID();
    if (kind === "cli") {
      runs.set(sha256(token), {
        id,
        name,
        expiresAt: Date.now() + CLI_RUN_MS,
      });
      console.log(`[hub-auth] approved one run of "${name}" (${id})`);
      return { device: { id, name }, token };
    }
    const now = new Date();
    db.addDevice({
      id,
      tokenHash: sha256(token),
      name,
      kind,
      createdAt: now,
      lastUsedAt: now,
      lastAddress: address,
      claimable: false,
    });
    console.log(`[hub-auth] paired ${kind} "${name}" (${id})`);
    return { device: { id, name }, token };
  };

  /**
   * `key` is device `deviceId`'s page's from now on, at the dashboard origin
   * `request` came from; a key it takes the place of ends, and every socket
   * opened with it closes.
   */
  const bind = (
    request: Request,
    deviceId: string,
    key: string,
    claimed: boolean
  ): void => {
    const gone = db.bindPageKey({
      deviceId,
      origin:
        pageOrigin(Object.fromEntries(request.headers)) ??
        new URL(request.url).origin,
      keyHash: sha256(key),
      claimed,
      createdAt: new Date(),
    });
    closeSockets((one) => one.key !== null && gone.includes(one.key));
  };

  /**
   * An ask to pair with no key beside it is a page's from before pages had
   * keys, still open as the hub was updated. It holds no key to be let in
   * with, and the build the dashboard serves now has one or makes one: its
   * ask is answered `approved`, which is what has such a page load itself
   * again. Nothing is granted by it: no device, no cookie, no token, no card.
   * Each further ask of the same browser waits a second more: its other tabs,
   * or one tab going round while the dashboard still serves the older build.
   */
  const olderPage = (who: string): PairingStart => {
    sweep();
    const before = reloads.get(who) ?? { asks: 0, since: Date.now() };
    reloads.set(who, { ...before, asks: before.asks + 1 });
    const deviceCode = newToken();
    reloading.add(deviceCode);
    const { href } = new URL("/config/devices", dashboard());
    return {
      deviceCode,
      userCode: "",
      interval: before.asks,
      expiresIn: OLDER_PAGES_MS / 1000,
      hubId: hubId(),
      verificationUri: href,
      verificationUriComplete: href,
    };
  };

  /**
   * A way in for one browser, asked for by this computer's own user (`cawco
   * open`, hub-requests.ts), who is the person as much as a paired device is:
   * its token, which {@link enter} takes once. None while the hub lets in
   * whatever reaches it.
   */
  const wayIn = (): { token?: string } => {
    if (mode() === "trusted") {
      return {};
    }
    sweep();
    const token = newToken();
    ways.set(sha256(token), Date.now() + WAY_IN_MS);
    return { token };
  };

  /** Whether `token` is a way in nobody used yet: used now. */
  const spendWayIn = (token: string): boolean => {
    sweep();
    return ways.delete(sha256(token));
  };

  const start = (
    kind: DeviceKind,
    name: string,
    address: string | null,
    deviceId?: string
  ): PairingStart => {
    sweep();
    while (pairings.size >= PAIRINGS_HELD) {
      const oldest = pairings.entries().next().value;
      if (oldest === undefined) {
        break;
      }
      drop(...oldest);
    }
    const deviceCode = newToken();
    let code = userCode();
    while ([...pairings.values()].some((one) => one.userCode === code)) {
      code = userCode();
    }
    const now = Date.now();
    const pairing: Pairing = {
      deviceCode,
      deviceId,
      userCode: code,
      kind,
      name,
      address,
      at: now,
      expiresAt: now + PAIRING_TTL_MS,
      polledAt: 0,
    };
    pairings.set(deviceCode, pairing);
    console.log(
      `[hub-auth] ${kind} "${name}" at ${address ?? "an unknown address"} asks to pair: ${code}`
    );
    hooks?.asked(pairing);
    changed();
    const verification = new URL("/config/devices", dashboard());
    const complete = new URL(verification);
    complete.searchParams.set("code", code);
    complete.searchParams.set("hub", hubId());
    return {
      deviceCode,
      userCode: code,
      interval: POLL_INTERVAL_S,
      expiresIn: PAIRING_TTL_MS / 1000,
      hubId: hubId(),
      verificationUri: verification.href,
      verificationUriComplete: complete.href,
    };
  };

  /** The person's answer to the pairing showing `code`: whether one was waiting. */
  const answer = (code: string, approve: boolean): boolean => {
    sweep();
    const pairing = [...pairings.values()].find(
      (one) => one.userCode === code && !(one.approved || one.denied)
    );
    if (!pairing) {
      return false;
    }
    if (approve) {
      const known = db.devices().find((row) => row.id === pairing.deviceId);
      pairing.approved = known
        ? { device: { id: known.id, name: known.name } }
        : addDevice(pairing.name, pairing.kind, pairing.address);
    } else {
      pairing.denied = true;
    }
    hooks?.settled(code);
    changed();
    return true;
  };

  const poll = (
    deviceCode: string
  ): { answer: PairingPoll; token?: string; kind?: DeviceKind } => {
    sweep();
    if (reloading.delete(deviceCode)) {
      return { answer: { status: "approved", device: { id: "", name: "" } } };
    }
    const pairing = pairings.get(deviceCode);
    if (!pairing) {
      return { answer: { status: "expired_token" } };
    }
    if (pairing.denied) {
      pairings.delete(deviceCode);
      return { answer: { status: "access_denied" } };
    }
    if (pairing.approved) {
      pairings.delete(deviceCode);
      return {
        answer: { status: "approved", device: pairing.approved.device },
        token: pairing.approved.token,
        kind: pairing.kind,
      };
    }
    const now = Date.now();
    const early = now - pairing.polledAt < (POLL_INTERVAL_S * 1000) / 2;
    pairing.polledAt = now;
    return {
      answer: { status: early ? "slow_down" : "authorization_pending" },
    };
  };

  /** A new machine key, kept sealed for `machineId`; the one before it stops working. */
  const mintMachineKey = (machineId: string): string => {
    const key = randomBytes(32).toString("base64url");
    db.putMachineKey(machineId, key);
    return key;
  };

  /** What a machine's register on `socket` proves: its key's answer to this socket's nonce, a wrong one, or no key on file. */
  const proveSocket = (
    machineId: string,
    nonce: string,
    proof: string | undefined,
    socket: string
  ): "proven" | "wrong" | "unknown" => {
    const answered = (key: string) =>
      Boolean(
        proof && sameMac(socketProof(key, nonce, hubId(), machineId), proof)
      );
    if (proves(machineId, answered, socket)) {
      return "proven";
    }
    return db.machineKey(machineId) ? "wrong" : "unknown";
  };

  /**
   * Whether a register as `machineId` answers this socket's nonce with the
   * key `former` was admitted with: the machine `former` was, re-joining
   * under a new id (its id follows its hostname) with the key it kept.
   */
  const provesFormer = (
    former: string,
    machineId: string,
    nonce: string,
    proof: string | undefined
  ): boolean => {
    const key = db.machineKey(former);
    return Boolean(
      key &&
      proof &&
      sameMac(socketProof(key, nonce, hubId(), machineId), proof)
    );
  };

  /** A connection that proved no key, held until the person admits or refuses its machine. */
  const hold = (entry: Waiting) => {
    const before = waiting.get(entry.machineId);
    if (before && before.socket !== entry.socket) {
      before.close("Another connection from this machine is waiting now.");
    }
    waiting.set(entry.machineId, entry);
    console.log(
      entry.quiet
        ? `[hub-auth] machine ${entry.machineId} (${entry.hostname ?? "no hostname"}, ${entry.address ?? "no address"}) connected through its SSH add's forward before proving the key the add gave it: held, unlisted, until it proves it`
        : `[hub-auth] machine ${entry.machineId} (${entry.hostname ?? "no hostname"}, ${entry.address ?? "no address"}) waits to be admitted`
    );
    recordHubEvent({
      kind: "admission-held",
      machineId: entry.machineId,
      quiet: Boolean(entry.quiet),
    });
    changed();
  };

  /** A held connection closed: its place goes, unless a newer connection holds it. */
  const released = (machineId: string, socket: string) => {
    if (waiting.get(machineId)?.socket === socket) {
      waiting.delete(machineId);
      changed();
    }
  };

  const admit = (machineId: string): boolean => {
    const entry = waiting.get(machineId);
    if (!entry || entry.quiet) {
      return false;
    }
    waiting.delete(machineId);
    refusals.delete(machineId);
    entry.admit(mintMachineKey(machineId));
    console.log(`[hub-auth] machine ${machineId} admitted`);
    changed();
    return true;
  };

  const turnAway = (machineId: string): boolean => {
    const entry = waiting.get(machineId);
    if (!entry || entry.quiet) {
      return false;
    }
    waiting.delete(machineId);
    refusals.set(machineId, connectWords.machineRefused);
    entry.turnAway(connectWords.machineRefused);
    console.log(`[hub-auth] machine ${machineId} refused`);
    changed();
    return true;
  };

  /** Whether the hub holds anything that admits or holds `machineId`: its key, a connection held for it, the person's refusal. */
  const holdsMachine = (machineId: string): boolean =>
    Boolean(db.machineKey(machineId)) ||
    waiting.has(machineId) ||
    refusals.has(machineId);

  /**
   * A removed machine: its key, a connection held for it and the person's
   * refusal of it go, whether or not the fleet ever listed it (one admitted
   * whose agent never proved the key was listed nowhere, and its key stood).
   * If it comes back, it is admitted, or added over SSH, as a new one.
   */
  const forgetMachine = (machineId: string): void => {
    db.forgetMachineKey(machineId);
    refusals.delete(machineId);
    const held = waiting.get(machineId);
    if (held) {
      waiting.delete(machineId);
      held.close("This machine was removed.");
    }
    changed();
  };

  /** The words the person refused `machineId` in, while that refusal stands. */
  const refusalOf = (machineId: string): string | undefined =>
    refusals.get(machineId);

  /**
   * The caller of a route handler: as the gate classified its request (the
   * root app's `.request` hook, server.ts, which Elysia hands the same
   * Request a handler gets), else read from it, for one the gate never saw.
   * Read a second time, a machine's proof is one the gate already spent
   * (`machineOf`, against replay), so a handler saw an owner on a trusted
   * hub and no one on a pairing one: `session-identities/install`'s "its own
   * sessions only" never held, and no LFS read knew its machine.
   */
  const callerOf = (request: Request, address: string | null): Caller => {
    const known = gated.get(request);
    if (known) {
      return known;
    }
    const header: Headers = (name) => request.headers.get(name);
    return classify(
      header,
      request.method,
      new URL(request.url).pathname,
      clientAddressOf(header, address)
    );
  };

  /**
   * Paired devices required from now on: the device that asks is the first,
   * a browser with its page's `key`; every machine connected now is
   * admitted, and every page the hub trusted by its network opens its
   * sockets again as what it is, a paired device or one that must pair.
   */
  const requirePairing = (
    request: Request,
    socket: string | null,
    device: { kind: "app" | "browser"; name: string | undefined },
    key: string | null
  ) => {
    const made = addDevice(
      device.kind === "browser"
        ? browserName(request.headers.get("user-agent"))
        : cleanName(device.name, "The CawCo app"),
      device.kind,
      clientAddressOf((name) => request.headers.get(name), socket)
    );
    if (key) {
      bind(request, made.device.id, key, false);
    }
    db.setPairingRequired(true);
    console.log(
      `[hub-auth] paired devices are required now; "${made.device.name}" is the first`
    );
    hooks?.pairingOn();
    closeSockets((one) => one.deviceId === null);
    changed();
    return made;
  };

  /** The page keys that the writes a paired browser's page seals stand on (artifacts/write-key.ts); null for a caller whose pages' stand on none. */
  const keyringOf = (request: Request): WriteKeyring => {
    const caller = callerOf(request, null);
    return caller.kind === "owner" && caller.key !== null && caller.device
      ? db.pageKeys(caller.device.id)
      : null;
  };

  /** Whether a page reached the hub over https: its cookie then carries `__Host-` and `Secure`. */
  const secureFor = (request: Request): boolean =>
    (
      pageOrigin(Object.fromEntries(request.headers)) ??
      request.headers.get("x-forwarded-proto") ??
      ""
    ).startsWith("https");

  const routes = () =>
    new Elysia()
      // What this request is to the hub, and the mode: every client reads it
      // to know whether to pair. A paired browser's cookie is given to it
      // again, so its pairing lasts from its latest visit (core `ownerCookie`).
      .get("/api/auth", ({ request, server, set }): HubAuthState => {
        const now = state(callerOf(request, addressOf(server, request)));
        const token = ownerCookieTokens(request.headers.get("cookie")).find(
          (one) => deviceOf(one, null)?.device.id === now.device?.id
        );
        if (now.device && token) {
          set.headers["set-cookie"] = ownerCookie(token, secureFor(request));
        }
        return now;
      })
      // A browser paired before pages had keys: its first page brings one with
      // the cookie alone, once (db schema.ts `claimable`). The same key again
      // is an answer that was lost, or another tab; any other is refused, and
      // the person lets that browser in again.
      .post(
        "/api/auth/page-key",
        hidden,
        ({ request, server }): { ok: true } | ReturnType<typeof keyHeld> => {
          const caller = callerOf(request, addressOf(server, request));
          if (caller.kind === "owner") {
            return { ok: true };
          }
          const key = pageKeyOf((name) => request.headers.get(name));
          if (!(caller.kind === "reader" && caller.claimable && key)) {
            return keyHeld();
          }
          bind(request, caller.device.id, key, true);
          console.log(
            `[hub-auth] browser "${caller.device.name}" (${caller.device.id}) brought its page's key`
          );
          return { ok: true };
        }
      )
      // A client asks to be paired. Only in pairing mode: a trusted hub has
      // nothing to pair.
      .post(
        "/api/pair",
        {
          body: t.Object({
            kind: t.Union([
              t.Literal("browser"),
              t.Literal("app"),
              t.Literal("cli"),
            ]),
            name: t.Optional(t.String()),
          }),
        },
        ({ body, request, server }) => {
          if (mode() === "trusted") {
            return problem(409, {
              code: "hub-trusts-network-so",
              detail:
                "This hub trusts its network, so there is nothing to pair: every device on it reaches the fleet.",
            });
          }
          const header: Headers = (named) => request.headers.get(named);
          const address = clientAddressOf(header, addressOf(server, request));
          const known =
            body.kind === "browser" ? browserOf(header, address) : undefined;
          if (body.kind === "browser" && !pageKeyOf(header)) {
            return olderPage(known?.id ?? address ?? "");
          }
          const name =
            body.kind === "browser"
              ? browserName(request.headers.get("user-agent"))
              : cleanName(
                  body.name,
                  body.kind === "app" ? "The CawCo app" : "The cawco command"
                );
          return start(body.kind, name, address, known?.id);
        }
      )
      // RFC 8628 §3.4: the client polls with its device code. Approved, a
      // browser gets its cookie on this answer and never sees the token, and
      // the key its page polls with is that device's.
      .post(
        "/api/pair/poll",
        { body: t.Object({ deviceCode: t.String({ minLength: 1 }) }) },
        ({ body, request, set }) => {
          const polled = poll(body.deviceCode);
          if (
            polled.answer.status === "approved" &&
            polled.kind === "browser"
          ) {
            const key = pageKeyOf((name) => request.headers.get(name));
            if (key) {
              bind(request, polled.answer.device.id, key, false);
            }
            if (polled.token) {
              set.headers["set-cookie"] = ownerCookie(
                polled.token,
                secureFor(request)
              );
            }
            return polled.answer;
          }
          return polled.token && polled.answer.status === "approved"
            ? { ...polled.answer, token: polled.token }
            : polled.answer;
        }
      )
      // A browser with a way in (`cawco open`, the installer's address) is
      // paired by it, with no code to approve: this computer's own user gave it.
      .post(
        "/api/pair/enter",
        { body: t.Object({ token: t.String({ minLength: 1 }) }) },
        ({ body, request, server, set }) => {
          const header: Headers = (name) => request.headers.get(name);
          const key = pageKeyOf(header);
          if (!key) {
            // The link stays good: the page that is loaded again takes it.
            return pageOlder();
          }
          if (!spendWayIn(body.token)) {
            return problem(410, {
              code: "way-in-spent",
              detail: WAY_IN_SPENT,
            });
          }
          const address = clientAddressOf(header, addressOf(server, request));
          const known = browserOf(header, address);
          if (known) {
            bind(request, known.id, key, false);
            return { device: known };
          }
          const made = addDevice(
            browserName(request.headers.get("user-agent")),
            "browser",
            address
          );
          bind(request, made.device.id, key, false);
          set.headers["set-cookie"] = ownerCookie(
            made.token,
            secureFor(request)
          );
          changed();
          return { device: made.device };
        }
      )
      .get("/api/pair/requests", () => frame().requests)
      .post("/api/pair/requests/:userCode/approve", ({ params }) =>
        answer(params.userCode, true)
          ? { ok: true }
          : problem(404, {
              code: "no-pairing-waits-code",
              detail:
                "No pairing waits with that code: it was answered, or it expired.",
            })
      )
      .post("/api/pair/requests/:userCode/deny", ({ params }) =>
        answer(params.userCode, false)
          ? { ok: true }
          : problem(404, {
              code: "no-pairing-waits-code",
              detail:
                "No pairing waits with that code: it was answered, or it expired.",
            })
      )
      .get("/api/devices", ({ request, server }) => ({
        devices: listDevices(),
        current:
          state(callerOf(request, addressOf(server, request))).device?.id ??
          null,
      }))
      .delete("/api/devices/:id", ({ params }) => {
        const devices = db.devices();
        if (!devices.some((row) => row.id === params.id)) {
          return problem(404, {
            code: "no-paired-device-has",
            detail: "No paired device has that id.",
          });
        }
        if (mode() === "pairing" && devices.length === 1) {
          return problem(409, {
            code: "only-paired-device-pair",
            detail:
              "This is the only paired device. Pair another device, or turn off Require paired devices, before removing it.",
          });
        }
        db.removeDevice(params.id);
        touched.delete(params.id);
        closeSockets((one) => one.deviceId === params.id);
        console.log(`[hub-auth] device ${params.id} removed`);
        return { ok: true };
      })
      // The setting. On: the device that turns it on is the first paired
      // one (a browser gets its cookie on this answer, the app its token),
      // and every machine connected now is admitted. Off: the hub trusts its
      // network again, and every device and machine key is forgotten.
      .put(
        "/api/auth/pairing",
        {
          body: t.Object({
            required: t.Boolean(),
            kind: t.Optional(t.Union([t.Literal("browser"), t.Literal("app")])),
            name: t.Optional(t.String()),
          }),
        },
        ({ body, request, server, set }) => {
          const caller = callerOf(request, addressOf(server, request));
          if (!body.required) {
            if (alwaysPairs) {
              return problem(409, {
                code: "pairing-stays",
                detail: listensWords.pairingStays,
              });
            }
            pairingOff(false);
            return { mode: mode(), device: null };
          }
          if (mode() === "pairing") {
            return state(caller);
          }
          const kind = body.kind ?? "browser";
          const key =
            kind === "browser"
              ? pageKeyOf((name) => request.headers.get(name))
              : null;
          if (key === undefined) {
            // Its cookie alone would only read, and it would be the one device.
            return pageOlder();
          }
          const made = requirePairing(
            request,
            addressOf(server, request),
            { kind, name: body.name },
            key
          );
          if (kind === "browser") {
            set.headers["set-cookie"] = ownerCookie(
              made.token,
              secureFor(request)
            );
            return { mode: mode(), device: made.device };
          }
          return { mode: mode(), device: made.device, token: made.token };
        }
      )
      .get("/api/machines/waiting", () => frame().waiting)
      .post("/api/machines/waiting/:machineId/admit", ({ params }) =>
        admit(params.machineId)
          ? { ok: true }
          : problem(404, {
              code: "machine-not-waiting-left",
              detail: "That machine is not waiting: it left, or was answered.",
            })
      )
      .post("/api/machines/waiting/:machineId/refuse", ({ params }) =>
        turnAway(params.machineId)
          ? { ok: true }
          : problem(404, {
              code: "machine-not-waiting-left",
              detail: "That machine is not waiting: it left, or was answered.",
            })
      );

  return {
    /** Admits a machine that waits to be admitted, as an Admit click does: an install's code is the person's say-so. */
    admit,
    allows,
    callerOf,
    classify,
    forgetMachine,
    frame,
    gate,
    hold,
    holdSocket,
    holdsMachine,
    keyringOf,
    mintMachineKey,
    mode,
    pairingOff,
    provesFormer,
    proveSocket,
    refusalOf,
    released,
    releaseSocket,
    routes,
    /** The server's side of a mode change or a device's removal, set once at start. */
    setHooks(next: HubAuthHooks) {
      hooks = next;
    },
    wayIn,
  };
};

/** What {@link createHubAuth} makes: the hub's word on who asks. */
export type HubAuthShape = ReturnType<typeof createHubAuth>;

/**
 * The hub's word on who asks, as one of its services. Its layer is in
 * hub-layer.ts: what it is built from (a browser's pass, the dashboard's
 * address) imports this file.
 */
export class HubAuth extends Context.Service<HubAuth, HubAuthShape>()(
  "HubAuth"
) {}
