/**
 * A project's browser (Projects spec D30, §5.11): one Chrome per project per
 * machine, run by the machine's agent, where the project's agents browse and
 * its sign-ins last. A session outside any project uses its machine's. It
 * runs in a container (neko's Chromium, our image on top) wherever the
 * machine has a container runtime, and as a local Chromium where it has none
 * (agent `browser/`). These are the shapes every hop speaks: the key, the
 * agent's ports, the daemon's {@link BrowserFrame} and the hub's commands.
 */

/**
 * Which browser: a project's, or the machine's for sessions outside any
 * project; one agent's own (`agent:<its door>`, agent door.ts), which holds
 * the sign-ins the person gave it alone; or one made for a single sign-in
 * every project gets (`signin:<its ask>`), which no agent has a door to and
 * which goes once that sign-in is carried (agent sign-in-browsers.ts).
 */
export type BrowserKey =
  SharedBrowserKey | `agent:${string}` | `signin:${string}`;

/** A browser several agents share: a project's, or the machine's for sessions outside any project. */
export type SharedBrowserKey = `project:${string}` | `machine:${string}`;

/** Who shares a {@link SharedBrowserKey}'s browser: a project's agents, or every chat with no project on a machine. */
export type BrowserSharers = "project" | "projectless";

export const sharersOf = (key: SharedBrowserKey): BrowserSharers =>
  key.startsWith("machine:") ? "projectless" : "project";

/** Who keeps a sign-in made in an agent's browser: the asking agent alone, its project (its machine's sessions outside any project, for one outside any), or every project. */
export type SignInShare = "agent" | "project" | "everyone";

/**
 * A sign-in a browser holds for its ask, as its machine keeps it: one the
 * person gave the browser's agent alone (`agent`), one made for everyone who
 * shares the browser (`project`), or a copy of one they gave every project
 * (`everyone`).
 */
export interface BrowserSignIn {
  /** The browser ask it was made for. */
  id: string;
  /** The page's origin the ask named. */
  origin: string;
  share: SignInShare;
  /** When it was made, ms epoch. */
  since: number;
  /** Every site it is on here, by registrable domain: the asked one, and each the person's page went through (an identity provider's). */
  sites: string[];
}

/** A sign-in given to every project as it travels: its cookies and storage, whole. Between the machine that holds it and the hub alone. */
export interface CarriedSignIn extends BrowserSignIn {
  carried: CarriedStores;
  /** Of `sites`, those the person signed in to: they take the place of what a browser had there. Any other fills a browser that had nothing there. */
  own: string[];
}

/** What a sign-in is made of, as a browser gives it and takes it (agent sign-ins.ts). */
export interface CarriedStores {
  /** As `Storage.setCookies` takes them. */
  cookies: Record<string, unknown>[];
  /** Each origin's IndexedDB, as one snapshot. */
  databases: { origin: string; snapshot: string }[];
  /** Each origin's localStorage. */
  storage: { items: [string, string][]; origin: string }[];
}

/** Which host runs a browser on its machine: a container where a runtime answers, a local Chromium where none does. */
export type BrowserHostKind = "container" | "local";

/**
 * The agent's ports for browsers: the machine's one DevTools gate first
 * ({@link BROWSER_GATE_PORT}), and after it four per browser started, in
 * this order: neko's HTTP, Chromium's DevTools, the media port (UDP and TCP,
 * the same number) and its dashboard door (agent browser/dashboard-door.ts).
 * The gate, HTTP, DevTools and the door listen on 127.0.0.1 alone; media on
 * every address. The local host uses DevTools and the door only. A browser
 * takes its four when it first starts, not before.
 *
 * Below Linux's ephemeral range, 32768–60999 ("The default values are 32768
 * and 60999 respectively", kernel Documentation/networking/ip-sysctl.rst,
 * `ip_local_port_range`), where any socket the kernel gives a port to could
 * hold one first (43000–43060 until 2026-10-26). IANA's registry assigns
 * none of 14060–14140, Wikipedia's list of TCP and UDP port numbers names no
 * use of one, and nmap-services finds each open on at most 0.033% of hosts
 * (all read 2026-10-26). scripts/fixed-ports-check.ts holds every port
 * constant out of that range.
 */
export const BROWSER_PORTS = { first: 14_070, last: 14_131 } as const;

/** The machine's DevTools gate: every session's browser tool, every browser, by the path's gate id. */
export const BROWSER_GATE_PORT = BROWSER_PORTS.first;

