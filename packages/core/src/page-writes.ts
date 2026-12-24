/**
 * How what the person did on a page stays their own (the owner, 2026-12-08:
 * "Only my presses"): no script on the page writes a pick, an answer, a
 * note, a Send, or a comment, its thread, its resolve or its deletion,
 * whatever it patches or opens.
 *
 * The person writes their comments in the dashboard, its panel or the
 * artifact's own tab, which writes them on its own link (dashboard artifact-doc.ts):
 * the page only says where one stands. Everything else is the page's to
 * write, by its key.
 *
 * The hub keeps a page's `state` and the person's words on its pins only
 * from a doc socket, and takes a Send only from a request, that carries the
 * page's write key: an HMAC of the
 * artifact's id under a key derived from the hub's secret (hub
 * artifacts/write-key.ts). The key is never on the page's document, where a
 * script of its origin could read it. The overlay runs first of all
 * (preview proxy.ts `overlayAt`): its witness takes the browser's own
 * functions, stands a setter ({@link WRITE_KEY_GLOBAL}) no script can
 * replace, and starts the doc's worker, a realm the page cannot script,
 * which opens the socket and posts the Send itself (preview overlay
 * witness.ts, doc-worker.ts). The key comes after it, in a script of its
 * own ({@link WRITE_KEY_SCRIPT_PATH}) whose text no script can read: served
 * once per load the browser navigated to, against a one-time ticket in its
 * address, and only as a script, it hands the key to that setter.
 *
 * A load is given a ticket only where no other script of the page's origin
 * can reach its window before the overlay runs: a page that runs code that
 * isn't CawCo's (an HTML page, a decision page that shows a design graph)
 * stands on an origin of its own (hub artifact-pages.ts `runsCode`); a load the page's
 * own origin started (a frame of itself, a popup, its own reload) gets none,
 * nor a top-level load but the person's own or a dashboard's; a ticketed
 * document may be framed by the dashboards alone; and a page's document,
 * like the dashboard's, is no window of an opener of another origin
 * (preview-server/serve.ts `ticketedLoad`, `framedBy`). In a panel such a
 * page's and a folder preview's address is one load's: its key is handed out
 * there once, whichever way the page comes back to it (preview-server/
 * keyed-loads.ts), and each load the dashboard makes of it stands at a new
 * one, so a window the page opened holds no page that has a key. A tab whose page
 * loaded itself again (a page the previewed one opened itself, away from
 * the artifact's own address, which goes to the artifact's own tab) is sent round by
 * another origin, which leaves every window that held it behind, and is
 * ticketed as it comes back (serve.ts `sentRound`). A machine's app keeps
 * one origin for its every frame, so it is ticketed in a tab of its own
 * alone, and never where its origin ever registered a service worker, which
 * could read the ticket off the document (preview-server/workers.ts).
 *
 * The worker keeps a page's write to `state` only when the overlay's
 * witness saw the person press that control just now: a trusted event
 * inside the element that names the key, an option it presses bound to that
 * option; on a decision page, whose cards the house draws, one press on an
 * option lets that one pick through and a note is the text typed into the
 * card's own field, and nothing else of the page writes either (preview
 * overlay credit.ts); and of a comment only its deletion with the ink it stood on, as
 * the person rubbed that ink out (preview overlay credit.ts `unsaid`). What names the keys a press writes: a choice's
 * `data-cawco-choice`, a named field's own `name` or `id`,
 * {@link KEEPS_ATTRIBUTE} for a value a control keeps with `cawco.set`, and
 * {@link SEND_ATTRIBUTE} on a Send.
 *
 * All of that keeps a page's scripts out. A paired browser's preview pass,
 * which its host's every port is sent, is kept out by the load's mark: the
 * browser's word on a load is any program's to write, so such a load is
 * ticketed only where the hub minted a mark for it, for a request that showed
 * the dashboard's own page key (page-key.ts, hub preview-access.ts
 * `mintLoadMark`), and its write key stands on that page key.
 *
 * On a plain http address ({@link vouchesNone}) a browser sends no Fetch
 * Metadata and keeps no opener policy, so the dashboard keeps the page's
 * window itself, and says so. Every frame it loads a page that takes answers
 * in stands alone (dashboard lone-frame.svelte.ts, held to it by the lint rule
 * house/lone-frame), as it does on every address: in a closed shadow root, so no window lists it, under a name no
 * other can guess, a new element for each load, so what an earlier page of
 * it opened holds a dead window. The mark it asks the hub for says the load
 * stands so (`alone`), and on plain http a load is ticketed by such a mark
 * alone, for the one origin it was minted for: no tab's, none unmarked. The
 * Apple app's web view opens no window that could hold its page, so its
 * entry's mark says so too. Nothing
 * that opened the dashboard, no window left over on that port, and no other
 * program's page there reaches the page before its overlay.
 *
 * A page the dashboard frames stands on an origin of that load's own on every
 * address, and the browser lets go of what it kept for it before it loads
 * (core preview/routes.ts `PREVIEW_CLEAR_PATH`): a service worker left there
 * by what had its port before would read the page off the answer.
 *
 * Wherever no certificate says whose a port is, this machine's own addresses
 * among them ({@link anyonesPort}), the secrets of a load stand in the path
 * ({@link LOAD_PATH}): a program that held the port before may have left its
 * own answers in the browser's cache there, for good, and one kept with
 * `No-Vary-Search: params` answers any query of its path (measured on
 * Chromium 160). A path no one has seen is asked of this server. A page
 * artifact's overlay, the same for every load, is kept by the browser at an
 * origin that stays, and runs only where it is the one the page's tag names by
 * its hash; any other is passed over for the one at the load's own path
 * (preview proxy.ts `keptOverlay`).
 *
 * A tab of its own is sent on to the artifact's tab on the dashboard
 * (serve.ts `toFramedTab`).
 *
 * The Apple app's page is its own host, in the page's own realm
 * (PreviewController.swift `host`), so what it says there is believed.
 */

