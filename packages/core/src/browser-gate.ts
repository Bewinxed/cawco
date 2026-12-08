/**
 * The gate every API and socket request to the hub and the dashboard passes
 * (fetch metadata, https://w3c.github.io/webappsec-fetch-metadata/): a page
 * on any other origin, a previewed app on its own port of the same host
 * above all (`same-site`), may not call them with the browser's cookies.
 *
 * - `Sec-Fetch-Site` same-origin or none passes; same-site and cross-site
 *   are refused. A client that is no browser (the Apple app's URLSession,
 *   the CLI, a machine's agent) sends none and passes.
 * - An `Origin`, when present, must be the server's own, port included.
 * - A navigation (`navigate`, GET or HEAD, never into an object or embed)
 *   passes from anywhere: a link from elsewhere, a sign-in coming back, a
 *   previewed copy of the dashboard loading in a pane. It cannot read what
 *   it gets, and where the dashboard may be framed is its own
 *   `frame-ancestors 'self'` to say.
 *
 * Answers why a request is refused, or null.
 */
export function crossSiteRefusal(
  method: string,
  header: (name: string) => string | null | undefined,
  ownOrigin: string
): string | null {
  // The Chrome extension is a trusted local client (it holds the owner's
  // token); its requests carry its own origin and a cross-site fetch mode.
  if (header("origin")?.startsWith("chrome-extension://")) {
    return null;
  }
  const site = header("sec-fetch-site");
  const dest = header("sec-fetch-dest");
  const navigation =
    header("sec-fetch-mode") === "navigate" &&
    (method === "GET" || method === "HEAD") &&
    !(dest && FRAMED.has(dest));
  if (navigation) {
    return null;
  }
  if (site && site !== "same-origin" && site !== "none") {
    return `a ${site} request`;
  }
  const origin = header("origin");
  if (origin && origin !== ownOrigin) {
    return `a request from ${origin}`;
  }
  return null;
}

/** Where a navigation's document may run a plugin's: never let through. */
const FRAMED = new Set(["object", "embed"]);

/**
 * What a relay that passed the gate tells the hub instead of `Origin`: the
 * page's origin, which it read and found its own. The hub learns from it
 * where its dashboard is reached (the origins that may frame a preview, the
 * dashboard address a sign-in comes back to). A page can't set it: a
 * browser puts no header of a page's on a WebSocket, and a fetch carrying
 * one from another origin is preflighted, which nothing here answers.
 */
export const PAGE_ORIGIN_HEADER = "x-cawco-page-origin";

/**
 * The presence id of the tab a request came from (dashboard presence.ts
 * `presenceClientId`), which its relay passes on: the hub's journal names
 * who asked by it, as a send's line names its presence.
 */
export const PRESENCE_HEADER = "x-cawco-presence";
/** What a presence id is (a uuid, or the id an older tab minted): anything else is not written into a journal line. */
export const PRESENCE_ID = /^[A-Za-z0-9_-]{1,64}$/u;

/** The origin of the page behind a request: its relay's word, else the browser's own `Origin` when it reached the hub directly. */
export const pageOrigin = (
  headers: Record<string, string | undefined>
): string | undefined => headers[PAGE_ORIGIN_HEADER] ?? headers.origin;

/**
 * What the agent's preview listener sets on every request it relays to a
 * previewed app (agent preview.ts), so a hub the app passes it on to knows
 * the page behind it was served as a preview. Such a page's origin, as the
 * app's relay reads it, is the address the listener gave the app
 * (`localhost:<port>`), never one the hub's dashboard is reached at. A
 * header anyone may set: it only keeps a socket's origin out of the hub's
 * record ({@link dashboardOriginOf}), and grants nothing.
 */
export const PREVIEW_RELAYED_HEADER = "x-cawco-preview-relayed";

/**
 * Where a page's socket says the hub's dashboard is reached, for the hub's
 * record of it (the origins that may frame a preview, the dashboard address
 * a sign-in comes back to): its {@link pageOrigin}, and none for a page the
 * preview listener relayed ({@link PREVIEW_RELAYED_HEADER}).
 */
export const dashboardOriginOf = (
  headers: Record<string, string | undefined>
): string | undefined =>
  headers[PREVIEW_RELAYED_HEADER] ? undefined : pageOrigin(headers);

/**
 * Where a page an agent opened in its project's browser holds the gate id
 * that owns it, a workspace's or a session's own: a global the agent's
 * DevTools gate defines in every document of the page as the page becomes
 * the agent's ({@link gatedPageScript}). A page the hub serves reads it to
 * say a line to the agent in place of the person's ({@link gatedLineScript}).
 *
 * Never a request header: a header the page did not set turns every
 * cross-origin fetch it makes into a preflighted one, which a server that
 * allows no such header refuses, so a gated page's requests would no longer
 * do what the page asked.
 */
const GATED_PAGE_MARK = "__cawcoGatedBy";

/** Whether this document is a page an agent opened in its project's browser ({@link GATED_PAGE_MARK}): the person's own tools stand in none. */
export const agentsPage = (): boolean => GATED_PAGE_MARK in globalThis;

/**
 * A page's script that, in a document an agent's gate marked
 * ({@link GATED_PAGE_MARK}), puts `words` in place of the text of the
 * element `selector` finds: a line written for the person, said to the
 * agent as the call that works for it. The person's browser keeps the line.
 */
export const gatedLineScript = (selector: string, words: string): string => {
  // `<` as its escape, so nothing in the words can close the script.
  const body =
    `if(${JSON.stringify(GATED_PAGE_MARK)} in globalThis){const l=document.querySelector(${JSON.stringify(selector)});if(l)l.textContent=${JSON.stringify(words)}}`.replaceAll(
      "<",
      "\\u003c"
    );
  return `<script>${body}</script>`;
};

/** The script that marks every document of a page as `owner`'s: {@link GATED_PAGE_MARK}, read-only, replaced by a later owner's. */
export const gatedPageScript = (owner: string): string =>
  `Object.defineProperty(globalThis, ${JSON.stringify(GATED_PAGE_MARK)}, { value: ${JSON.stringify(owner)}, configurable: true, enumerable: false, writable: false });`;

/** The headers a relay that passed the gate removes before it goes on: the hop behind it is not the page's origin. */
export const BROWSER_HEADERS = [
  "origin",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
  "sec-fetch-user",
] as const;
