import { heldFetch } from "./leaving";
/**
 * The values the server renders the first paint from: the rail's width and
 * whether it is put away, the workspace's layout and its sessions'
 * addresses, the reader's place in each conversation left away from its
 * tail, the font set they picked, and how the sidebar's lists are grouped,
 * folded and pinned
 * ({@link KEPT}): what the person chose, and nothing measured. The page
 * keeps each in its own
 * localStorage, which is its source; the server's copy is a cookie only the
 * server writes and reads (`/prefs`, HttpOnly), so no page script reads or
 * writes one. A previewed app shares this host in port mode, and cookies are
 * not isolated by port (RFC 6265 §8.5): it can neither read these nor
 * overwrite them, and the hub's preview listener strips them on the way in.
 */
export const RAIL_PREF = "cawco-rail-width";

/**
 * The sidebar rail's width is this browser's preference, not the fleet's. It
 * is read from a cookie so the server renders the resolved width into the
 * first paint — before this, the width lived only in localStorage, so SSR
 * drew the default and the rail visibly jumped once the client read the real
 * value on mount. The Shell's handle and the server's first paint hold it to
 * these bounds alike. No cookie is null: the shell then draws the
 * `c-sidebar-w` token, the default's one source.
 */
export const RAIL_MIN = 216;
// @limit measured: the widest the sidebar rail draws, 520 px: the Shell's handle, the server's first paint and the first-paint script in app.html all hold to it
export const RAIL_MAX = 520;

/** A rail width held to the bounds, in whole pixels. */
export const clampRail = (px: number): number =>
  Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.round(px)));

/**
 * The server's copy of the workspace localStorage keeps (workspace.svelte.ts,
 * Persistence): the whole tree or none, never a part. The first client render
 * draws from what the app's layout load gives it, so hydration keeps what was served.
 * Read with the tree's own module (workspace/tree.ts), which the server
 * imports without the client store and its module-level `$state`.
 */
export const WORKSPACE_PREF = "cawco-workspace";
/** The addresses of what the workspace's tree holds, kept apart from it. */
export const WORKSPACE_CTX_PREF = "cawco-workspace-ctx";
/** The sidebar put away on a desk (Shell's Hide sidebar). */
export const RAIL_HIDDEN_PREF = "cawco-rail-hidden";
/** The reader's place in each conversation left away from its tail (cawco/transcript/first-screen-fit.ts). */
export const FIRST_SCREEN_PREF = "cawco-first-screen";
/**
 * This browser's presence setup finished or skipped (person.svelte.ts),
 * the person's own act: the server draws Needs you's onboarding row only
 * where it is absent, so the row and Ask Caw's count stand from the first
 * paint.
 */
export const PRESENCE_SETTLED_PREF = "cawco-presence-settled";
/**
 * Something this browser could have told the person of happened while they
 * weren't looking (person.svelte.ts `noticeAway`): from then on its presence
 * setup is asked for, never before there was anything to be told.
 */
export const PRESENCE_DUE_PREF = "cawco-presence-due";
/** The font set the person picked (font-set.svelte.ts): its id alone. */
export const FONT_SET_PREF = "cawco-font-set";
/**
 * The screen the Home Screen app last had in front, its address (path and
 * query), kept as the app goes to the background (workspace.svelte.ts
 * `startWorkspace`): the app's launch from its icon opens it
 * (routes/+page.server.ts). Only the Home Screen app writes it, and
 * on iOS its cookies are its own, apart from Safari's.
 */
export const APP_SCREEN_PREF = "cawco-app-screen";
export const PREFS = [
  RAIL_PREF,
  RAIL_HIDDEN_PREF,
  WORKSPACE_PREF,
  WORKSPACE_CTX_PREF,
  FIRST_SCREEN_PREF,
  PRESENCE_SETTLED_PREF,
  PRESENCE_DUE_PREF,
  FONT_SET_PREF,
  APP_SCREEN_PREF,
  "cawco-recent-groups",
  "cawco-older-groups",
  "cawco-project-groups",
  "cawco-recent-folds",
  "cawco-session-filter",
  "cawco-rail-layout",
  "cawco-open-trees-rail-recent",
  "cawco-open-trees-home-recent",
  "cawco-open-trees-rail-projects",
  "cawco-folded-asks",
  "cawco-split-widths",
  "cawco-side-pane",
  "cawco-session-views",
] as const;
export type Pref = (typeof PREFS)[number];

/**
 * Prefs this server no longer keeps. The parked asks minimized
 * (`cawco-minimized-asks`) held, from 2026-12-04, every question and pick
 * a desk folded on its own as a conversation came into view beside those
 * its reader folded, and could not tell them apart: the folds start again
 * under `cawco-folded-asks` (minimized-asks.svelte.ts). Each other is a
 * measurement of a device or of
 * a last visit's layout whose screen now draws right with nothing
 * remembered: the desk rail's row budget (rail-build `ScreenRows`), the
 * kit skeletons' shapes and fitted layers (skeleton/shape.ts), Configure's
 * card heights (config/SectionFrame), the last narrow-or-wide (the CSS's
 * `narrow:` and `wide:`, screen-line.svelte.ts), the desk rail's foot
 * height (Sidebar `footReserve`), the delegate tray's fit and the
 * folder tabs' shapes (the tray and the folder tabs are gone). A request still carrying
 * one has it deleted (hooks.server.ts), and the page forgets its
 * localStorage copy (hooks.client.ts), so no browser carries them again.
 */
