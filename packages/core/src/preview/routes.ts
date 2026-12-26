/** How a preview origin is reached: its address, routes, cookies and the pass into it. */

import { anyonesPort, underLoad, vouchesNone } from "../page-writes";
import { onTailnet, type TailnetOrigin } from "../tailnet-https";

/** Where a page stands on the origin that serves it by id: a project's page on its project's origin, any page in the Decisions tab. */
export const projectPagePlace = (artifactId: string): string =>
  `/__cawco/page/${artifactId}/`;

/**
 * Where a session's preview is served, as the hub reports it: its own port,
 * which the hub listens on in either mode, and in host mode the whole origin
 * the fleet's pattern names it by too. Which one a client loads is its own
 * choice, by where it reached the hub ({@link previewRoute}).
 */
export interface PreviewAddress {
  /** Host mode's whole origin for the session. */
  origin?: string;
  /** The session's own preview port, listened on in either mode. */
  port: number;
  /**
   * The session's origin on the hub machine's tailnet name, while the hub
   * serves HTTPS there (core tailnet-https.ts): on the tailnet addresses the
   * port answers HTTPS alone.
   */
  tailnet?: TailnetOrigin;
}

/**
 * Where a frame loads an artifact, as the hub names it for that load:
 * `once`, the address is the load's alone (a page's, a folder
 * preview's: core page-writes.ts), so another load of it asks for another;
 * the key of a folder preview's files as it was named (`folderKey`); and,
 * for a paired browser's page, the `mark` that makes this one load the
 * person's ({@link LOAD_MARK_PARAM}), which another load asks for afresh.
 */
export interface ArtifactAddress extends PreviewAddress {
  /** A ticket into it, where the browser that asked holds no pass: taken before the frame loads ({@link readyUrl}), so its first load is its page's. */
  enter?: string;
  folderKey?: string;
  mark?: string;
  once?: true;
}

/**
 * The domain host mode's names stand under: the origin's host name less its
 * first label (`p-3459.example.com` → `example.com`); empty for a one-label
 * name. The preview pass's cookie is set on it ({@link PREVIEW_PASS_COOKIE}),
 * so every name under it carries the one pass.
 */
export const hostModeDomain = (origin: string): string => {
  const name = new URL(origin).hostname.toLowerCase();
  const dot = name.indexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1);
};

/** Whether `hostname` is `domain` or a name under it, label by label. */
const under = (hostname: string, domain: string): boolean => {
  const name = hostname.toLowerCase();
  return !!domain && (name === domain || name.endsWith(`.${domain}`));
};

/**
 * Where a client loads a session's previews from, picked by where it
 * reached the hub or dashboard (`at`). Reached under host mode's domain
 * (the dashboard behind the same DNS or proxy as the pattern's names): the
 * origin the hub named, behind the browser's pass (`byHost`). Reached over the
 * tailnet while the hub serves HTTPS on its name (a tailnet address, the
 * short name, the full one): the session's origin on that name, since the
 * port answers HTTPS alone there; a client that reached the hub's own port
 * over plain http (the app) loads it too. Reached any other way (a LAN
 * address, `.local`, localhost): that host and scheme on the session's own
 * port. Every route is behind the browser's pass, entered with a ticket.
 * Null when the hub named nothing this client can load.
 */
export const previewRoute = (
  address: { origin?: string; port?: number; tailnet?: TailnetOrigin },
  at: { hostname: string; protocol: string }
): { origin: string; byHost: boolean } | null => {
  if (address.origin && under(at.hostname, hostModeDomain(address.origin))) {
    return { origin: address.origin, byHost: true };
  }
  if (address.tailnet && onTailnet(address.tailnet, at.hostname)) {
    return { origin: address.tailnet.origin, byHost: false };
  }
  if (address.port) {
    const host =
      at.hostname.includes(":") && !at.hostname.startsWith("[")
        ? `[${at.hostname}]`
        : at.hostname;
    return { origin: `${at.protocol}//${host}:${address.port}`, byHost: false };
  }
  return null;
};

