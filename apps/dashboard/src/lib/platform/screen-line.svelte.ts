/**
 * Which side of the app's lines this screen stands on, as the page asks it,
 * and nothing while the server's paint stands.
 *
 * The server cannot know the screen's width, and the page sends it nothing
 * of it (no cookie, no hint). So what the server draws stands on either
 * side by CSS alone (`narrow:` and `wide:`, `desk:` and `max-desk:`), right
 * at any width from the first paint, and the first client render draws the
 * same, so hydration keeps it. Once the first paint lets go
 * (first-render.svelte.ts) the page asks the queries itself, and a part
 * that must be one thing or the other (the phone's drawer or the desk's
 * rail, the deck or the grid) becomes it, standing where the CSS already
 * stood it.
 *
 * - `narrow`: the app's narrow line (`NARROW_QUERY`): under 900px wide, or a
 *   touch screen held upright; the CSS's `narrow:` and `wide:`.
 * - `drawer`: where the rail is a drawer (`DRAWER_QUERY`): under 900px wide;
 *   the CSS's `max-desk:` and `desk:`.
 *
 * Each is null while the server's paint stands: draw for both sides.
 */
import { MediaQuery } from "svelte/reactivity";
import { DRAWER_QUERY, NARROW_QUERY } from "#lib/hooks/is-mobile.svelte.js";
import { firstRender } from "./first-render.svelte";

const narrowQuery = new MediaQuery(NARROW_QUERY);
const drawerQuery = new MediaQuery(DRAWER_QUERY);

export const screenLine = {
  /** Under the app's narrow line; null while the server's paint stands. */
  get narrow(): boolean | null {
    return firstRender.held ? null : narrowQuery.current;
  },
  /** Under the drawer's line, where the rail is a drawer; null while the server's paint stands. */
  get drawer(): boolean | null {
    return firstRender.held ? null : drawerQuery.current;
  },
};
