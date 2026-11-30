/**
 * What the empty-state figures share (scripts/empty-figures.ts): the frame
 * they are drawn in, the camera that stands each one on the frame's left
 * edge, and short writers over the Anatomy kit (vendor/anatomy). Every
 * figure is drawn in world units of about one pixel of the real thing, x
 * the depth (the front faces +x), y the width (+y runs to the left on
 * screen) and z up, and painted back to front in the order it is written.
 */
import type {
  Flat,
  Plan,
  Plane,
  Point3,
  Projection,
  SolidPaths,
  SolidStyle,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  cameraOf,
  corners,
  cylinder,
  depthOf,
  dotsSvg,
  figureSvg,
  haloOf,
  insetPlan,
  iso,
  lineOnTop,
  lineSvg,
  pathOf,
  planOutline,
  ring,
  roundedPlan,
  sideRing,
  sideSeam,
  slabOf,
  solidSvg,
  topTicks,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import type {
  Frame,
  Knot,
  LatheOptions,
} from "../../../../../vendor/anatomy/lathe.mjs";
import {
  arcOf,
  disc,
  frameAlong,
  lathe,
  ribsOf,
} from "../../../../../vendor/anatomy/lathe.mjs";

/** One scale for the set, so the three read as instruments of one bench. */
const SCALE = 1.26;
/** How large the page shows a figure: CSS pixels per viewBox unit. */
const SHOWN = 1.3;
/** How thick the bench is. */
export const BENCH_H = 5;
/** Room round the drawing for its halo, but on its left: the words under it start where it does. */
const PAD = 6;

type Tone = "hi" | "mid" | "lo" | "faint";

/** A figure's camera and the frame it is drawn in, in viewBox units. */
export interface View {
  height: number;
  P: Projection;
  width: number;
}

/**
 * The camera for one figure: its extreme points at the set's scale, its
 * frame cut to them, so every figure is drawn at one scale and the frame
 * starts where the drawing does.
 */
export function camera(
  points: Point3[],
  azimuth: number,
  elevation = 30
): View {
  const unit: Projection = { origin: [0, 0], scale: 1, azimuth, elevation };
  const flat = points.map((point) => iso(point, unit));
  const xs = flat.map(([x]) => x);
  const ys = flat.map(([, y]) => y);
  const left = Math.min(...xs);
  const up = Math.min(...ys);
  return {
    P: {
      origin: [-left * SCALE, PAD - up * SCALE],
      scale: SCALE,
      azimuth,
      elevation,
    },
    width: Math.ceil((Math.max(...xs) - left) * SCALE + PAD),
    height: Math.ceil((Math.max(...ys) - up) * SCALE + PAD * 2),
  };
}

/** The writers, bound to one figure's camera. */
export function pen(P: Projection) {
  const at = (point: Point3) => iso(point, P);
  /** A path through points on the +x face at `x`, each `[y, z]`. */
  const front = (x: number, points: [number, number][], closed = false) =>
    pathOf(
      points.map(([y, z]) => at([x, y, z])),
      closed
    );
  /** A rounded rectangle on the +x face at `x`, `y0` its left edge (the larger y). */
  const frontRect = (
    x: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    r = 0.6
  ) =>
    front(
      x,
      roundedPlan({ x: y1, y: z0, w: y0 - y1, d: z1 - z0, r }, 4).map(
        ([y, z]) => [y, z]
      ),
      true
    );
  /** A rounded rectangle on the +y face at `y` (the side seen on the left), from `x0` to `x1`. */
  const sideRect = (
    y: number,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    r = 0.6
  ) =>
    pathOf(
      roundedPlan({ x: x0, y: z0, w: x1 - x0, d: z1 - z0, r }, 4).map(
        ([x, z]) => at([x, y, z])
      ),
      true
    );
  /** A circle on the +x face at `x`. */
  const frontRing = (x: number, y: number, z: number, r: number) =>
    sideRing([x, y, z], r, "x", P, Math.max(16, Math.round(r * 12)));
  /**
   * A disc standing on the +x face, its axis along x from `x0` to `x1`: a
   * bezel, a lens, a knob. Its rim is the side the light rakes, its face
   * the top tone.
   */
  const frontDisc = (
    x0: number,
    x1: number,
    y: number,
    z: number,
    r: number
  ): SolidPaths => {
    const steps = Math.max(24, Math.round(r * 10));
    const ringAt = (x: number) =>
      Array.from({ length: steps }, (_, step): Point3 => {
        const angle = (step / steps) * Math.PI * 2;
        return [x, y + r * Math.cos(angle), z + r * Math.sin(angle)];
      }).map(at);
    const face = ringAt(x1);
    const hull = hullOf([...ringAt(x0), ...face]);
    const rim = pathOf(hull, true);
    return {
      fill: rim,
      outline: rim,
      crease: "",
      top: pathOf(face, true),
      shades: ["", "", rim, ""],
    };
  };
  /**
   * A box on any three edges from corner `o` (a laptop's lid on its hinge):
   * the faces that turn to the viewer, each in the tone its facing takes
   * (the kit's rule: a face that looks up is a top, a side is shaded by how
   * it meets the light), its creases where two seen faces meet.
   */
  const box = (o: Point3, u: Point3, v: Point3, w: Point3): SolidPaths => {
    const corner = (i: number, j: number, l: number): Point3 => [
      o[0] + i * u[0] + j * v[0] + l * w[0],
      o[1] + i * u[1] + j * v[1] + l * w[1],
      o[2] + i * u[2] + j * v[2] + l * w[2],
    ];
    const centre = corner(0.5, 0.5, 0.5);
    const { sinA, cosA, sinE, cosE } = cameraOf(P);
    const toViewer: Point3 = [cosA * cosE, sinA * cosE, sinE];
    const light: Point3 = [-sinA, cosA, 0];
    const dot = (a: Point3, b: Point3) =>
      a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    /** Each face as its four corners' indices, by the axis it is cut across and its side. */
    const faces = [0, 1, 2].flatMap((axis) =>
      [0, 1].map((side) => {
        const quad: [number, number, number][] = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ].map(([a, b]): [number, number, number] => {
          const index = [0, 0, 0];
          index[axis] = side;
          index[(axis + 1) % 3] = a ?? 0;
          index[(axis + 2) % 3] = b ?? 0;
          return [index[0] ?? 0, index[1] ?? 0, index[2] ?? 0];
        });
        const points = quad.map(([i, j, l]) => corner(i, j, l));
        const mid = corner(
          ...((): [number, number, number] => {
            const index: [number, number, number] = [0.5, 0.5, 0.5];
            index[axis] = side;
            return index;
          })()
        );
        const out: Point3 = [
          mid[0] - centre[0],
          mid[1] - centre[1],
          mid[2] - centre[2],
        ];
        const length = Math.hypot(...out) || 1;
        const normal: Point3 = [
          out[0] / length,
          out[1] / length,
          out[2] / length,
        ];
        return { quad, points, normal, seen: dot(normal, toViewer) > 1e-6 };
      })
    );
    const seen = faces.filter((face) => face.seen);
    const shades = ["", "", "", ""];
    let top = "";
    for (const face of seen) {
      const d = pathOf(face.points.map(at), true);
      if (face.normal[2] > 0.6) {
        top += d;
      } else {
        const lit = (dot(face.normal, light) + 1) / 2;
        const shade = Math.min(3, Math.max(0, Math.floor(lit * 4)));
        shades[shade] += d;
      }
    }
    const key = ([i, j, l]: [number, number, number]) => `${i}${j}${l}`;
    const edges = new Map<string, number>();
    for (const face of seen) {
      face.quad.forEach((a, index) => {
        const b = face.quad[(index + 1) % 4] ?? a;
        const name = [key(a), key(b)].sort().join("-");
        edges.set(name, (edges.get(name) ?? 0) + 1);
      });
    }
    const crease = [...edges]
      .filter(([, count]) => count === 2)
      .map(([name]) => {
        const [a, b] = name
          .split("-")
          .map((text): Point3 =>
            corner(Number(text[0]), Number(text[1]), Number(text[2]))
          );
        return a && b ? pathOf([at(a), at(b)]) : "";
      })
      .join("");
    const hull = pathOf(
      hullOf(faces.flatMap((face) => face.points).map(at)),
      true
    );
    return { fill: hull, outline: hull, crease, top, shades };
  };
  /** A path in the plane through `o` along `u` and `v`, each point `[a, b]` as o + a·u + b·v. */
  const inPlane = (
    o: Point3,
    u: Point3,
    v: Point3,
    points: [number, number][],
    closed = false
  ) =>
    pathOf(
      points.map(([a, b]) =>
        at([
          o[0] + a * u[0] + b * v[0],
          o[1] + a * u[1] + b * v[1],
          o[2] + a * u[2] + b * v[2],
        ])
      ),
      closed
    );
  const byDepth = (points: Flat[], z = 0) =>
    [...points].sort(
      (a, b) => depthOf([a[0], a[1], z], P) - depthOf([b[0], b[1], z], P)
    );
  const S = (paths: SolidPaths, style: SolidStyle = {}) =>
    solidSvg(paths, { tone: "mid", ...style });
  const L = (
    d: string,
    tone: Tone | "lit" = "lo",
    free?: boolean | "start" | "end"
  ) => lineSvg(d, { tone, free });
  /** A screw head on a top face: its ring and its dot. */
  const screwTop = ([x, y]: Plane, z: number, r = 1.1) =>
    lineSvg(ring(x, y, r, z, P, 16), { tone: "lo" }) +
    dotsSvg([at([x, y, z])], { size: 0.45, tone: "mid" });
  /** Four feet under a plan, far ones first: a flange and a foot. */
  const feet = (plan: Plan, inset: number, z: number, h: number, r: number) =>
    byDepth(corners(plan, inset), z)
      .map(
        ([x, y]) =>
          solidSvg(cylinder(x, y, r + 1.2, z, 1.2, P, 24), { tone: "lo" }) +
          solidSvg(cylinder(x, y, r, z + 1.2, h - 1.2, P, 24), { tone: "mid" })
      )
      .join("");
  /**
   * The bench the instrument stands on: a plate on four feet, a groove, a
   * screw at each corner, a ruler along its front edge with its ticks
   * hanging from the strip's edge, and where it has room a label plate, its
   * rule lines standing for the print. Its top is z = 0.
   */
  const bench = (plan: Plan, label: boolean) => {
    const out = [
      `<path class="iso-halo" d="${haloOf(plan, -BENCH_H - 3, BENCH_H, P)}"/>`,
    ];
    out.push(feet(plan, 10, -BENCH_H - 3, 3, 3.2));
    out.push(S(slabOf(plan, -BENCH_H, BENCH_H, P, 8, 1.2), { tone: "lo" }));
    out.push(L(planOutline(insetPlan(plan, 3.5), 0, P), "faint"));
    for (const corner of corners(plan, 7)) {
      out.push(screwTop(corner, 0));
    }
    const strip = {
      x: plan.x + plan.w - 9,
      y: plan.y + 10,
      w: 5,
      d: plan.d - 46,
      r: 0.8,
    };
    out.push(S(slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
    const ticks = topTicks(
      strip.y + 3,
      strip.y + strip.d - 3,
      2.5,
      5,
      strip.x + 0.4,
      0.6,
      [1.4, 2.6],
      P,
      "y"
    );
    out.push(L(ticks.minor, "lo"), L(ticks.major, "mid"));
    if (label) {
      const plate = {
        x: plan.x + plan.w - 11,
        y: plan.y + plan.d - 30,
        w: 8,
        d: 20,
        r: 0.8,
      };
      out.push(S(slabOf(plate, 0, 0.7, P, 3), { tone: "lo", crease: "none" }));
      out.push(L(planOutline(insetPlan(plate, 1.2), 0.7, P, 3), "faint"));
      for (const [x, to] of [
        [plate.x + 6.2, 16],
        [plate.x + 4.4, 13],
        [plate.x + 2.8, 9],
      ] as const) {
        out.push(
          L(
            lineOnTop(
              [x, plate.y + plate.d - 4],
              [x, plate.y + plate.d - to],
              0.7,
              P
            ),
            "lo",
            true
          )
        );
      }
    }
    return out.join("");
  };
  /**
   * An instrument's housing on its own four feet: a soft shadow under it, a
   * box with a bevel and a seam round it `seam` over its foot.
   */
  const housing = (
    plan: Plan,
    {
      feet: inset,
      foot,
      top,
      steps,
      seam,
    }: { feet: number; foot: number; seam: number; steps: number; top: number }
  ) =>
    `<path class="iso-halo" d="${haloOf(insetPlan(plan, 2), 0, foot, P)}"/>` +
    feet(plan, inset, 0, foot, 2.4) +
    S(slabOf(plan, foot, top - foot, P, steps, 1), {
      tone: "mid",
      inner: L(sideSeam(plan, foot + seam, P, steps), "faint"),
    });
  return {
    at,
    /** A frame on an axis through `o`, for the turned parts below. */
    axis: frameAlong,
    /** A turned part: its half-section `[s, r]` round the frame's axis (the kit's `lathe`). */
    turn: (meridian: Knot[], F: Frame, options?: LatheOptions) =>
      lathe(meridian, F, P, options),
    /** A short cylinder on the axis from `s0` to `s1`: a puck, a post, a pin. */
    puck: (
      s0: number,
      s1: number,
      r: number,
      F: Frame,
      options?: LatheOptions
    ) => disc(s0, s1, r, F, P, options),
    /** Ribs along a turned part's side from `s0` to `s1`: a knurl. */
    ribs: (F: Frame, s0: number, s1: number, r: number, count: number) =>
      ribsOf(F, s0, s1, r, count, P),
    /** The seen arc of a ring round the axis at `s`: a seam. */
    arc: (
      F: Frame,
      s: number,
      r: number,
      options?: Parameters<typeof arcOf>[4]
    ) => arcOf(F, s, r, P, options),
    box,
    inPlane,
    bench,
    housing,
    front,
    frontRect,
    frontRing,
    frontDisc,
    sideRect,
    byDepth,
    S,
    L,
    D: (points: Point3[], size = 0.45, tone: Tone = "mid") =>
      dotsSvg(points.map(at), { size, tone }),
    halo: (plan: Plan, z: number, h: number) =>
      `<path class="iso-halo" d="${haloOf(plan, z, h, P)}"/>`,
    screwTop,
    /** A screw head on the +x face. */
    screwFront: (x: number, y: number, z: number, r = 1) =>
      lineSvg(sideRing([x, y, z], r, "x", P, 16), { tone: "lo" }) +
      dotsSvg([at([x, y, z])], { size: 0.45, tone: "mid" }),
    feet,
  };
}

/** The convex hull of screen points (Andrew's monotone chain). */
function hullOf(points: Flat[]): Flat[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Flat, a: Flat, b: Flat) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Flat[]) => {
    const out: Flat[] = [];
    for (const point of list) {
      for (;;) {
        const [a, b] = [out.at(-2), out.at(-1)];
        if (!(a && b) || cross(a, b, point) > 0) {
          break;
        }
        out.pop();
      }
      out.push(point);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** The figure's whole SVG, its live parts named by class for the frame's CSS. */
export function figure({ width, height }: View, label: string, body: string[]) {
  const svg = figureSvg({ width, height, label, body });
  return svg.replace(
    "<svg ",
    `<svg width="${Math.round(width * SHOWN)}" height="${Math.round(height * SHOWN)}" `
  );
}
