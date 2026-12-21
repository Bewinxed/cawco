/**
 * A page that is leaving starts no read and hears no read's end.
 *
 * From the moment a navigation away begins the browser tears the document's
 * loads down. WebKit then refuses every fetch the page starts, each with its
 * own console line ("… due to access control checks."), and fails every
 * fetch still in flight with "Load failed", which the page's readers would
 * report as their own error. Neither is a failure: nobody is left to read the
 * answer. So once the page is leaving, a read made through
 * {@link heldWhileLeaving} (the hub's client, hub.ts, and the page's own
 * reads through {@link heldFetch}) does not start, and an in-flight one that
 * fails is not told: each is held until the page comes back, and settles
 * then. The page's `fetch` itself stays the browser's: a SvelteKit read the
 * teardown cuts reaches the client's `handleError`, which says nothing of it
 * while the page is leaving (hooks.client.ts).
 *
 * What closes the gate, each the first word a browser gives that the page is
 * going:
 *
 *  - the page's own navigations away, through {@link leaveThePage};
 *  - `beforeunload`, for every navigation away, the person's reload and
 *    address bar included, wherever it fires; Safari on iOS never fires it
 *    (MDN, Window: beforeunload event, "Safari on iOS – No support");
 *  - the Navigation API's cross-document `navigate`, which Safari on iOS
 *    fires from 26.2 (MDN, Navigation: navigate event) for back and forward,
 *    links, forms and `location`, but, by design, not for the reload button,
 *    the address bar or a bookmark (the API's explainer, "Appendix: types of
 *    navigations": "Browser UI (non-back/forward other) | Cross | No");
 *  - a read that fails while none of these has come yet: before it is told,
 *    the browser is asked ({@link loadsRefused}) whether loads are refused,
 *    which they are once a navigation away is pending. That covers what
 *    gives no word in time: Safari's own reload, address bar and bookmarks
 *    on iOS, and back and forward, where WebKit fails the reads in flight a
 *    task before it fires `beforeunload` or `navigate` (measured), which by
 *    the time the ask is answered has come;
 *  - `pagehide`, which every browser fires, last;
 *  - either of those two heard before the gate was installed, which
 *    app.html keeps for it (`window.goingBeforeStart`).
 *
 * A page brought back from the back/forward cache (`pageshow` with
 * `persisted`) opens it again, and every read held meanwhile settles.
 * Nothing in the app cancels a leave (no `beforeNavigate` cancels, no other
 * `navigate` listener) and no same-window navigation ends in a download (the
 * app's downloads are `<a download>`), so a closed gate means the document
 * is going. A `keepalive` send is made to outlive the page (the error
 * reporter's, error-report.ts) and always goes.
 *
 * SvelteKit's router listens for `beforeunload` already, so this listener
 * costs no back/forward cache entry in Firefox.
 *
 * A module the page imports is torn down the same way, and WebKit alone
 * rejects each `import()` still in flight, "Importing a module script
 * failed.", as an unhandled rejection: SvelteKit's start imports the root
 * layout's and error page's nodes (`Promise.all([nodes[0](), nodes[1]()])`,
 * kit client.js `_start`), so a page left in its first second rejected
 * there, and the hub's error log took it as the dashboard's (Playwright
 * WebKit, 6 navigations away of 6; Chromium and Firefox drop the import
 * with no error). What the page would tell about itself goes through
 * {@link toldWhileHere}, and {@link isLeaving} answers a listener that
 * must decide at once.
 */

declare global {
  interface Window {
    /** Whether the page heard it is going before this module started (app.html); undefined where nothing said so. */
    goingBeforeStart?: boolean;
  }
}

let leaving = false;

/**
 * What each held read does if the page comes back: a failure held while
 * leaving is told then, and a read held before it started starts then.
 * WebKit restores a page from the back/forward cache at the point its reads
 * failed (WebKit bug 282506), so a held read is deferred, never dropped: the
 * readers that mark a read as made and unmark it only on failure read again.
 */
