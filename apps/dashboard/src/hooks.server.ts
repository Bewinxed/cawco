import { crossSiteRefusal } from "@cawco/core/browser-gate";
import { compressAnswer } from "@cawco/core/compress-answer";
import { HOUSE_SET, isFontSet } from "@cawco/core/font-sets";
import { gateWords } from "@cawco/core/words/gate";
import type { Handle } from "@sveltejs/kit/hooks";
import { ownOrigin } from "#lib/cawco/own-origin.js";
import { RESTING_TAB_ICON } from "#lib/cawco/tab-icon/tab-icon.svelte.js";
import { FACE_SHEETS, FIRST_FACES } from "#lib/platform/face-sheets.js";
import {
  FONT_SET_PREF,
  PREF_MAX_AGE,
  PREFS,
  prefCookie,
  RETIRED_PREFS,
  secureScheme,
} from "#lib/platform/prefs.js";
import { FIRST_GROUND } from "#lib/tokens/first-ground.js";

/**
 * Every request the dashboard's server answers:
 *
 * - **The gate** (core `browser-gate.ts`): a page of another origin, a
 *   previewed app on its own port of this host above all, never reaches
 *   `/api` (and through it the hub) or any other route with the browser's
 *   cookies; a top-level navigation from elsewhere still opens a page. The
 *   dashboard's own origin is `ownOrigin` (lib/cawco/own-origin.ts): a
 *   browser's request's `publicOrigin` (public-origin.ts), the one
 *   derivation serve.ts and the vite servers' `/ws` relays read, under
 *   `vite dev` and `vite preview` too, where `event.url` knows the Host
 *   alone; a server load's own `fetch` (a subrequest, which carries none of
 *   the browser's headers), its URL's.
 * - **Isolation**: `Origin-Agent-Cluster` keeps this origin in its own agent
 *   cluster, apart from a preview on the same site; `frame-ancestors 'self'`
 *   lets no other origin frame the dashboard; and opened by a page of
 *   another origin it is no window of that page's
 *   (`Cross-Origin-Opener-Policy: same-origin-allow-popups`, its own popups,
 *   a sign-in's, kept), so a page never reaches the frames it shows of
 *   another page of its own origin (core page-writes.ts). A navigation no
 *   page started goes without it (`openerPolicyFor`).
 * - app.html's icon link gets the resting tab icon's hashed URL, on every page
 *   the server sends: one rendered here and the shell of a route with SSR off
 *   alike.
 * - Scripts and styles are preloaded, as by default, the scripts at low
 *   priority (`fetchpriority="low"`, "allows the browser to increase or
 *   decrease the priority, and potentially load the image earlier or later
 *   than it would otherwise", MDN): over HTTP/2 every preload streams at once
 *   and shares a slow link with the stylesheets the first paint waits on,
 *   and the hub's relay (Bun) sends whatever is asked as it comes. At low
 *   priority Chromium holds the scripts' requests until the head's
 *   stylesheets are in: on a 10 Mbit link its first paint came 1008 → 532 ms,
 *   the page usable 2.76 → 3.19 s; WebKit's stood as they were. Moving the
 *   stylesheets ahead of the preloads in the head changed nothing measurable.
 *   No font is preloaded: the faces
 *   the first paint sets its text in, Nunito's among them, are inlined in the
 *   stylesheet (vite.config.ts `houseFaces`), so it is laid out in them and
 *   not in a fallback; laid out in Nunito's fallback, every tab stood at
 *   another width than the one the page lays it out at.
 * - **Retired prefs** (prefs.ts `RETIRED_PREFS`): a request still carrying
 *   one is answered with its deletion, under either name it was set by
 *   (`__Host-` and Secure where the scheme allowed it), so a browser sheds
 *   them on its next request. One whose headers already pass the server's
 *   limit is refused before this runs (431), and sheds them only once its
 *   person clears this site's cookies.
 * - **Prefs over plain http** (prefs.ts `prefCookie`): up to 0.1.23 those of
 *   a page at `http://localhost` were `__Host-` cookies too, which every
 *   browser but Safari kept. A request carrying one has it kept under its
 *   plain name.
 * - **Compression** (core compress-answer.ts): every answer this server
 *   renders or relays (pages, their data, remote functions, `/api`) goes
 *   compressed to a browser that accepts it, once, here; the client's built
 *   files are already, as adapter-node precompresses them. A server load's
 *   own `fetch` reads its answer as it is.
 */
/** Kit's modulepreload tag in the head (kit render.js `add_link_tag`), and the same at low priority. */
const MODULE_PRELOAD = '" rel="modulepreload">';
const LOW_PRELOAD = '" rel="modulepreload" fetchpriority="low">';