/**
 * The screen of a project's browser on both hosts, and the size of the view
 * the person takes it over in: neko's desktop on the container host (its
 * Chromium maximized on it, the browser's own UI in view); on the local
 * host the headless virtual screen, the window, and the page the take-over
 * shows, laid out at it (local-host.ts, cdp-takeover.ts).
 */
export const BROWSER_SCREEN = { width: 1280, height: 800 } as const;

/** How many ports one browser takes from {@link BROWSER_PORTS} (env-ports.ts `browserPorts`). */
export const BROWSER_PORTS_EACH = 4;

/**
 * One browser's ports; `http` and `media` are the container host's alone.
 * `door`, its dashboard door's, is absent from a row a machine reported
 * before browsers had one.
 */
export interface BrowserPorts {
  devtools: number;
  door?: number;
  http?: number;
  media?: number;
}

/** How many browsers {@link BROWSER_PORTS} holds on one machine. */
export const BROWSER_SLOTS = Math.floor(
  (BROWSER_PORTS.last - BROWSER_GATE_PORT) / BROWSER_PORTS_EACH
);

export type BrowserState =
  | "pulling"
  | "building"
  | "starting"
  | "live"
  | "stopping"
  | "asleep"
  | "failed";

/**
 * Why a running browser can't hand a site's passkey request to the person:
 * its Chromium is too `old` to take the extension that hears one (agent
 * passkey-extension.ts), or adding or starting that `failed`.
 */
export type BrowserPasskeyFault = "failed" | "old";

/** The machine's container runtime as the agent found it, or the sentence that names the install. */
export type BrowserRuntime =
  | { kind: "docker" | "podman"; endpoint: string; version: string }
  | { missing: string };

/** One browser as its machine reports it. */
export interface BrowserRow {
  /**
   * Its gate refuses every agent now, a take-over in its record or not: one
   * handed back or whose browser stopped is released a moment after. The
   * agents can use the browser once a row has neither.
   */
  closed?: true;
  /** It is `failed` because its hand-back gave up and its machine stopped it, not because it did not start. */
  handBackGaveUp?: true;
  host: BrowserHostKind;
  key: BrowserKey;
  /** ms epoch of the last agent connection or viewer. */
  lastUsedAt: number;
  name: string;
  /** Why it is `failed` is the person's to put right: what they do, and the command that does it, where one does. */
  next?: { command?: string; words: string };
  /** While it is live and no passkey can be used in it: why. */
  noPasskeys?: BrowserPasskeyFault;
  /**
   * The origin of the page the person's view shows (neko's front window on
   * the container host, the screencast's page on the local host), as the
   * machine reads it through its own DevTools link; absent while that page
   * is none (`about:blank`, no page). For the person's band alone: the gate
   * never sends it to an agent.
   */
  origin?: string;
  ports?: BrowserPorts;
  /** How far what it needs first is, while `state` is `pulling` or `building`: the image's steps, or the percent of the Chromium a machine with none downloads. */
  progress?: { done: number; total: number; what: "chromium" | "image" };
  /** The sign-ins it holds for one agent alone or for every project; absent for none. */
  signIns?: BrowserSignIn[];
  state: BrowserState;
  /** Who holds the browser privately, since when, and the ask it answers; null while no one does. */
  takeover: { by: string | null; since: number; requestId?: string } | null;
  viewers: number;
  /** Why it is `failed`, one sentence. */
  why?: string;
}

/** What a machine can do for passkey relay. */
export interface PasskeyRelayCapability {
  /** Has a BLE adapter for capturing FIDO adverts. */
  hasBle: boolean;
  /** Has /dev/vhci for injecting adverts into containers. */
  hasVhci: boolean;
}

/** Daemon-originated: the machine's runtime and every browser on it, whole, on each change. */
export interface BrowserFrame {
  browsers: BrowserRow[];
  /** The machine makes a sign-in where those who keep it alone reach it ({@link SignInShare}); absent from an agent that would leave every one with the project. */
  keepsSignIns?: true;
  kind: "browsers";
  machineId: string;
  /** What this machine can do for passkey relay; absent when neither is available. */
  passkeyRelay?: PasskeyRelayCapability;
  runtime: BrowserRuntime;
}