/** The one path a preview origin answers with CORS and no credentials: the dashboard's reachability probe. */
export const PREVIEW_PING_PATH = "/__cawco/ping";

/**
 * What says the person's hand is on a page: a key, a pointer press or move, a
 * wheel, a touch. The dashboard hears them on its own window (reload.svelte.ts)
 * and a previewed page's overlay on the page's (preview overlay/page.ts).
 */
export const PERSONS_INPUT = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchstart",
] as const;

/**
 * An input of {@link PERSONS_INPUT} the person made. A browser sends a move of
 * none to the element under a resting cursor when the page moves under it (a
 * streaming reply, a scroll), and that is no one's hand. Our call.
 */
export const personsInput = (event: Event): boolean =>
  event.isTrusted &&
  (event.type !== "pointermove" ||
    !("movementX" in event && "movementY" in event) ||
    event.movementX !== 0 ||
    event.movementY !== 0);

/**
 * A previewed page's overlay to its host: the person's hand is on the page.
 * Input in a frame of another origin never reaches the page around it, and a
 * preview is never the dashboard's origin, so this is how a dashboard hears it.
 */
export const PAGE_TOUCHED_MESSAGE = "cawco:touched";

/** A previewed page's overlay to its host, while the page has no focus: the person's mouse moved over it (mouse-moves.ts). */
export const PAGE_POINTED_MESSAGE = "cawco:pointed";

/** Where every previewed page loads the overlay from, on its own origin (preview proxy.ts `injectOverlay`). */
export const OVERLAY_PATH = "/__cawco/overlay.js";
/** Where a preview another page only shows loads its script from, in the overlay's place (preview overlay/framed.ts). */
export const FRAMED_PATH = "/__cawco/framed.js";
/** What {@link FRAMED_PATH}'s script loads once the page holding it asks after one of its elements (preview overlay/framed-reader.ts). */
export const FRAMED_READER_PATH = "/__cawco/framed-reader.js";

/**
 * Where a page on a preview origin sends its errors (a decision page's host,
 * dashboard lib/platform/error-report.ts): the hub's own path there, answered as
 * its `/api/dashboard-errors` is (hub dashboard-errors.ts), since every path
 * outside `/__cawco/` on a preview origin is the previewed page's.
 */
export const PREVIEW_ERRORS_PATH = "/__cawco/errors";

/**
 * The way into a preview (hub preview-access.ts). Every request to a
 * preview origin, a host-mode name or an origin's own port, needs the
 * browser's pass ({@link PREVIEW_PASS_COOKIE}, {@link PREVIEW_PORT_PASS_COOKIE}),
 * but for {@link PREVIEW_PING_PATH} and this path. A client the hub already
 * trusts (the dashboard through its relay, the app with its credential) asks
 * the hub for a ticket (`POST /api/preview-ticket`, a {@link PreviewTicket})
 * and opens `<origin>/__cawco/enter?ticket=…` ({@link previewEnterUrl}) on
 * any name the hub serves: the hub spends the ticket and sets the pass, then
 * sends the client on to `next` when it names one.
 */
export const PREVIEW_ENTER_PATH = "/__cawco/enter";

/**
 * Asked of an origin made for one load ({@link ArtifactAddress} `once`)
 * before its page is framed there, where nothing else is ({@link readyUrl}):
 * the browser lets go of all it keeps for it, as the entry's answer there
 * has it do too. What had its port before, a project's app or another program, may
 * have left a service worker, which reads the page and its ticket off the
 * answer before the browser does, or a page of its own kept for good, which
 * the browser draws in place of this one (both measured on Chromium 160,
 * core page-writes.ts).
 */
export const PREVIEW_CLEAR_PATH = "/__cawco/clear";

