/**
 * The ring round an avatar (DotTracer) in the agent marks' language
 * (language.ts): square dots on the pitch, one ring of them outside the
 * avatar, a comet running clockwise round it a dot a step. An 18px avatar
 * takes the row size's dots; a 32px face the list size's.
 */
import { orbit } from "./agents";
import {
  ctx,
  type Frame,
  GEOMETRY,
  type Geometry,
  type Levels,
  lightUp,
  rimOf,
  sideOf,
} from "./language";

export interface Ring {
  frames: Frame[];
  geometry: Geometry;
  /** Dots on a side. */
  n: number;
  /** How far the ring's box starts out from the avatar's corner, in px. */
  out: number;
  /** The cells the ring draws: its rim. */
  shape: Levels;
}

/**
 * A ring of `n` dots a side round an avatar: the fewest dots a side that leave
 * room round it, standing `out` from its corner. Square dots of an odd side
 * cannot centre on an even avatar on whole pixels, so the row size's ring
 * stands a pixel nearer its bottom and right edges than its top and left.
 */
function ring(geometry: Geometry, n: number, out: number): Ring {
  const shape = lightUp(n, rimOf(n));
  return { n, geometry, out, shape, frames: orbit(ctx(n, shape), 0) };
}

export const RINGS = {
  18: ring(GEOMETRY.row, 7, 5),
  32: ring(GEOMETRY.list, 8, 7),
} as const;

/** The ring's box side, in px. */
export const ringSide = (r: Ring): number => sideOf(r.n, r.geometry);