/** The ICE relay a browser's media is given as it starts: the fleet's stream relay, with a credential minted for it. */
export interface BrowserRelay {
  credential: string;
  /**
   * The relay's machine and its own LAN and tailnet addresses (empty while
   * that machine has not said them yet): a browser composes its ICE URLs
   * from them (agent relay-urls.ts). Absent from a viewer's use.
   */
  reach?: BrowserRelayReach;
  /** The relay's public URLs, as every viewer is given them. */
  urls: string[];
  username: string;
}

/** Where the relay's machine is, as a browser of the fleet composes its ICE URLs from it. */
export interface BrowserRelayReach {
  lan: string[];
  machineId: string;
  tailnet: string[];
}

/** Hub → daemon: start the browser of `key` (or wake it), with the stream relay when the fleet has one. Answers the {@link BrowserRow}. */
export const BROWSER_START = "browser.start";
export interface BrowserStartArgs {
  key: BrowserKey;
  relay?: BrowserRelay;
}

/**
 * What a machine reads at the hub's `GET /api/preview-names`: the names the
 * hub's previews stand on, what `artifact_browse` hands a session's browser. A browser
 * container's loopback is its own, so where those names resolve to the
 * machine's loopback the container maps them to the machine (agent
 * container-host.ts).
 */
/** The hub's answer at `GET /api/preview-names`. */
export interface PreviewNames {
  /**
   * The names as Chromium's `--host-resolver-rules` takes them (`*.example.com`,
   * `example.com`, a host), with one of them to resolve; null when the
   * previews' addresses name an IP alone.
   */
  names: { patterns: string[]; sample: string } | null;
}

/** Hub → daemon: stop the browser of `key`, keeping its profile. */
export const BROWSER_STOP = "browser.stop";

/** Hub → daemon: stop the browser of `key` and delete its profile (a forgotten project). */
export const BROWSER_REMOVE = "browser.remove";

/**
 * Hub → daemon: the sign-in the browser of `key` (a `signin:` one) was made
 * for, once handed back: answers {@link CarriedSignIn}. Asked again as often
 * as it takes: the browser stays until the hub has it and removes it.
 */
export const BROWSER_SIGN_IN_READ = "browser.signInRead";

/**
 * Hub → daemon: the browser of `key` takes sign-in `put`, given to every
 * project, or gives up sign-in `drop` (the person took it back), woken for
 * it when it sleeps. A drop clears the sign-in's sites there and loads the
 * pages on them again; an agent's own browser left with none of its own is
 * removed, its agent back on its project's. Refused while the person holds
 * the browser. Answers its {@link BrowserRow}, or null once it is gone.
 */
export const BROWSER_SIGN_INS = "browser.signIns";
export interface BrowserSignInsArgs {
  drop?: string;
  key: BrowserKey;
  put?: CarriedSignIn;
}

/**
 * Hub → daemon, as a `browser_ask` parks: the page of the browser of `key`
 * that the door `workspaceId` (its workspace's, else its session's own:
 * agent door.ts) has open on `origin`, the one it drove last when it has
 * several. The ask is pinned to that page, so a take-over shows it and no
 * other, whatever tab opens after. Refused, in the agent's words, when the
 * door has no page open on that origin there (its pages closed with its
 * work item, the browser stopped, or it never opened one). Answers
 * {@link BrowserAskedPage}.
 */
export const BROWSER_PAGE = "browser.page";
export interface BrowserPageArgs {
  key: BrowserKey;
  origin: string;
  workspaceId: string;
}
export interface BrowserAskedPage {
  targetId: string;
}

/**
 * Hub → daemon: the person takes over the browser of `key`, privately (the
 * shield, agent `browser/shield.ts`): every agent connection cut and new
 * ones refused, a page brought to the front, control given to the person.
 * A browser ask taken names `targetId`, the page it was pinned to as it
 * parked ({@link BROWSER_PAGE}): that page comes to the front, open again
 * when it went with its session's process or the browser's run, and the
 * take-over is refused when the agent closed it. With none (a take-over from a
 * session's panel), the newest page of `workspaceId` (the session's door),
 * else the page the view shows now. `origin` is the page the ask named.
 * Sent again (after the daemon restarted) it keeps the take-over it holds.
 *
 * With `signIn`, the ask is a sign-in, and `share` says who keeps it: it is
 * made in the browser of those alone (agent sign-in-browsers.ts). Where that
 * is not `key`, the page opens there again by its address; one that comes up
 * on another origin than the asked one refuses the take-over
 * ({@link SignInPageMoved}) until it is asked again with `moved`, so the
 * person knows before they type. Answers the {@link BrowserRow} of the
 * browser they hold, whichever it is.
 */