/**
 * The query parameter a person's entry adds to the place it sends a
 * document on to (hub preview-access.ts `enter`): a one-time mark, bound to
 * the device whose ticket was spent, that the load it names is the
 * person's own, as the tab of a link followed from any site is. The
 * preview server spends it as the document is asked for, and passes the
 * request on without it (hub preview-server/serve.ts); the overlay takes
 * it off the address before any script of the page's runs (overlay
 * boot.ts `takeLoadMark`).
 */
export const LOAD_MARK_PARAM = "__cawco_load";

/** `place`, a path on preview origin `origin`, with `mark` on it, where the hub gave one ({@link LOAD_MARK_PARAM}): on http in its path (core `underLoad`). */
export const markedPlace = (
  origin: string,
  place: string,
  mark: string | undefined
): string => {
  if (mark === undefined) {
    return place;
  }
  if (anyonesPort(origin)) {
    return underLoad(mark, place);
  }
  const at = new URL(place, "http://place.invalid");
  at.searchParams.set(LOAD_MARK_PARAM, mark);
  return `${at.pathname}${at.search}${at.hash}`;
};

/**
 * The query parameter on the address of a page another page only shows: a
 * decision page's, a reply block's or a composer question's Preview (hub
 * preview-server/serve.ts `embedsAt`, which makes each such address). The
 * preview server answers a frame's load of it with the framed preview's
 * script ({@link FRAMED_PATH}) in place of the overlay, passing the request
 * on without it; the script takes it off the address before any script of
 * the page's runs (preview overlay/boot.ts `takeOwnAddress`). A page its own
 * app moves on from there is a page like any other on its origin, and gets
 * the overlay.
 */
export const FRAMED_PARAM = "__cawco_framed";

/**
 * Where an origin serves a file that never changes to a page on another,
 * which keeps it between loads: `/__cawco/kept/<key>/<file>`. A page that
 * runs code that isn't CawCo's stands on a new origin each load, where the
 * browser has kept nothing, so it loads such files from an origin that stays
 * (hub preview-server/serve.ts `keptAt`). They are asked for with no cookie:
 * an answer to a cookie must name the origin that asked, and is no use to the
 * next one. `key` stands for the pass instead (hub preview-access.ts
 * `keptKeyFor`), in the path, so what a file imports beside it is asked for
 * with it too.
 */
export const KEPT_PATH = "/__cawco/kept/";

/**
 * The dashboard's path of artifact `id`'s own tab, the preview pane alone
 * (dashboard routes/preview/[id]): where every link to an artifact leads.
 */
export const artifactTabPath = (id: string): string =>
  `/preview/${encodeURIComponent(id)}`;

/** What a preview origin answers without a pass: the page says so to its parent as this, so the frame's host enters again. */
export const PREVIEW_LOCKED_MESSAGE = "cawco:locked";

/**
 * Host mode's pass: one cookie per browser, set on the domain the names
 * stand under ({@link hostModeDomain}), so every preview, embed and asset
 * there carries it. `__Secure-`, never `__Host-`: a cookie with a `Domain`
 * can't carry `__Host-` (RFC 6265bis §5.7 step 21).
 */
const PREVIEW_PASS_COOKIE = "__Secure-cawco-pass";

/**
 * The same pass on a preview origin's own port reached over plain http (a
 * LAN address, localhost), where no browser keeps a `Secure` cookie: set on
 * that host alone, which every port of it carries (RFC 6265 §8.5), so one
 * entry opens every preview port the host serves. Over https a port takes
 * {@link PREVIEW_PASS_COOKIE}, on its host alone.
 */
const PREVIEW_PORT_PASS_COOKIE = "cawco-preview-pass";

/**
 * The person's pass cookie as hub `hubId` sets it, `Secure`
 * ({@link PREVIEW_PASS_COOKIE}) or over plain http
 * ({@link PREVIEW_PORT_PASS_COOKIE}): named for its hub, as the owner cookie
 * is (core hub-auth.ts), so two hubs on one host never take each other's
 * place.
 */
export const personPassCookie = (hubId: string, secure: boolean): string =>
  `${secure ? PREVIEW_PASS_COOKIE : PREVIEW_PORT_PASS_COOKIE}-${hubId}`;

