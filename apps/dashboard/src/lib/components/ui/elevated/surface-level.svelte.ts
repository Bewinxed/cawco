/**
 * The surface ladder's level (theme.css `surface`). Every surface stands one
 * level above the surface it opens in: a menu in a popover in a dialog each
 * climb a step, with nothing passed between them. Svelte context follows the
 * component tree, so a surface portalled to the body still reads the level of
 * the surface that opened it.
 *
 * A level climbs from a base: the page (level 0, the same step by day and by
 * night), or the session pane (PaneLeaf, `standOnPane`), whose ground is a
 * split level (tokens.css `pane`: level -1 by day, 1 by night), so what rises
 * in it climbs from there (`pane+1`, `pane+2`, … as tokens.css names them).
 */
import { getContext, hasContext, setContext } from "svelte";

const LEVEL = Symbol("surface-level");

/** Where a surface stands: its base and how many steps above it. */
interface Place {
  base: "page" | "pane";
  by: number;
}

const PAGE: Place = { base: "page", by: 0 };

/** A surface's level as `data-level` names it (tokens.css): `2` on the page, `pane+1` over the pane. */
export type Level = string;

/** The name tokens.css gives a place. */
function named(place: Place): Level {
  if (place.base === "page") {
    return String(place.by);
  }
  return place.by === 0 ? "pane" : `pane+${place.by}`;
}

function here(): Place {
  return hasContext(LEVEL) ? getContext<Place>(LEVEL) : PAGE;
}

/** The level of the surface this component stands in; the page's is `0`. */
export function surfaceLevel(): Level {
  return named(here());
}

/** How far a surface rises: a panel in the page's flow, or one floating over it. */
const RISE = { panel: 1, float: 2 } as const;

/** The place `by` rises to from where this component stands. */
const risen = (by: keyof typeof RISE): Place => {
  const from = here();
  return { base: from.base, by: from.by + RISE[by] };
};

/**
 * Rises above the surface it opens in (a panel one level, a popover, menu or
 * dialog two), and makes that level the one every surface opened inside it
 * rises from. Call it in a component's setup; set its answer as
 * `data-level` beside the `surface` utility.
 */
export function rise(by: keyof typeof RISE = "float"): Level {
  const place = risen(by);
  setContext(LEVEL, place);
  return named(place);
}

/**
 * A kit surface's level (the popover's, the dropdown menu's, the context
 * menu's): it rises above the surface it opens in, unless it hangs. A
 * hanging card (HangCard) rises once for the kit surface it is drawn as and
 * makes that the level its contents climb from, so the kit surface it
 * renders stands in that level rather than climbing a second time. Call it
 * in the kit surface's setup.
 */
export function kitSurfaceLevel(hangs: boolean): Level {
  return hangs ? surfaceLevel() : rise();
}

/**
 * The level a surface would stand at here (a panel one level up, a float
 * two), without making it the level of what opens inside: for a surface
 * drawn by a recipe on an element that is a surface only some of the time
 * (a line that floats once the page scrolls under it, a body that is a
 * sheet on a phone). Call it in a component's setup; set its answer as
 * `data-level` on that element while it is the surface.
 */
export function above(by: keyof typeof RISE = "float"): Level {
  return named(risen(by));
}

/**
 * The session pane's own level (PaneLeaf, which wears `level-pane`): every
 * surface that rises inside it climbs from the pane's split level. Call it
 * in the pane's setup.
 */
export function standOnPane(): void {
  setContext(LEVEL, { base: "pane", by: 0 } satisfies Place);
}