export const BROWSER_SHIELD = "browser.shield";
export interface BrowserShieldArgs {
  key: BrowserKey;
  origin?: string;
  requestId?: string;
  signIn?: {
    /** The person was told the page opens elsewhere there ({@link SignInPageMoved}), and goes on. */
    moved?: true;
    share: SignInShare;
  };
  targetId?: string;
  workspaceId?: string;
}

/**
 * A sign-in's page, opened again in the browser of those who keep it, came
 * up on `landed` and not on the origin the ask named (null: on no site at
 * all): what was begun there before (a sign-in under way, a form) is likely
 * lost. The machine's refusal says so typed (core frames.ts `ControlRefusal`
 * `page-moved`), and the hub tells the person on the ask's card.
 */
export class SignInPageMoved extends Error {
  readonly landed: string | null;
  constructor(landed: string | null) {
    super(`The page opened on ${landed ?? "no site"}.`);
    this.landed = landed;
  }
}

/**
 * Hub → daemon: the person hands the browser of `key` back: control taken
 * from them, the front page loaded again by GET, the clipboard emptied,
 * the gate open. Answers {@link BrowserHandback}.
 */
export const BROWSER_HANDBACK = "browser.handback";

/**
 * Hub → daemon: the machine's browsers as its records hold them now, whole
 * (a {@link BrowserFrame}): what the hub reads as the machine registers, so
 * its rows, take-overs included, are the machine's own and never a copy the
 * hub kept while it was away.
 */
export const BROWSER_ROWS = "browser.rows";

/** Hub → daemon: how many views of the browser of `key` are open now; with none for two minutes a take-over is handed back. */
export const BROWSER_VIEWERS = "browser.viewers";
export interface BrowserViewersArgs {
  count: number;
  key: BrowserKey;
}

/**
 * Hub → daemon: a neko session of its own for one viewer of the browser of
 * `key` (container host), woken first when it sleeps. The hub swaps it in
 * for whatever credential the viewer's client sent, on every request and
 * socket of that viewer (hub browser-routes.ts). Answers
 * {@link BrowserViewerSession}; refused on the local host, which has no neko.
 */
export const BROWSER_VIEWER_TOKEN = "browser.viewerToken";
export interface BrowserViewerSession {
  /** neko's id for the session: the relay credentials minted for its video are named for it (hub browser-routes.ts `iceServersFor`). */
  session: string;
  token: string;
}

/**
 * Hub → daemon: the machine's one browser listener, opened when it has none,
 * answering only `token` from then on (core `RELAY_HEADER`, as a preview
 * listener does). It serves {@link browserMount}`/api/*` (neko's REST and
 * `/api/ws`, container host) and `/cdp` (the take-over view, local host).
 * Answers `{ port }`.
 */
export const BROWSER_LISTEN = "browser.listen";

/** What {@link BROWSER_LISTEN} answers: the port the machine's browser listener is on. */
export interface BrowserListening {
  port: number;
}
export interface BrowserListenArgs {
  token: string;
}

/** What a session's browser tool is launched with: its config file (agent browser/door.ts). */
export interface BrowserDoor {
  config: string;
}

/** A browser control that names its browser alone (stop, remove, hand back, a viewer's session). */
export interface BrowserKeyArgs {
  key: BrowserKey;
}

/** Where the machine's browser listener serves the browser of `key`. */
export const browserMount = (key: BrowserKey): string =>
  `/__cawco/browser/${encodeURIComponent(key)}`;

/**
 * The close a local browser's view opens again at once (agent cdp-watch.ts):
 * what it shows moved, to another page in front or to a take-over's own
 * screencast. Never a refusal: the hub's are 4000 plus an HTTP status.
 */
export const BROWSER_VIEW_MOVED = 4205;

/**
 * The close of a take-over's view as the browser is handed back, and of one
 * opened before the screen heard so: nothing failed, and what the browser
 * shows next opens once its machine says it is the agents' again.
 */
export const BROWSER_VIEW_HANDED_BACK = 4206;

/** How long a take-over stands with no view open before the daemon hands it back itself. */
export const TAKEOVER_UNWATCHED_MS = 2 * 60_000;