const LOOPBACK = /^(?:localhost|.+\.localhost|127(?:\.\d+){3}|\[::1\])$/u;

/**
 * Whether a browser vouches for no load of `origin`: a plain http address
 * off this machine, which is no secure context (w3c secure-contexts,
 * "potentially trustworthy origin"). None said is a client that is no
 * browser's page: vouched for by nothing, and trusted no more for it.
 */
export const vouchesNone = (origin: string | undefined): boolean => {
  const url = origin ? URL.parse(origin) : null;
  return url?.protocol === "http:" && !LOOPBACK.test(url.hostname);
};

/** Where a load's write key is served, as a script, against its ticket ({@link WRITE_TICKET_PARAM}). */
export const WRITE_KEY_SCRIPT_PATH = "/__cawco/write-key.js";
/** Whether a port of `origin`'s may have been any program's before it was CawCo's: http, where no certificate says whose it is. */
export const anyonesPort = (origin: string): boolean =>
  URL.parse(origin)?.protocol === "http:";
/**
 * On http ({@link anyonesPort}), what a load's one-time secret, its
 * mark or its ticket, is put before ({@link underLoad}): the page, its key
 * script and the overlay it falls back on each at a path no cache holds. The preview
 * server takes it off as it reads a request, and the overlay takes it off
 * the page's address before any script of the page's runs.
 */
const LOAD_PATH = "/__cawco/load/";
/** `place` (a path on a preview origin) at load `secret`'s own path. */
export const underLoad = (secret: string, place: string): string =>
  `${LOAD_PATH}${secret}${place}`;
/** What {@link underLoad} made `pathname` of; null for any other path. */
export const loadOf = (
  pathname: string
): { place: string; secret: string } | null => {
  if (!pathname.startsWith(LOAD_PATH)) {
    return null;
  }
  const rest = pathname.slice(LOAD_PATH.length);
  const cut = rest.indexOf("/");
  return cut < 1
    ? null
    : { place: rest.slice(cut), secret: rest.slice(0, cut) };
};
/** The key script's query parameter that carries the load's one-time ticket, on every other address. */
export const WRITE_TICKET_PARAM = "t";
/**
 * Where a tab whose page loaded itself again is sent on its way back to the
 * page, on another origin of the preview server's, whose opener policy
 * leaves behind every window that held the tab (hub preview-server/serve.ts
 * `sentRound`); {@link ROUND_PARAM} carries the address, signed.
 */
export const ROUND_PATH = "/__cawco/round";
export const ROUND_PARAM = "to";
/**
 * On the address of a page a window of the same app opened and still holds
 * (`window.opener`): served as it is, with no key, for going round would
 * part the two. Taken off before the page reads its address, as core
 * `LOAD_MARK_PARAM` is.
 */
export const OPENED_PARAM = "__cawco_opened";
/** The window's setter the overlay's witness stands, which the key script hands the key to. */
export const WRITE_KEY_GLOBAL = "__cawcoWriteKey";
/** The overlay tag's data (`data-keyed`) that says its key script follows it, as core `injectOverlay` names its data. */
export const KEYED_DATA = "keyed";
/** The overlay tag's data (`data-cards`) that says the house draws the page's controls itself: a decision page, its cards in their own root (core house-root.ts `CARDS_HOST`). */
export const CARDS_DATA = "cards";
/** The doc socket's query parameter that carries the write key. */
export const WRITE_KEY_PARAM = "key";
/** The Send's header that carries the write key. */
export const WRITE_KEY_HEADER = "x-cawco-write-key";
/**
 * The state keys a press inside an element writes beside its choice's:
 * space-separated, for a control that keeps a value with `cawco.set` (a
 * setup's `aim`, a page's dials).
 */
export const KEEPS_ATTRIBUTE = "data-cawco-keeps";
/** A Send control: a press on it sends (`cawco.send`). ⌘/Ctrl+Enter sends from anywhere on the page. */
export const SEND_ATTRIBUTE = "data-cawco-send";

/**
 * One page's writes as a Send carries them, sealed by the worker that holds
 * the page's write key: the Yjs update in base64, `.`, and its HMAC-SHA256
 * under the key in base64url. The hub keeps a pick they carry only when the
 * seal is the key's; a page's script, which never holds the key, seals none.
 */
export const sealedWrites = (update: string, seal: string): string =>
  `${update}.${seal}`;

/**
 * A Send's writes (core `SendBody.writes`): each open page's, sealed apart,
 * one after another with a space between (no base64 holds one), as the
 * dashboard hands on what each frame holding the page gave it.
 */
export const joinedWrites = (each: readonly string[]): string => each.join(" ");

/** A Send's writes read: each page's update and its seal, null where it carries none. */
export const writesOf = (
  writes: string
): { seal: string | null; update: string }[] =>
  writes
    .split(" ")
    .filter((one) => one !== "")
    .map((one) => {
      const at = one.lastIndexOf(".");
      return at === -1
        ? { update: one, seal: null }
        : { update: one.slice(0, at), seal: one.slice(at + 1) };
    });