const PERSON_PASS = /^(?:__Secure-cawco-pass|cawco-preview-pass)(?:-.+)?$/u;
/** Whether `name` is a person's pass cookie, any hub's, or one from before each hub named its own (up to 0.1.17). Its token says whose it is. */
export const isPersonPass = (name: string): boolean => PERSON_PASS.test(name);

/** A ticket into the previews for the device or browser that asked: single-use, and spent by `expiresAt` (ms epoch). */
export interface PreviewTicket {
  expiresAt: number;
  ticket: string;
}

/**
 * Where a client spends `ticket` on a preview `origin`: sent on to
 * `place` (a path there) when it names one, else answered with the pass
 * alone.
 */
export const previewEnterUrl = (
  origin: string,
  ticket: string,
  place?: string
): string =>
  `${origin}${PREVIEW_ENTER_PATH}?ticket=${encodeURIComponent(ticket)}${place === undefined ? "" : `&next=${encodeURIComponent(place)}`}`;

/**
 * `place` (a path on a preview origin, with its query and hash) at a state's
 * own `link`, `artifact_read`'s `state` for a preview or a page: the link's
 * query merged into the place's, each key it names set, and its hash in the
 * place's stead. A state-machine preview's link is `?__state=<value>` or
 * `?__state=<group>:<value>,…` (its state-switcher.js writes it this way).
 */
export const placeAtLink = (place: string, link: string): string => {
  const base = "http://place.invalid";
  const at = new URL(place, base);
  const asked = new URL(link, at);
  for (const [key, value] of asked.searchParams) {
    at.searchParams.set(key, value);
  }
  if (asked.hash) {
    at.hash = asked.hash;
  }
  return `${at.pathname}${at.search}${at.hash}`;
};

/**
 * The dashboard's own cookies, by name: every one it sets is `cawco-…`,
 * `__Host-`- or `__Secure-`-prefixed where the scheme allows. A preview
 * listener shares the dashboard's host in port mode, and cookies are not
 * isolated by port (RFC 6265 §8.5), so it strips these from what the
 * previewed app is sent and drops any the app tries to set; the preview
 * passes ({@link PREVIEW_PASS_COOKIE}, {@link PREVIEW_PORT_PASS_COOKIE}) are
 * among them.
 */
export const DASHBOARD_COOKIE = /^(?:__Host-|__Secure-)?cawco-/u;

/**
 * How previews are reached, fleet-wide (Settings › Previews, Caw's
 * `admin_previews_write`): `port`, one port per session from the hub's range,
 * which needs no setup; or `host`, an origin per session from `pattern`
 * (`https://`, then a host name whose first label holds `{session}`, standing
 * for the session's id, or `{port}`, for the preview port it keeps, so one
 * name per port of the range serves every session), for a fleet behind DNS
 * or a proxy that routes them to the hub's first preview port. `passDomain`:
 * the domain the names stand under, which the browser's pass is set on
 * ({@link PREVIEW_PASS_COOKIE}).
 */
export type PreviewSettings =
  | { mode: "port"; ports: string }
  | { mode: "host"; pattern: string; passDomain: string; ports: string };

/**
 * What a frame's browser asks of `address`, reached at `origin`, before the
 * frame loads there, in one request: the entry, where it holds no pass, or
 * an origin of one load's let go of ({@link PREVIEW_CLEAR_PATH}). Null where
 * neither is due: on plain http, whose pages a browser gives no service
 * worker and lets go of nothing for, a load's own path is what keeps a page
 * from what was left there (core page-writes.ts `underLoad`).
 */
export const readyUrl = (
  address: ArtifactAddress,
  origin: string
): string | null => {
  if (address.enter !== undefined) {
    return previewEnterUrl(origin, address.enter);
  }
  return address.once && !vouchesNone(origin)
    ? `${origin}${PREVIEW_CLEAR_PATH}`
    : null;
};