/**
 * The layout the person takes the browser over in (agent cdp-takeover.ts):
 * the desktop's, driven by a mouse; or a phone's, the page laid out at
 * `width` × `height` CSS px (the room the view has for it), drawn at
 * `scale` device px to each, and driven by touch. The desktop's with no
 * `height` is the browser's own viewport, the page laid out as it is
 * watched, so nothing moves as control changes hands at a desk; with
 * `height`, the page is {@link BROWSER_SCREEN}'s width by `height` CSS px:
 * a phone's room at the picture's opening zoom, so the picture fills it.
 * Only the page's shape and its input change, never the browser's
 * identity (its user agent and client hints stay the desktop's).
 */
export type TakeoverLayout =
  | { form: "desk"; height?: number }
  | {
      form: "phone";
      width: number;
      height: number;
      scale: number;
      landscape: boolean;
    };

/** One finger on a phone layout's page, in its CSS px; `id` stays the finger's while it is down. */
export interface TakeoverTouchPoint {
  id: number;
  x: number;
  y: number;
}

/**
 * What a take-over's view sends beside its pointer and keys: the layout
 * (first on every connection, and on each change), the fingers on a
 * phone layout's page at `time` (the phone's own clock, ms since the
 * epoch: the page's fling takes its speed from the fingers' spacing), a
 * finger held still on it (`hold`), which selects the word under it and
 * activates nothing, that finger dragged on (`select`), which carries the
 * selection to the word under it, the page loaded again (`reload`: a
 * site that chose its markup by touch as it loaded takes the layout's),
 * the page before it in its own history (`back`), another address opened
 * in it (`go`, core web-address.ts `typedAddress`),
 * and where the page's focus stands asked (`askFocus`: the daemon answers
 * a {@link TakeoverFocus} when the page has one), for the desktop layout's
 * zoom to open on it.
 */
type TakeoverMessage =
  | { t: "layout"; layout: TakeoverLayout }
  | {
      t: "touch";
      phase: "start" | "move" | "end" | "cancel";
      points: TakeoverTouchPoint[];
      time: number;
    }
  | { t: "hold"; x: number; y: number }
  | { t: "select"; x: number; y: number }
  | { t: "reload" }
  | { t: "back" }
  | { t: "go"; url: string }
  | { t: "askFocus" };

/**
 * Everything a take-over's view sends its daemon, as JSON text (agent
 * cdp-takeover.ts `cdpInputOf`): the person's pointer, wheel, keys and
 * words, in the page's CSS px, and the {@link TakeoverMessage}s.
 */
export type TakeoverInput =
  | {
      t: "move" | "down" | "up";
      x: number;
      y: number;
      button?: "left" | "middle" | "right";
      modifiers?: number;
    }
  | { t: "wheel"; x: number; y: number; dx: number; dy: number }
  | { t: "key"; type: "down" | "up"; key: string; modifiers?: number }
  | { t: "text"; text: string }
  | TakeoverMessage;

/** What a take-over's daemon tells its view beside the frames: where the page's focus stands, in its CSS px, once a desktop layout is laid out, and when the view asks. */
export interface TakeoverFocus {
  height: number;
  t: "focus";
  width: number;
  x: number;
  y: number;
}

/**
 * What a take-over's daemon tells its view beside the frames as the page
 * moves: its whole address, null while it shows no web page, and whether
 * there is a page to go back to. Said on the view's own socket alone: the
 * browser's row carries no more of it than its origin.
 */
export interface TakeoverPage {
  back: boolean;
  t: "page";
  url: string | null;
}

/** The most device px a phone layout draws each CSS px at: a phone's 3x. */
export const TAKEOVER_SCALE_MOST = 3;

/** What a hand-back answers: the front page's origin, and nothing else of it. */
export interface BrowserHandback {
  key: BrowserKey;
  /** The front page's origin as it was handed back; null when no page was in front. */
  origin: string | null;
  /** The browser ask the take-over answered, when it answered one. */
  requestId?: string;
  signIn?: SignInHandedBack;
}

/** What a sign-in's hand-back came to, for its ask's session. */
export interface SignInHandedBack {
  /** The origins of the pages the asking agent has in its browser now, open or about to open again. */
  pages: string[];
  share: SignInShare;
  /** The sites it is on; none when nothing was signed in. */
  sites: string[];
}

/**
 * A sign-in the person made for an agent, on its ask, as Settings lists it.
 */