export const RETIRED_PREFS = [
  "cawco-rail-rows",
  "cawco-skeleton-shapes",
  "cawco-skeleton-layers",
  "cawco-config-cards",
  "cawco-narrow",
  "cawco-rail-foot",
  "cawco-tray-fit",
  "cawco-tab-boxes",
  "cawco-minimized-asks",
] as const;

/**
 * The localStorage documents the sidebar's lists are drawn by (their
 * groupings, folds, pins and unfolded trees), each with the pref its server
 * copy is kept under: every write of one sends its copy (storage.ts
 * `writeJson`), and the layout's load hands the copies to the first paint
 * (kept.svelte.ts). A cookie's name takes no `:`, so a key's pref is named
 * apart from it.
 */
export const KEPT: Readonly<Record<string, Pref>> = {
  "cawco-recent-groups": "cawco-recent-groups",
  "cawco-older-groups": "cawco-older-groups",
  "cawco-project-groups": "cawco-project-groups",
  "cawco-recent-folds": "cawco-recent-folds",
  "cawco-session-filter": "cawco-session-filter",
  "cawco-rail-layout": "cawco-rail-layout",
  "cawco-open-trees:rail-recent": "cawco-open-trees-rail-recent",
  "cawco-open-trees:home-recent": "cawco-open-trees-home-recent",
  "cawco-open-trees:rail-projects": "cawco-open-trees-rail-projects",
  "cawco-folded-asks": "cawco-folded-asks",
  "cawco-split-widths": "cawco-split-widths",
  "cawco-side-pane": "cawco-side-pane",
  "cawco-session-views": "cawco-session-views",
};

/** 400 days, the longest a browser keeps a cookie: these are preferences, kept until changed. */
// @limit external: browsers cap a cookie's Max-Age at 400 days (RFC 6265bis, cookie lifetime limits, https://www.ietf.org/archive/id/draft-ietf-httpbis-rfc6265bis-14.html#name-the-max-age-attribute)
export const PREF_MAX_AGE = 34_560_000;

/**
 * The most a pref's value may come to, URI-encoded: a browser keeps no
 * cookie past 4096 bytes, name and value together.
 */
// @limit external: a browser ignores a cookie whose name and value pass 4,096 octets together (draft-ietf-httpbis-rfc6265bis, "The Set-Cookie Header Field" and "Storage Model", https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis); RFC 6265 section 6.1 has every browser take at least that
export const PREF_VALUE_LIMIT = 3800;

/**
 * A pref kept as a JSON object of entries, the newest last: as many of the
 * newest as fit a cookie, the oldest given up first.
 */
export function newestThatFit<T>(entries: [string, T][]): string {
  let kept = entries;
  let value = JSON.stringify(Object.fromEntries(kept));
  while (
    kept.length > 0 &&
    encodeURIComponent(value).length > PREF_VALUE_LIMIT
  ) {
    kept = kept.slice(1);
    value = JSON.stringify(Object.fromEntries(kept));
  }
  return value;
}

/**
 * A value as the server's copy is kept: itself where it fits a cookie, else
 * `null`, which takes the copy away. A copy that cannot follow the page is
 * absent, never an older one standing in for it.
 */
export const asPref = (value: string): string | null =>
  encodeURIComponent(value).length > PREF_VALUE_LIMIT ? null : value;

/**
 * The cookie a pref is kept under: `__Host-`-prefixed where the scheme lets
 * it be Secure (https, and http on `localhost`), so nothing on another path
 * or a parent domain can set one in its place.
 */
export const prefCookie = (
  pref: Pref,
  url: { hostname: string; protocol: string }
): string => (secureScheme(url) ? `__Host-${pref}` : pref);

export const secureScheme = (url: { hostname: string; protocol: string }) =>
  url.protocol === "https:" || url.hostname === "localhost";

/** Whether a server renders this page next time: a design graph's page has none ({@link noServerRender}). */
let rendered = true;

/**
 * This page is never drawn by the server, so no copy is sent it: a story on
 * a design graph's stage (.storybook/preview.ts). The first one a story sent
 * as it mounted had the stage compile and start the whole app's server to
 * answer it, 6 s in which it served no font, no picture and no other story.
 */
export const noServerRender = (): void => {
  rendered = false;
};

/** Values to keep for the next server render (`null` keeps none), at once, past the page's own end (`keepalive`). */
export function keepPrefs(values: Partial<Record<Pref, string | null>>): void {
  if (!rendered) {
    return;
  }
  heldFetch("/prefs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(values),
    keepalive: true,
  }).catch(() => {
    // Not kept: the next render starts from the defaults, and the page
    // from its own localStorage.
  });
}