/**
 * The opener policy a dashboard answer carries, by who started the
 * navigation (`Sec-Fetch-Site`): a page's navigation, or a request no
 * browser marks, is severed from a page of another origin that opened it
 * (`same-origin-allow-popups`); one no page started (`none`: the Home Screen
 * app's launch, an address typed or a bookmark) has no opener to sever, and
 * goes without.
 *
 * On iOS a policy on the launch's answer moved the page into a new web
 * process (WebKit's swap for a new browsing context group), and iOS took the
 * Home Screen app's launch screen down at that move, so the web view's own
 * light ground stood until CawCo's first paint. Cold dark launches on the
 * iOS 27.2 Simulator: with the policy, 9 to 30 light frames each, up to 18 of
 * them white; without it, the launch screen stood until the first paint in
 * 14 of 15, a 2 MB board's and a 650 KB one's alike, and the page came about
 * 1.5 s sooner (work item 1cccefe4).
 */
const openerPolicyFor = (
  fetchSite: string | null
): "same-origin-allow-popups" | null =>
  fetchSite === "none" ? null : "same-origin-allow-popups";

export const handle: Handle = async ({ event, resolve }) => {
  const refused = crossSiteRefusal(
    event.request.method,
    (name) => event.request.headers.get(name),
    ownOrigin(event)
  );
  if (refused) {
    console.warn(
      gateWords.refused(refused, event.request.method, event.url.pathname)
    );
    return new Response(gateWords.answer, { status: 403 });
  }
  for (const pref of RETIRED_PREFS) {
    for (const name of [`__Host-${pref}`, pref]) {
      if (event.cookies.get(name) !== undefined) {
        event.cookies.delete(name, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: name !== pref,
        });
      }
    }
  }
  if (!secureScheme(event.url)) {
    for (const pref of PREFS) {
      const value = event.cookies.get(`__Host-${pref}`);
      if (value !== undefined) {
        const options = { path: "/", httpOnly: true, sameSite: "lax" } as const;
        event.cookies.set(prefCookie(pref, event.url), value, {
          ...options,
          secure: false,
          maxAge: PREF_MAX_AGE,
        });
        event.cookies.delete(`__Host-${pref}`, { ...options, secure: true });
      }
    }
  }
  // The font set the person picked, drawn from the first paint: its sheet
  // linked and its name on <html>; and every set's sheet with the faces
  // the first layout waits for, for app.html to turn to the page's own copy
  // of the pick where it differs (font-set.svelte.ts).
  const picked = event.cookies.get(prefCookie(FONT_SET_PREF, event.url));
  const face = isFontSet(picked) ? picked : HOUSE_SET;
  // In a meta tag's content: its quotes, ampersands and angle brackets
  // written as the attribute's entities.
  const faces = JSON.stringify({
    sheets: FACE_SHEETS,
    first: FIRST_FACES,
  })
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
  const resolved = await resolve(event, {
    preload: (input) => input.type === "js" || input.type === "css",
    transformPageChunk: ({ html }) =>
      html
        .replace("CAWCO_FIRST_GROUND", FIRST_GROUND)
        .replace("%cawco.tab-icon%", RESTING_TAB_ICON)
        .replaceAll("%cawco.face%", face)
        .replace("%cawco.face-sheet%", FACE_SHEETS[face])
        .replace("%cawco.faces%", faces)
        .replaceAll(MODULE_PRELOAD, LOW_PRELOAD),
  });
  // A response passed through from the hub (`/api`) may hold its headers
  // fixed: it goes on as a copy that takes them.
  let response = resolved;
  try {
    response.headers.set("origin-agent-cluster", "?1");
  } catch {
    response = new Response(resolved.body, resolved);
    response.headers.set("origin-agent-cluster", "?1");
  }
  // A policy that restricts images keeps `data:` allowed: the read gate asks
  // the browser whether the page is going by loading a data image
  // (lib/platform/leaving.ts, `loadsRefused`), and a refused ask holds the read.
  // Beside whatever policy the hub gave a file it serves: both hold.
  response.headers.append("content-security-policy", "frame-ancestors 'self'");
  // A route that keeps no opener at all (a tab on its way back, routes/artifact) says so itself.
  if (!response.headers.has("cross-origin-opener-policy")) {
    const policy = openerPolicyFor(event.request.headers.get("sec-fetch-site"));
    if (policy) {
      response.headers.set("cross-origin-opener-policy", policy);
    }
    response.headers.append("vary", "Sec-Fetch-Site");
  }
  return event.isSubRequest
    ? response
    : await compressAnswer(event.request, response);
};
