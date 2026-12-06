import { redirect } from "@sveltejs/kit";
import { NARROW_QUERY } from "#lib/hooks/is-mobile.svelte.js";
import { browser } from "$app/env";
import type { PageLoad } from "./$types";

/**
 * Wide screens open on Rules; a phone gets the rail itself as the page. Only
 * the browser can ask which this screen is (the server is told nothing of
 * its width), so the server draws the list, and the load run again as the
 * page hydrates sends a wide screen on to Rules, as a live query does for a
 * turned phone.
 */
export const load: PageLoad = ({ url }) => {
  if (browser && !matchMedia(NARROW_QUERY).matches) {
    // What the link asked for comes along: its query. A load cannot read the
    // fragment (SvelteKit's `disable_hash`).
    redirect(307, `/config/rules${url.search}`);
  }
};