const onReturn: (() => void)[] = [];

/** Defers `settle` until the page comes back; the returned read settles as it does. */
function heldUntilBack<T>(settle: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    onReturn.push(() => {
      settle().then(resolve, reject);
    });
  });
}

/** One transparent pixel as a data URL: loading it touches no network. */
const PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

let asked = 0;

/**
 * Asks the browser whether this document is being torn down. WebKit refuses
 * every load once a navigation away is pending; an image's refusal is an
 * `error` event and writes no console line, where a fetch's writes one
 * (measured). The fragment makes each ask a load of its own rather than a
 * cache hit. The dashboard's policy allows data images (hooks.server.ts sets
 * only `frame-ancestors`); one that forbade them would refuse every ask.
 */
function loadsRefused(): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = new Image();
    probe.onload = () => resolve(false);
    probe.onerror = () => resolve(true);
    asked += 1;
    probe.src = `${PIXEL}#${asked}`;
  });
}

/**
 * Whether the page has had word that it is going (`beforeunload`, a
 * cross-document `navigate`, `pagehide`, its own {@link leaveThePage}), for
 * a listener that must answer in the event's own task. WebKit fires
 * `beforeunload` before it fails the imports in flight, for a navigation
 * by script, a link, a reload or the address bar (Playwright WebKit,
 * measured); Safari on iOS fires none for its own reload button, which
 * {@link toldWhileHere} covers by asking.
 */
export const isLeaving = (): boolean => leaving;

/**
 * Runs `tell` once the page is known to stay: at once when it is here,
 * and when it is going, on its return from the back/forward cache, which
 * a page that goes never makes. A failure that comes with no word yet asks
 * the browser ({@link loadsRefused}), as a failed read does.
 */
export async function toldWhileHere(tell: () => void): Promise<void> {
  if (!leaving && (await loadsRefused())) {
    leaving = true;
  }
  if (leaving) {
    onReturn.push(tell);
    return;
  }
  tell();
}

/**
 * `read` (a fetch and what reads its answer), held while the page is
 * leaving: started at once while it is here, else when it comes back; a
 * failure while it is going is told when it comes back. On the server, and
 * in a document that never listened ({@link listenForLeaving}), it is
 * `read` as it is.
 */
export function heldWhileLeaving<T>(read: () => Promise<T>): Promise<T> {
  if (!listening) {
    return read();
  }
  if (leaving) {
    return heldUntilBack(() => heldWhileLeaving(read));
  }
  return read().catch(async (error: unknown) => {
    if (!leaving && (await loadsRefused())) {
      leaving = true;
    }
    return leaving
      ? heldUntilBack<T>(() => Promise.reject(error))
      : Promise.reject(error);
  });
}

/** The page's own `fetch` of `input`, held while the page is leaving ({@link heldWhileLeaving}). */
export const heldFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1]
): Promise<Response> => heldWhileLeaving(() => fetch(input, init));

let listening = false;

/** Listens for the page's word that it is going; the client's init hook calls it once. */
export function listenForLeaving(): void {
  listening = true;
  // What app.html heard before this ran: a page left in its first second.
  leaving ||= window.goingBeforeStart === true;
  const leave = () => {
    leaving = true;
  };
  window.addEventListener("beforeunload", leave);
  window.addEventListener("pagehide", leave);
  // A browser without the Navigation API has no `navigation`; there this
  // signal does not start.
  globalThis.navigation?.addEventListener("navigate", (event) => {
    if (!event.destination.sameDocument && event.downloadRequest === null) {
      leave();
    }
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      leaving = false;
      for (const told of onReturn.splice(0)) {
        told();
      }
    }
  });
}

/**
 * The page's own navigation away (a reload, a sign-in redirect): the gate
 * closes first, so the reads its teardown cuts are never heard, even where
 * the browser fires no `beforeunload`.
 */
export function leaveThePage(go: () => void): void {
  leaving = true;
  go();
}