export interface KeptSignIn {
  /** The chat that asked: whose it is alone, for `agent`. */
  asker: { instanceId: string; title: string } | null;
  id: string;
  /** Once it is taken back: each machine it is still on, away or not yet done with it. */
  left?: { away: boolean; machineName: string }[];
  /** The machine whose browser holds it; null for one every project has. */
  machineName: string | null;
  /** The project it is for, or of the chat that asked; null for one outside any. */
  projectId: string | null;
  share: BrowserSignIn["share"];
  /** When it was made, ms epoch. */
  since: number;
  /** What the site is, in the asking agent's words, else its address. */
  site: string;
  /** Every site it is on, by registrable domain, the one signed in to first. */
  sites: string[];
}

/** Hub-originated, to the person's own sockets alone: every sign-in they made for an agent, whole, as the socket opens and on each change. */
export interface KeptSignInsFrame {
  instanceId?: undefined;
  kind: "kept_sign_ins";
  signIns: KeptSignIn[];
}

/**
 * One browser of the fleet as the hub lists it (`GET /api/browsers`, and
 * {@link BrowserListFrame}): the row its machine last reported, kept by the
 * hub, with the machine's name and what the machine says of it now (`why`,
 * `next`, `progress`, `origin`, `noPasskeys`, from its latest frame).
 */
export interface ListedBrowser {
  /** What the person holds it for, while they do: the site the agent asked about, and, for a sign-in, who can use it once it is handed back. */
  asked?: { origin: string; share?: SignInShare; site?: string };
  /** {@link BrowserRow.handBackGaveUp} */
  handBackGaveUp?: true;
  host: BrowserHostKind;
  key: BrowserKey;
  /** ms epoch of the last agent connection or viewer. */
  lastUsedAt: number;
  machineId: string;
  machineName: string;
  name: string;
  /** {@link BrowserRow.next} */
  next?: BrowserRow["next"];
  /** {@link BrowserRow.noPasskeys} */
  noPasskeys?: BrowserPasskeyFault;
  /** The origin of the page the person's view shows; absent while it shows none. */
  origin?: string;
  /** What this browser's machine can do for passkey relay; absent when neither is available. */
  passkeyRelay?: PasskeyRelayCapability;
  /** {@link BrowserRow.progress} */
  progress?: BrowserRow["progress"];
  /** The project of a `project:` key; null for a machine's own browser. */
  projectId: string | null;
  state: BrowserState;
  /** Who holds it privately: the asking workspace, `""` when nobody asked; null while nobody does. */
  takeover: { by: string; requestId: string | null; since: number } | null;
  /** Why it is `failed`, one sentence. */
  why?: string;
}

/**
 * Hub-originated, to every dashboard socket (the app's included): every
 * browser of the fleet, whole, as the socket opens and on each change of
 * any (a machine's frame, a start, stop, take-over, hand-back or removal).
 * A view paints from it and follows it, and never polls.
 */
export interface BrowserListFrame {
  browsers: ListedBrowser[];
  kind: "browser_list";
}

/**
 * Daemon-originated: a take-over ended on the machine, whichever way: the
 * person's Hand back, no view open for {@link TAKEOVER_UNWATCHED_MS}, or the
 * browser stopped. Sent before the record's own frame, so the hub learns
 * every end the same way and with the page's origin; the ask's session is
 * told once that frame says the browser is usable ({@link BrowserRow}).
 */
export interface BrowserHandedBackFrame extends BrowserHandback {
  kind: "browser_handback";
  machineId: string;
  why: "person" | "unwatched" | "stopped";
}

/**
 * The FIDO URI of a hybrid QR the daemon made for a WebAuthn ceremony in a
 * take-over's browser (agent passkey-bridge.ts), for the person to scan with
 * their phone's camera. The daemon sends it to the hub,
 * which broadcasts it as it arrives to every dashboard socket (the app's
 * included): a dashboard renders the QR, and the app starts the caBLE transport. Expires after
 * {@link PASSKEY_QR_TTL_MS}.
 */
