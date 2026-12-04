/**
 * The shape each skeleton place was last seen in, so the next request draws
 * its skeleton in that shape and nothing moves when the content lands.
 *
 * After each load the page keeps, per place (a stable key the screen gives
 * its SkeletonOf), the list's row count and each run of words' line count.
 * Kept as the folder tabs' measured shapes are (fluid-tabs/fold-memory.ts):
 * in localStorage, the source, and as a pref (lib/platform/prefs.ts), the
 * server's copy, an HttpOnly cookie only the server writes and reads. On
 * the next request the server reads it (`readSkeletonShapes`, in a server
 * `load`) and the page hands it to its skeletons (`setSkeletonShapes`). A
 * place with no shape kept is drawn in the typical shape its screen passes
 * in. Keyed by place, the most recently landed last, as many as fit a
 * cookie: the oldest go first.
 */

import type { Cookies } from "@sveltejs/kit";
import { createContext } from "svelte";
import {
  keepPrefs,
  newestThatFit,
  prefCookie,
  SKELETON_LAYERS_PREF,
  SKELETON_SHAPES_PREF,
} from "#lib/platform/prefs.js";
import { store, stored } from "#lib/platform/storage.js";
import type { SkeletonShape } from "./bones/draw.js";

export type { SkeletonShape } from "./bones/draw.js";

/** Every remembered place's shape, by place key. */
type SkeletonShapes = Record<string, SkeletonShape>;

/** A place key: letters, digits and `: . / _ -`. */
export const PLACE_KEY = /^[\w:./-]+$/u;

/**
 * Skeletons land together (a screen's every place as its data comes): their
 * shapes go to the server as one request once they have, not one each.
 */
const SEND_AFTER = 120;

/** A shape as kept: the row count (or none), then each run's line count. */
type Kept = [number | null, ...number[]];

const isCount = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0;

const isKept = (value: unknown): value is Kept =>
  Array.isArray(value) &&
  value.length >= 1 &&
  (value[0] === null || isCount(value[0])) &&
  value.slice(1).every((n) => isCount(n) && n >= 1);

const shapeOf = ([count, ...lines]: Kept): SkeletonShape => ({
  ...(count === null ? {} : { count }),
  ...(lines.length ? { lines } : {}),
});

const keptOf = (shape: SkeletonShape): Kept => [
  shape.count ?? null,
  ...(shape.lines ?? []),
];

const entriesOf = (raw: string | null | undefined): [string, Kept][] => {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? Object.entries(parsed).filter(
          (entry): entry is [string, Kept] =>
            PLACE_KEY.test(entry[0]) && isKept(entry[1])
        )
      : [];
  } catch {
    return [];
  }
};

/** The remembered shapes, read on the server from the request's pref. */
export function readSkeletonShapes(
  cookies: Pick<Cookies, "get">,
  url: { hostname: string; protocol: string }
): SkeletonShapes {
  return Object.fromEntries(
    entriesOf(cookies.get(prefCookie(SKELETON_SHAPES_PREF, url))).map(
      ([place, kept]) => [place, shapeOf(kept)]
    )
  );
}

let sending: ReturnType<typeof setTimeout> | undefined;

/**
 * Keeps the place's shape once its content has landed (client only); a place
 * key outside `PLACE_KEY` is a fault in its screen.
 */
export function rememberSkeletonShape(
  place: string,
  shape: SkeletonShape
): void {
  if (!PLACE_KEY.test(place)) {
    throw new Error(
      `A skeleton place key holds only letters, digits and : . / _ - ("${place}")`
    );
  }
  const kept = new Map(entriesOf(stored("local", SKELETON_SHAPES_PREF)));
  const next = keptOf(shape);
  const was = kept.get(place);
  if (was?.length === next.length && was.every((n, i) => n === next[i])) {
    return;
  }
  kept.delete(place);
  kept.set(place, next);
  const fit = newestThatFit([...kept]);
  store("local", SKELETON_SHAPES_PREF, fit);
  clearTimeout(sending);
  sending = setTimeout(
    () =>
      keepPrefs({
        [SKELETON_SHAPES_PREF]: stored("local", SKELETON_SHAPES_PREF) ?? fit,
      }),
    SEND_AFTER
  );
}

const [getShapes, setShapes, hasShapes] = createContext<() => SkeletonShapes>();

/**
 * Hands the page's remembered shapes to every SkeletonOf under it: a
 * getter, so shapes read again by a later load reach them.
 */
export function setSkeletonShapes(shapes: () => SkeletonShapes): void {
  setShapes(shapes);
}

/** The remembered shapes above this component, read at its start; none where no page set them. */
export function skeletonShapes(): () => SkeletonShapes {
  return hasShapes() ? getShapes() : () => ({});
}

/**
 * The layer each place's box last fitted, by place: its capture set and its
 * first captured width (`set:from`, SkeletonOf `keyOf`). A piece is
 * captured at every width where its layout changes, and the sheet shows the
 * one that fits; drawn whole, the transcript's turns were 42 layers in each
 * of a grid's copies, 2 MB of the server's HTML for one skeleton. Kept as
 * the shapes are, in localStorage and in a pref the server reads, so the
 * server draws the one layer this place fitted last time, and the page
 * hydrates the same one.
 */
type SkeletonLayers = Record<string, string>;

const LAYER_KEY = /^\d+:\d+$/u;

const layerEntriesOf = (raw: string | null | undefined): [string, string][] => {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? Object.entries(parsed).filter(
          (entry): entry is [string, string] =>
            PLACE_KEY.test(entry[0]) &&
            typeof entry[1] === "string" &&
            LAYER_KEY.test(entry[1])
        )
      : [];
  } catch {
    return [];
  }
};

/** The layers each place last fitted, read on the server from the request's pref. */
export function readSkeletonLayers(
  cookies: Pick<Cookies, "get">,
  url: { hostname: string; protocol: string }
): SkeletonLayers {
  return Object.fromEntries(
    layerEntriesOf(cookies.get(prefCookie(SKELETON_LAYERS_PREF, url)))
  );
}

/** The layers kept in this browser, read once as the module loads (client only). */
const fittedHere = new Map<string, string>(
  typeof document === "undefined"
    ? []
    : layerEntriesOf(stored("local", SKELETON_LAYERS_PREF))
);

/** The layer this place last fitted in this browser (client only). */
export const fittedLayer = (place: string): string | undefined =>
  fittedHere.get(place);

let sendingLayers: ReturnType<typeof setTimeout> | undefined;

/** Keeps the layer the place's box fits now, the newest last, for this browser and the server's next render. */
export function rememberSkeletonLayer(place: string, layer: string): void {
  if (fittedHere.get(place) === layer) {
    return;
  }
  fittedHere.delete(place);
  fittedHere.set(place, layer);
  const fit = newestThatFit([...fittedHere]);
  store("local", SKELETON_LAYERS_PREF, fit);
  clearTimeout(sendingLayers);
  sendingLayers = setTimeout(
    () => keepPrefs({ [SKELETON_LAYERS_PREF]: fit }),
    SEND_AFTER
  );
}

const [getLayers, setLayers, hasLayers] = createContext<() => SkeletonLayers>();

/** Hands the layers the server read to every SkeletonOf under it: a getter, as the shapes are. */
export function setSkeletonLayers(layers: () => SkeletonLayers): void {
  setLayers(layers);
}

/** The layers the server read, above this component; none where no page set them. */
export function skeletonLayers(): () => SkeletonLayers {
  return hasLayers() ? getLayers() : () => ({});
}
