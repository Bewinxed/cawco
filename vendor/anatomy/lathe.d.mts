import type { Flat, Point3, Projection, SolidPaths } from "./iso-kit.mjs";

/**
 * The declarations of the parts of `lathe.mjs` the dashboard draws with,
 * written from the kit's reference (references/kit.md, section 10): the
 * kit ships `lathe.mjs` as plain ESM with no declarations of its own.
 */

/** A frame: an origin, the unit axis, and two unit radial directions. */
export interface Frame {
  a: Point3;
  o: Point3;
  u: Point3;
  v: Point3;
}

/** A meridian point `[s, r]`, or `[s, r, 1]` for a smooth ring. */
export type Knot = [number, number] | [number, number, 0 | 1];

export interface LatheOptions {
  bevel?: number;
  fill?: "auto" | "hull" | "surface";
  hole?: number | null;
  rims?: "all" | "none" | "first" | "last";
  smooth?:
    | "auto"
    | boolean
    | {
        radius?: (s: number) => number;
        rows?: number;
        slope?: (s: number) => number;
      };
  steps?: number;
  waist?: number;
}

export declare const dot3: (a: Point3, b: Point3) => number;
export declare const add3: (a: Point3, b: Point3) => Point3;
export declare const sub3: (a: Point3, b: Point3) => Point3;
export declare const mul3: (a: Point3, k: number) => Point3;
export declare const len3: (a: Point3) => number;
export declare const unit3: (a: Point3) => Point3;
export declare const cross3: (a: Point3, b: Point3) => Point3;
export declare function viewOf(P: Projection): Point3;
export declare function lightOf(P: Projection): Point3;
export declare function frameAlong(o: Point3, a: Point3): Frame;
export declare const frameOf: (
  o: Point3,
  a: Point3,
  u: Point3,
  v: Point3
) => Frame;
export declare function pointOf(
  F: Frame,
  s: number,
  r: number,
  angle: number
): Point3;
export declare const hullOf: (points: Flat[]) => Flat[];
export declare function lathe(
  meridian: Knot[],
  F: Frame,
  P: Projection,
  options?: LatheOptions
): SolidPaths;
export declare function solidOf(
  profile: Knot[],
  F: Frame,
  P: Projection,
  options?: LatheOptions
): SolidPaths;
export declare function sphereOf(
  centre: Point3,
  r: number,
  P: Projection,
  options?: { steps?: number }
): SolidPaths;
export declare const disc: (
  s0: number,
  s1: number,
  r: number,
  F: Frame,
  P: Projection,
  options?: LatheOptions
) => SolidPaths;
export declare const ringBand: (
  s0: number,
  s1: number,
  rIn: number,
  rOut: number,
  F: Frame,
  P: Projection,
  options?: LatheOptions
) => SolidPaths;
export declare function prismOf(
  F: Frame,
  polygon: Flat[],
  s0: number,
  s1: number,
  P: Projection
): SolidPaths;
export declare function arcOf(
  F: Frame,
  s: number,
  r: number,
  P: Projection,
  options?: {
    from?: number;
    inward?: boolean;
    least?: number;
    slope?: number;
    steps?: number;
    to?: number;
    trim?: number;
  }
): string;
export declare function circleOf(
  F: Frame,
  s: number,
  r: number,
  P: Projection,
  steps?: number
): string;
export declare function ribsOf(
  F: Frame,
  s0: number,
  s1: number,
  r: number,
  count: number,
  P: Projection,
  options?: {
    least?: number;
    phase?: number;
    r1?: number;
    seams?: boolean;
    twist?: number;
  }
): string;
export declare function dotsOf(
  F: Frame,
  s: number,
  r: number,
  count: number,
  P: Projection,
  options?: {
    all?: boolean;
    least?: number;
    phase?: number;
    slope?: number;
  }
): Flat[];
export declare function facingOf(
  F: Frame,
  angle: number,
  P: Projection,
  slope?: number
): number;