export interface PasskeyQrFrame {
  /** Where the hub's dashboard is reached over https, for the extension that answers {@link passkeyRequestIn} (passkey-extension.ts). The hub adds it with a request. */
  addresses?: string[];
  /** The browser ask the person took the browser over for: who asked, what the site is and why. The hub adds it; absent when nobody asked. */
  asked?: { instanceId: string; reason: string; site?: string };
  /** The page asks for a new passkey; absent, for one the person has. */
  creates?: true;
  /** The page's own request for a new passkey, in place of {@link PasskeyQrFrame.request}. */
  creation?: PasskeyCreation;
  /** The FIDO CTAP URI the QR encodes (`FIDO:/`). */
  fidoUri: string;
  instanceId?: undefined;
  /** The browser the passkey prompt appeared in. */
  key: BrowserKey;
  kind: "passkey_qr";
  /** The machine whose browser showed the QR. */
  machineId: string;
  /** ms epoch when the QR was made; it expires at `raisedAt + PASSKEY_QR_TTL_MS`. */
  raisedAt: number;
  /** The page's own request, for a passkey on the computer in front of the person to answer; absent where only a phone can ({@link PasskeyRequest}). */
  request?: PasskeySignIn;
  /** The origin of the page that asked (`https://github.com`). */
  rpOrigin?: string;
}

/**
 * A page's passkey request, as the person's own browser makes it again on
 * the page's site (apps/chrome-extension): binary fields base64url, as
 * `PublicKeyCredential.parseRequestOptionsFromJSON` and
 * `parseCreationOptionsFromJSON` take them. Only a page that is the whole of its window has one: a
 * passkey used here would not tell the site that another site framed it. And
 * only one on https: any other address names another place on this computer.
 */
export type PasskeyRequest = PasskeyCreation | PasskeySignIn;

/** The request `frame` carries, of either kind; undefined where only a phone can answer. */
export const passkeyRequestIn = ({
  creation,
  request,
}: PasskeyQrFrame): PasskeyRequest | undefined => creation ?? request;

/** A page's `navigator.credentials.get()`. None of its extensions is passed on: `prf` and `largeBlob` answer with secrets. */
export interface PasskeySignIn {
  allowCredentials?: { id: string; type: string }[];
  /** This one request's id: an answer names the request it is for. */
  ceremony: string;
  challenge: string;
  rpId?: string;
  /** How long the page gave it, ms. */
  timeout?: number;
  /** Absent from a CawCo older than {@link PasskeyCreation}. */
  type?: "get";
  userVerification?: "required" | "preferred" | "discouraged";
}

/**
 * A page's `navigator.credentials.create()`. Of its extensions, those that
 * only shape the new passkey or say how it is kept are passed on. `prf`,
 * `largeBlob` and `credBlob` are not: a {@link PasskeySignIn} carries none
 * of what they would keep for the site.
 */
export interface PasskeyCreation {
  attestation?: "none" | "indirect" | "direct" | "enterprise";
  authenticatorSelection?: {
    authenticatorAttachment?: "platform" | "cross-platform";
    residentKey?: "required" | "preferred" | "discouraged";
    userVerification?: "required" | "preferred" | "discouraged";
  };
  /** This one request's id: an answer names the request it is for. */
  ceremony: string;
  challenge: string;
  excludeCredentials?: { id: string; transports?: string[]; type: string }[];
  extensions: {
    appidExclude?: string;
    credentialProtectionPolicy?: string;
    credProps?: boolean;
    enforceCredentialProtectionPolicy?: boolean;
    minPinLength?: boolean;
  };
  pubKeyCredParams: { alg: number; type: "public-key" }[];
  rp: { id: string; name: string };
  /** How long the page gave it, ms. */
  timeout?: number;
  type: "create";
  user: { displayName: string; id: string; name: string };
}

/** What the person's own computer made of a {@link PasskeyRequest}. */
export type PasskeyAnswer =
  | PasskeyAssertion
  | PasskeyRegistration
  /** The computer has a passkey the site said it knows already, so it made none (`excludeCredentials`). */
  | { excluded: true };

/** A new passkey for a {@link PasskeyCreation}: of `PublicKeyCredential.toJSON()`, what the rest is read from. */
export interface PasskeyRegistration {
  authenticatorAttachment?: string;
  /** The `credProps` extension's answer, where the site asked for it. */
  credProps?: { rk?: boolean };
  id: string;
  response: {
    attestationObject: string;
    clientDataJSON: string;
    transports: string[];
  };
}

/** A passkey's answer to a {@link PasskeySignIn}, as `PublicKeyCredential.toJSON()` gives it, less what no request asked for. */
interface PasskeyAssertion {
  authenticatorAttachment?: string;
  id: string;
  response: {
    authenticatorData: string;
    clientDataJSON: string;
    signature: string;
    userHandle?: string;
  };
}

/** How long a passkey QR is valid, ms: the CTAP spec's 5 minutes, as the authenticator times it. */
export const PASSKEY_QR_TTL_MS = 5 * 60_000;

