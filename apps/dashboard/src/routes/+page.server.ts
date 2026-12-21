import { redirect } from "@sveltejs/kit";
import {
  isSessionTab,
  projectOfTab,
  tabOfPath,
} from "#lib/cawco/workspace/tabs.js";
import { hubThrough } from "#lib/platform/hub.js";
import { hubRead } from "#lib/platform/hub-read.js";
import { APP_SCREEN_PREF, prefCookie } from "#lib/platform/prefs.js";
import type { PageServerLoad } from "./$types";

/**
 * The screen the Home Screen app had in front as it went to the background
 * (prefs.ts `APP_SCREEN_PREF`), when it is still there: an address of this
 * app whose conversation or project the hub still holds. A conversation is
 * one the hub has a row for (a stored session read by its key alone has
 * none, and is left for the board). Null for anything else.
 */
async function keptScreen(
  fetch: typeof globalThis.fetch,
  kept: string | undefined,
  origin: string
): Promise<string | null> {
  if (!kept?.startsWith("/") || kept.startsWith("//")) {
    return null;
  }
  const at = new URL(kept, origin);
  if (at.origin !== origin) {
    return null;
  }
  const tab = tabOfPath(at.pathname);
  if (tab === undefined) {
    return null;
  }
  const screen = `${at.pathname}${at.search}`;
  if (tab === null) {
    return screen;
  }
  const hub = hubThrough(fetch);
  const project = projectOfTab(tab);
  if (project) {
    const projects = await hubRead(hub.api.projects.get());
    return projects.ok && projects.value.some((row) => row.id === project)
      ? screen
      : null;
  }
  if (!isSessionTab(tab)) {
    return null;
  }
  const held = await hubRead(hub.api.instances({ id: tab }).get());
  return held.ok ? screen : null;
}

// The session index is the front door; the root exists only to point at it.
// What a link asked for comes along (`?spawn=` opens New session): the query
// as sent, and the fragment, which never reaches a server, is kept by the
// browser across a redirect whose Location names none. The Home Screen
// app's launch (its manifest's `start_url`, the root with no query) opens
// the screen it had in front instead, where that is still there: iOS
// closes an app in the background whenever it likes, and the person comes
// back to the screen they left, a conversation at their place in it
// (first-screen-fit.ts). One the hub no longer holds lands as a launch
// with nothing kept does.
//
// It stands outside the `(app)` group: inside it, the redirect waited on the
// app layout's whole read of the hub, which the page it leads to reads again.
export const load: PageServerLoad = async ({ cookies, fetch, url }) => {
  const screen = url.search
    ? null
    : await keptScreen(
        fetch,
        cookies.get(prefCookie(APP_SCREEN_PREF, url)),
        url.origin
      );
  redirect(307, screen ?? `/session${url.search}`);
};