/** Whether `value` is a {@link BrowserKey}. */
export const isBrowserKey = (value: unknown): value is BrowserKey =>
  typeof value === "string" && BROWSER_KEY.test(value);

const BROWSER_KEY =
  /^(?:project|machine|agent|signin):[A-Za-z0-9][A-Za-z0-9_.-]*$/u;

/** A key as a name the runtime and the filesystem take: `project:abc` → `project-abc`. */
export const browserSlug = (key: BrowserKey): string => key.replace(":", "-");

/**
 * A FIDO caBLE BLE advertisement captured on a machine the hub asked to scan
 * (`passkey.scanStart`), sent hub-ward as a {@link PasskeyAdvertFrame}. The
 * hub forwards it to every machine with a live browser whose take-over is
 * active. The service data is the raw 20-byte payload from the BLE
 * advertisement under UUID 0000fff9-0000-1000-8000-00805f9b34fb,
 * base64-encoded.
 */
export interface BrowserPasskeyAdvertArgs {
  /** ms epoch when the advert was captured. */
  capturedAt: number;
  /** The RSSI of the captured advertisement (informational). */
  rssi: number;
  /** The raw 20-byte BLE service data, base64-encoded. */
  serviceData: string;
}

/**
 * Hub → daemon: inject this relayed FIDO BLE advertisement into the
 * browser of `key`, so its Chromium's caBLE discovery sees it as a local
 * BLE device. The service data and metadata are as the capture machine
 * sent them.
 */
export const BROWSER_INJECT_ADVERT = "browser.injectAdvert";
export interface BrowserInjectAdvertArgs {
  /** ms epoch when the advert was captured on the source machine. */
  capturedAt: number;
  key: BrowserKey;
  /** The RSSI of the original advertisement. */
  rssi: number;
  /** The raw 20-byte BLE service data, base64-encoded. */
  serviceData: string;
  /** The machine that captured it. */
  sourceMachineId: string;
}

/** Daemon-originated: a FIDO BLE advertisement this machine captured, for the hub to relay. */
export interface PasskeyAdvertFrame extends BrowserPasskeyAdvertArgs {
  instanceId?: undefined;
  kind: "passkey_advert";
}

/** How old a relayed advert may be before the inject end drops it. */
export const PASSKEY_ADVERT_MAX_AGE_MS = 5000;

// ---------------------------------------------------------------------------
// Passkey relay: the hub tells machines to scan for BLE passkey adverts, and
// tells dashboards how it is going.
// ---------------------------------------------------------------------------

/** Hub → daemon: start BLE scanning for the passkey advert of `key`'s take-over. */
export const PASSKEY_SCAN_START = "passkey.scanStart";

/** Hub → daemon: stop BLE scanning for `key`. */
export const PASSKEY_SCAN_STOP = "passkey.scanStop";

/** Hub → daemon: the person closed the passkey card of `key`'s take-over, so its page's request is refused. */
export const BROWSER_PASSKEY_REFUSE = "browser.passkeyRefuse";

/**
 * Hub → daemon: a passkey on the person's own computer answered request
 * `ceremony` of `key`'s take-over. Refused, in the person's words, unless
 * that request still stands and the answer is one to it.
 */
export const BROWSER_PASSKEY_ANSWER = "browser.passkeyAnswer";
/** The hub's code for an answer no request waits for, or that is none to the one that does. */
export const PASSKEY_REQUEST_OVER = "passkey-request-over";
export interface BrowserPasskeyAnswerArgs {
  answer: PasskeyAnswer;
  ceremony: string;
  key: BrowserKey;
}

export interface PasskeyScanArgs {
  key: BrowserKey;
}

/**
 * The current phase of a passkey relay attempt. The browser's machine says
 * `captured` once the QR's own phone was heard, and `ended` once its ceremony
 * is over, signed in or not: the QR is spent. A scanning machine says
 * `denied` when macOS refuses it Bluetooth.
 */
export type PasskeyRelayStatus =
  "scanning" | "captured" | "ended" | "timeout" | "no_ble" | "denied";

/** Daemon → hub → dashboards: passkey relay status update. */
export interface PasskeyStatusFrame {
  /** The browser key that needs the passkey. */
  key: BrowserKey;
  kind: "passkey_status";
  /** Which machines are scanning, or the one refused Bluetooth (machine names). */
  scanningMachines?: string[];
  /** Current state of the relay attempt. */
  status: PasskeyRelayStatus;
}
