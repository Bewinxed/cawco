/**
 * CawCo's own objects, as the empty-state figures draw them (draw.ts's
 * writers, bound to one figure's camera): a screen lying as a sheet, a pane
 * standing on its foot, the rows, cards, trays, fields and buttons on them,
 * the section glyphs engraved in their heads, and the few physical things a
 * person joins (the hub, a phone, a laptop) with the cable between them.
 *
 * Everything on a screen is written on a face in the screen's own
 * coordinates: `u` across from its left edge, `v` down from its top, `lift`
 * off it toward the viewer. A sheet's face lies on its top; a pane's stands
 * on its front (+x). So one row, one button, one glyph is the same call on
 * either, and a figure lays out a screen as the screen is laid out.
 */
import type {
  Plan,
  Point3,
  Projection,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  cameraOf,
  insetPlan,
  onTop,
  pathOf,
  planOutline,
  roundedPlan,
  sideSeam,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { pen } from "./draw";

export type Tone = "hi" | "mid" | "lo" | "faint";

/** A rectangle on a face: from its left `u` and its top `v`, `w` across and `h` down. */
export interface Rect {
  h: number;
  u: number;
  v: number;
  w: number;
}

/** Where a screen's content is written: a sheet's top, or a pane's front. */
export interface Face {
  /** How far it runs across and down. */
  h: number;
  /** A sheet's top, in plan, and how high it lies; none on a standing face. */
  lying?: { x: number; y: number; z: number };
  pt: (u: number, v: number, lift?: number) => Point3;
  w: number;
}

/** The glyphs engraved on a screen: each section's mark, as the product's icon draws it, in a few strokes. */
export type Glyph =
  | "alert"
  | "archive"
  | "bolt"
  | "chat"
  | "check"
  | "clock"
  | "doc"
  | "eye"
  | "filter"
  | "folder"
  | "fork"
  | "grid"
  | "hook"
  | "key"
  | "layers"
  | "link"
  | "person"
  | "phone"
  | "pin"
  | "plug"
  | "plus"
  | "search"
  | "shield"
  | "terminal";

/** A sheet lying with its top at `z`: its page runs across `-y` and down `+x`. */
export function lyingFace(plan: Plan, z: number): Face {
  const left = plan.y + plan.d;
  return {
    w: plan.d,
    h: plan.w,
    lying: { x: plan.x, y: left, z },
    pt: (u, v, lift = 0) => [plan.x + v, left - u, z + lift],
  };
}

/** A face standing toward +x at `x`, its left edge at `y`, its top at `z`. */
function standingFace(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number
): Face {
  return { w, h, pt: (u, v, lift = 0) => [x + lift, y - u, z - v] };
}

/** A face standing toward +y at `y` (the side seen on the left), from `x` along +x, its top at `z`. */
function sideFace(y: number, x: number, z: number, w: number, h: number): Face {
  return { w, h, pt: (u, v, lift = 0) => [x + u, y + lift, z - v] };
}

/** A face's region as a face of its own: the same plane, its origin moved. */
export function within(face: Face, r: Rect): Face {
  return {
    w: r.w,
    h: r.h,
    lying: face.lying && {
      x: face.lying.x + r.v,
      y: face.lying.y - r.u,
      z: face.lying.z,
    },
    pt: (u, v, lift = 0) => face.pt(r.u + u, r.v + v, lift),
  };
}

export function parts(P: Projection) {
  const writers = pen(P);
  const { S, L, D, at, box, halo } = writers;

  /** A path through face points `[u, v]`. */
  const on = (
    face: Face,
    points: [number, number][],
    closed = false,
    lift = 0
  ) =>
    pathOf(
      points.map(([u, v]) => at(face.pt(u, v, lift))),
      closed
    );
  /** A rounded rectangle's outline on a face. */
  const rect = (face: Face, r: Rect, radius = 0.6, lift = 0) =>
    on(
      face,
      roundedPlan(
        {
          x: r.u,
          y: r.v,
          w: r.w,
          d: r.h,
          r: Math.min(radius, r.w / 2, r.h / 2),
        },
        4
      ),
      true,
      lift
    );
  /** A circle on a face. */
  const circle = (face: Face, u: number, v: number, radius: number, lift = 0) =>
    on(
      face,
      Array.from({ length: 24 }, (_, step): [number, number] => {
        const angle = (step / 24) * Math.PI * 2;
        return [u + radius * Math.cos(angle), v + radius * Math.sin(angle)];
      }),
      true,
      lift
    );
  /** A rule line standing for words: from `u` rightward by `length`. */
  const words = (
    face: Face,
    u: number,
    v: number,
    length: number,
    tone: Tone = "lo",
    lift = 0
  ) =>
    L(
      on(
        face,
        [
          [u, v],
          [u + length, v],
        ],
        false,
        lift
      ),
      tone,
      true
    );
  /** Lines of words, one under the other. */
  const paragraph = (
    face: Face,
    u: number,
    v: number,
    lengths: number[],
    tone: Tone = "lo",
    lift = 0,
    gap = 1.8
  ) =>
    lengths
      .map((length, index) =>
        words(face, u, v + index * gap, length, tone, lift)
      )
      .join("");
  /** A line drawn on a face. */
  const stroke = (
    face: Face,
    points: [number, number][],
    tone: Tone | "lit" = "lo",
    lift = 0
  ) => L(on(face, points, false, lift), tone);

  /**
   * A part standing proud of a face by `height`: a card, a button, a chip.
   * On a sheet it is the kit's rounded slab; on a pane, a box off its front.
   */
  const raised = (
    face: Face,
    r: Rect,
    height: number,
    {
      tone = "mid",
      lit = false,
      radius = 0.8,
      lift = 0,
    }: {
      lift?: number;
      lit?: boolean;
      radius?: number;
      tone?: Tone;
    } = {}
  ) => {
    if (face.lying) {
      const plan = {
        x: face.lying.x + r.v,
        y: face.lying.y - r.u - r.w,
        w: r.h,
        d: r.w,
        r: Math.min(radius, r.w / 2, r.h / 2),
      };
      return S(slabOf(plan, face.lying.z + lift, height, P, 4, 0.2), {
        tone,
        lit,
      });
    }
    const o = face.pt(r.u, r.v + r.h, lift);
    const minus = (a: Point3): Point3 => [
      a[0] - o[0],
      a[1] - o[1],
      a[2] - o[2],
    ];
    return S(
      box(
        o,
        minus(face.pt(r.u + r.w, r.v + r.h, lift)),
        minus(face.pt(r.u, r.v, lift)),
        minus(face.pt(r.u, r.v + r.h, lift + height))
      ),
      { tone, lit }
    );
  };

  /**
   * Where a region sinks into a face: on a sheet a tray, its floor and its
   * two far walls showing through its opening in the shades their facing
   * takes; on a pane a recess in shadow.
   */
  const tray = (face: Face, r: Rect, sink = 0.8) => {
    if (!face.lying) {
      return `<path class="iso-shade shade-1" d="${rect(face, r, 0.6)}"/>${L(rect(face, r, 0.6), "lo")}`;
    }
    const { sinA, cosA, sinE, cosE } = cameraOf(P);
    const reach = (sink * cosE) / sinE;
    const [dx, dy] = [reach * cosA, reach * sinA];
    const shadeOf = (normal: [number, number]) =>
      Math.min(
        3,
        Math.max(
          0,
          Math.floor(((-sinA * normal[0] + cosA * normal[1] + 1) / 2) * 4)
        )
      );
    const { z } = face.lying;
    const x = face.lying.x + r.v;
    const y = face.lying.y - r.u - r.w;
    const [w, d] = [r.h, r.w];
    const plan = { x, y, w, d, r: 0.8 };
    const quad = (points: [number, number][], shade: number) =>
      `<path class="iso-shade shade-${shade}" d="${onTop(points, z, P, true)}"/>`;
    return [
      `<path class="iso-shade shade-${shadeOf([1, 0])}" d="${planOutline(plan, z, P, 4)}"/>`,
      quad(
        [
          [x, y],
          [x + w, y],
          [x + w, y + dy],
          [x + dx, y + dy],
        ],
        shadeOf([0, 1])
      ),
      quad(
        [
          [x + dx, y + dy],
          [x + w, y + dy],
          [x + w, y + d],
          [x + dx, y + d],
        ],
        2
      ),
      L(planOutline(plan, z, P, 4), "lo"),
    ].join("");
  };

  /** A window's glass: dark, nothing on it, edged. */
  const glass = (face: Face, r: Rect, radius = 0.6) =>
    `<path class="fig-screen" d="${rect(face, r, radius)}"/>${L(rect(face, r, radius), "mid")}`;

  /** The one lit part as a mark: a coral dot with its glow, breathing. */
  const litDot = (face: Face, u: number, v: number, radius = 0.85, lift = 0) =>
    `<path class="fig-glow loops" d="${circle(face, u, v, radius * 2.2, lift)}"/><path class="fig-lens" d="${circle(face, u, v, radius, lift)}"/>`;
  /** The one lit part as a caret: blinking where the next word goes. */
  const caret = (face: Face, u: number, v: number, height = 2.4, lift = 0) =>
    `<g class="fig-blink loops"><path class="fig-glow" d="${rect(face, { u: u - 0.9, v: v - height / 2 - 0.6, w: 1.8, h: height + 1.2 }, 0.5, lift + 0.05)}"/><path class="fig-lens" d="${rect(face, { u: u - 0.4, v: v - height / 2, w: 0.8, h: height }, 0.2, lift + 0.1)}"/></g>`;
  /** The one lit part as a line: an edge or a rule in coral. */
  const litLine = (face: Face, points: [number, number][], lift = 0) =>
    `<path class="iso-line fig-lit-line" d="${on(face, points, false, lift)}"/>`;

  /** A glyph engraved at `(u, v)`, `s` across, in a few strokes. */
  const glyph = (
    face: Face,
    name: Glyph,
    u: number,
    v: number,
    s = 3,
    tone: Tone | "lit" = "mid",
    lift = 0
  ) => {
    const h = s / 2;
    const p = (a: number, b: number): [number, number] => [
      u + a * h,
      v + b * h,
    ];
    const line = (...points: [number, number][]) =>
      L(on(face, points, false, lift), tone);
    const shape = (...points: [number, number][]) =>
      L(on(face, points, true, lift), tone);
    const round = (a: number, b: number, r: number) =>
      L(circle(face, u + a * h, v + b * h, r * h, lift), tone);
    const frame = (a: number, b: number, w: number, d: number, r = 0.15) =>
      L(
        rect(
          face,
          { u: u + a * h, v: v + b * h, w: w * h, h: d * h },
          r * h,
          lift
        ),
        tone
      );
    switch (name) {
      case "plus":
        return line(p(-0.7, 0), p(0.7, 0)) + line(p(0, -0.7), p(0, 0.7));
      case "check":
        return line(p(-0.7, 0), p(-0.2, 0.5), p(0.7, -0.5));
      case "search":
        return round(-0.2, -0.2, 0.55) + line(p(0.2, 0.2), p(0.8, 0.8));
      case "alert":
        return (
          shape(p(0, -0.9), p(0.95, 0.75), p(-0.95, 0.75)) +
          line(p(0, -0.3), p(0, 0.2)) +
          D([face.pt(u, v + 0.45 * h, lift)], 0.3, "mid")
        );
      case "clock":
        return round(0, 0, 0.85) + line(p(0, -0.5), p(0, 0), p(0.4, 0.25));
      case "hook":
        return (
          line(
            p(0.3, -0.9),
            p(0.3, 0.3),
            p(0.1, 0.7),
            p(-0.3, 0.8),
            p(-0.6, 0.5),
            p(-0.6, 0.2)
          ) + round(0.3, -0.9, 0.12)
        );
      case "plug":
        return (
          frame(-0.55, -0.3, 1.1, 0.9, 0.25) +
          line(p(-0.25, -0.3), p(-0.25, -0.85)) +
          line(p(0.25, -0.3), p(0.25, -0.85)) +
          line(p(0, 0.6), p(0, 0.95))
        );
      case "key":
        return (
          round(-0.45, 0, 0.4) +
          line(p(-0.05, 0), p(0.85, 0)) +
          line(p(0.55, 0), p(0.55, 0.35)) +
          line(p(0.8, 0), p(0.8, 0.3))
        );
      case "person":
        return (
          round(0, -0.4, 0.38) +
          line(
            p(-0.7, 0.85),
            p(-0.55, 0.35),
            p(-0.2, 0.15),
            p(0.2, 0.15),
            p(0.55, 0.35),
            p(0.7, 0.85)
          )
        );
      case "doc":
        return (
          shape(
            p(-0.6, -0.85),
            p(0.25, -0.85),
            p(0.6, -0.5),
            p(0.6, 0.85),
            p(-0.6, 0.85)
          ) +
          line(p(-0.3, 0), p(0.3, 0)) +
          line(p(-0.3, 0.4), p(0.2, 0.4))
        );
      case "folder":
        return shape(
          p(-0.85, -0.6),
          p(-0.25, -0.6),
          p(-0.05, -0.35),
          p(0.85, -0.35),
          p(0.85, 0.7),
          p(-0.85, 0.7)
        );
      case "chat":
        return shape(
          p(-0.85, -0.65),
          p(0.85, -0.65),
          p(0.85, 0.35),
          p(-0.1, 0.35),
          p(-0.5, 0.8),
          p(-0.45, 0.35),
          p(-0.85, 0.35)
        );
      case "phone":
        return (
          frame(-0.45, -0.9, 0.9, 1.8, 0.2) + line(p(-0.15, 0.6), p(0.15, 0.6))
        );
      case "shield":
        return shape(
          p(0, -0.9),
          p(0.75, -0.6),
          p(0.65, 0.2),
          p(0, 0.9),
          p(-0.65, 0.2),
          p(-0.75, -0.6)
        );
      case "terminal":
        return (
          frame(-0.9, -0.7, 1.8, 1.4, 0.15) +
          line(p(-0.55, -0.25), p(-0.25, 0), p(-0.55, 0.25)) +
          line(p(-0.05, 0.3), p(0.45, 0.3))
        );
      case "archive":
        return (
          frame(-0.85, -0.7, 1.7, 0.45, 0.1) +
          frame(-0.7, -0.25, 1.4, 1.05, 0.1) +
          line(p(-0.25, 0.15), p(0.25, 0.15))
        );
      case "filter":
        return shape(
          p(-0.85, -0.7),
          p(0.85, -0.7),
          p(0.15, 0.1),
          p(0.15, 0.8),
          p(-0.15, 0.65),
          p(-0.15, 0.1)
        );
      case "fork":
        return (
          line(p(0, 0.85), p(0, 0), p(-0.6, -0.55)) +
          line(p(0, 0), p(0.6, -0.55)) +
          round(-0.6, -0.7, 0.18) +
          round(0.6, -0.7, 0.18)
        );
      case "grid":
        return (
          frame(-0.85, -0.85, 0.75, 0.75) +
          frame(0.1, -0.85, 0.75, 0.75) +
          frame(-0.85, 0.1, 0.75, 0.75) +
          frame(0.1, 0.1, 0.75, 0.75)
        );
      case "eye":
        return (
          shape(
            p(-0.9, 0),
            p(-0.45, -0.45),
            p(0, -0.55),
            p(0.45, -0.45),
            p(0.9, 0),
            p(0.45, 0.45),
            p(0, 0.55),
            p(-0.45, 0.45)
          ) + round(0, 0, 0.25)
        );
      case "bolt":
        return shape(
          p(0.2, -0.9),
          p(-0.5, 0.15),
          p(-0.05, 0.15),
          p(-0.2, 0.9),
          p(0.5, -0.15),
          p(0.05, -0.15)
        );
      case "layers":
        return (
          shape(p(0, -0.8), p(0.85, -0.35), p(0, 0.1), p(-0.85, -0.35)) +
          line(p(-0.85, 0.05), p(0, 0.5), p(0.85, 0.05)) +
          line(p(-0.85, 0.4), p(0, 0.85), p(0.85, 0.4))
        );
      case "link":
        return (
          frame(-0.9, -0.35, 1.05, 0.7, 0.35) +
          frame(-0.15, -0.35, 1.05, 0.7, 0.35)
        );
      case "pin":
        return (
          shape(
            p(0, 0.9),
            p(-0.6, -0.05),
            p(-0.6, -0.4),
            p(-0.3, -0.8),
            p(0.3, -0.8),
            p(0.6, -0.4),
            p(0.6, -0.05)
          ) + round(0, -0.35, 0.2)
        );
      default:
        return "";
    }
  };

  /** A button: its pill raised off the face, a glyph and its words on it; `lit`, the coral act. */
  const button = (
    face: Face,
    r: Rect,
    {
      mark,
      label = 0,
      lit = false,
    }: { label?: number; lit?: boolean; mark?: Glyph } = {}
  ) => {
    const out = [raised(face, r, 0.6, { radius: r.h / 2, lit })];
    const lift = 0.6;
    const mid = r.v + r.h / 2;
    let u = r.u + r.h / 2;
    if (mark) {
      out.push(
        glyph(face, mark, u + 0.4, mid, r.h * 0.5, lit ? "hi" : "mid", lift)
      );
      u += r.h * 0.6;
    }
    if (label > 0) {
      out.push(words(face, u, mid, label, lit ? "mid" : "lo", lift));
    }
    return out.join("");
  };

  /** A text field sunk in a face: its words typed (`typed`) and the caret after them when `caret`. */
  const field = (
    face: Face,
    r: Rect,
    {
      typed = 0,
      caret: hasCaret = false,
      mark,
    }: { caret?: boolean; mark?: Glyph; typed?: number } = {}
  ) => {
    const out = [tray(face, r, 0.5)];
    const mid = r.v + r.h / 2;
    let u = r.u + 1.6;
    if (mark) {
      out.push(glyph(face, mark, u + 0.6, mid, r.h * 0.45, "lo"));
      u += r.h * 0.7;
    }
    if (typed > 0) {
      out.push(words(face, u, mid, typed, "mid"));
      u += typed + 0.8;
    }
    if (hasCaret) {
      out.push(caret(face, u, mid, r.h * 0.5));
    }
    return out.join("");
  };

  /** A list row on a face: its lead glyph or dot, its name and its quieter line, and a divider under it. */
  const row = (
    face: Face,
    u: number,
    v: number,
    w: number,
    {
      mark,
      name = 0.4,
      meta = 0.6,
      tone = "lo",
    }: { mark?: Glyph; meta?: number; name?: number; tone?: Tone } = {}
  ) => {
    const out: string[] = [];
    if (mark) {
      out.push(
        glyph(
          face,
          mark,
          u + 1.6,
          v + 2,
          2.4,
          tone === "faint" ? "faint" : "mid"
        )
      );
    } else {
      out.push(
        L(circle(face, u + 1.6, v + 2, 0.8), tone === "faint" ? "faint" : "mid")
      );
    }
    out.push(
      words(
        face,
        u + 4,
        v + 1.3,
        (w - 6) * name,
        tone === "faint" ? "faint" : "mid"
      )
    );
    if (meta > 0) {
      out.push(
        words(
          face,
          u + 4,
          v + 2.9,
          (w - 6) * meta * 0.7,
          tone === "faint" ? "faint" : "lo"
        )
      );
    }
    return out.join("");
  };

  /** A rule across a face. */
  const divider = (
    face: Face,
    u: number,
    v: number,
    w: number,
    tone: Tone = "faint"
  ) =>
    stroke(
      face,
      [
        [u, v],
        [u + w, v],
      ],
      tone
    );

  /**
   * A screen lying as a sheet on its slab: its soft shadow, its body with a
   * seam round it, and its top, the face its content is written on.
   */
  const sheet = (plan: Plan, top = 2.4, tone: Tone = "mid") => ({
    body:
      halo(insetPlan(plan, 1), 0, 0.6) +
      S(slabOf(plan, 0, top, P, 8, 0.6), {
        tone,
        inner: L(sideSeam(plan, 0.8, P, 8), "faint"),
      }),
    face: lyingFace(insetPlan(plan, 0), top),
  });

  /**
   * A pane standing on its foot, as CawCo draws a window: `x` its back,
   * `left` its left edge, `w` across, `h` tall over its foot; its bezel
   * inset, and the face inside it its content is written on.
   */
  const pane = ({
    x,
    left,
    w,
    h,
    t = 2.2,
    foot = 1.4,
    tone = "mid",
  }: {
    foot?: number;
    h: number;
    left: number;
    t?: number;
    tone?: Tone;
    w: number;
    x: number;
  }) => {
    const right = left - w;
    const standing = { x: x - 3, y: right + 5, w: t + 6, d: w - 10, r: 1.4 };
    const plan = { x, y: right, w: t, d: w, r: 0.9 };
    const top = foot + h;
    const front = standingFace(x + t, left - 1.4, top - 1.4, w - 2.8, h - 2.8);
    return {
      body:
        halo(insetPlan(standing, 1), 0, foot) +
        S(slabOf(standing, 0, foot, P, 4, 0.4), { tone: "lo" }) +
        S(slabOf(plan, foot, h, P, 4, 0.6), {
          tone,
          inner: L(sideSeam(plan, foot + 1.2, P, 4), "faint"),
        }) +
        L(rect(front, { u: 0, v: 0, w: front.w, h: front.h }, 0.8), "lo"),
      face: front,
    };
  };

  /** The session's head bar on a pane's face: the agent's dot-matrix mark, its title, and its state's dot. */
  const sessionHead = (
    face: Face,
    { state = "out" }: { state?: "out" | "lit" | "none" } = {}
  ) => {
    const out: string[] = [];
    const bar = 4.2;
    const mid = bar / 2;
    const dots: Point3[] = [];
    for (let line = -1; line <= 1; line += 1) {
      for (let col = 0; col < 3; col += 1) {
        dots.push(face.pt(1.4 + col * 0.9, mid + line * 0.9));
      }
    }
    out.push(D(dots, 0.3, "lo"));
    out.push(
      words(face, 5, mid - 0.6, 13, "lo"),
      words(face, 5, mid + 0.8, 7, "faint")
    );
    if (state === "out") {
      out.push(L(circle(face, face.w - 2, mid, 0.7), "lo"));
    } else if (state === "lit") {
      out.push(litDot(face, face.w - 2, mid, 0.7));
    }
    out.push(divider(face, 0, bar, face.w, "lo"));
    return out.join("");
  };

  /** A composer at a pane's foot: its field, its send button, and the caret when `caret`. */
  const composer = (face: Face, { caret: lit = false, typed = 0 } = {}) => {
    const r = { u: 1.2, v: face.h - 5.4, w: face.w - 2.4, h: 4 };
    const out = [L(rect(face, r, 1.6), "lo")];
    const mid = r.v + r.h / 2;
    out.push(
      L(circle(face, r.u + r.w - 2.2, mid, 1.1), "lo"),
      stroke(face, [
        [r.u + r.w - 2.2, mid + 0.5],
        [r.u + r.w - 2.2, mid - 0.5],
      ])
    );
    if (typed > 0) {
      out.push(words(face, r.u + 2, mid, typed, "mid"));
    }
    if (lit) {
      out.push(
        caret(face, r.u + 2.2 + (typed > 0 ? typed + 0.8 : 0), mid, 2.4)
      );
    }
    return out.join("");
  };

  /**
   * The hub: a low server unit lying on its feet, its face plate toward the
   * viewer with its status lights and its port, its lid in two halves.
   * `port` where the cable plugs in, on its face; `light` its status:
   * on (mid ink), off, or the one lit part.
   */
  const hub = (
    plan: Plan,
    top = 8,
    { light = "on" }: { light?: "on" | "off" | "lit" } = {}
  ) => {
    const foot = 1.1;
    const out = [
      halo(insetPlan(plan, 2), 0, foot),
      writers.feet(plan, 3, 0, foot, 1),
      S(slabOf(plan, foot, top - foot, P, 4, 0.5), {
        tone: "mid",
        inner: L(sideSeam(plan, foot + 1, P, 4), "faint"),
      }),
    ];
    const lid = lyingFace(plan, top);
    out.push(
      stroke(lid, [
        [0, lid.h * 0.45],
        [lid.w, lid.h * 0.45],
      ]),
      L(
        rect(
          lid,
          { u: lid.w * 0.55, v: lid.h * 0.6, w: lid.w * 0.3, h: lid.h * 0.22 },
          0.4
        ),
        "lo"
      )
    );
    for (let u = 3; u < lid.w * 0.45; u += 2.6) {
      out.push(L(rect(lid, { u, v: 2.5, w: 1.2, h: lid.h * 0.3 }, 0.6), "lo"));
    }
    const front = standingFace(
      plan.x + plan.w,
      plan.y + plan.d - 1.5,
      top - 1.2,
      plan.d - 3,
      top - foot - 2.4
    );
    out.push(L(rect(front, { u: 0, v: 0, w: front.w, h: front.h }, 0.6), "lo"));
    const mid = front.h / 2;
    for (let i = 0; i < 3; i += 1) {
      const u = 3 + i * 2.4;
      if (light === "lit" && i === 0) {
        out.push(litDot(front, u, mid, 0.55));
      } else if (light === "on") {
        out.push(D([front.pt(u, mid)], 0.42, "hi"));
      } else {
        out.push(L(circle(front, u, mid, 0.55), "lo"));
      }
    }
    for (let u = front.w * 0.45; u < front.w - 2; u += 1.7) {
      out.push(
        stroke(
          front,
          [
            [u, mid - 1.5],
            [u, mid + 1.5],
          ],
          "faint"
        )
      );
    }
    return { svg: out.join(""), front };
  };

  /**
   * A cable through world points: its outline and its body, two strokes
   * (`fig-cable`), and at its end a plug, a small box along its last leg.
   */
  const cable = (points: Point3[]) => {
    const d = pathOf(points.map(at));
    return `<path class="fig-cable" d="${d}"/><path class="fig-cable-core" d="${d}"/>`;
  };

  /** A plug at `end`, its body along `dir` (unit, in plan), lying on the ground at z. */
  const plug = (end: Point3, dir: [number, number], { lit = false } = {}) => {
    const [ex, ey, ez] = end;
    const [dx, dy] = dir;
    const [nx, ny] = [-dy, dx];
    const o: Point3 = [ex - nx * 1.1, ey - ny * 1.1, ez - 1.1];
    const out = [
      S(box(o, [dx * 4, dy * 4, 0], [nx * 2.2, ny * 2.2, 0], [0, 0, 2.2]), {
        tone: "mid",
      }),
    ];
    const tip: Point3 = [ex + dx * 4, ey + dy * 4, ez];
    for (const side of [-0.5, 0.5]) {
      const from: Point3 = [tip[0] + nx * side, tip[1] + ny * side, tip[2]];
      const to: Point3 = [from[0] + dx * 1.4, from[1] + dy * 1.4, from[2]];
      out.push(
        lit
          ? `<path class="iso-line fig-lit-line" d="${pathOf([at(from), at(to)])}"/>`
          : L(pathOf([at(from), at(to)]), "mid")
      );
    }
    return out.join("");
  };

  /** A socket on a standing face: its rim, and the lit glow of an empty one waiting for its plug. */
  const socket = (face: Face, u: number, v: number, { empty = false } = {}) =>
    (empty ? litDot(face, u, v, 0.9) : "") +
    L(rect(face, { u: u - 1.6, v: v - 1.2, w: 3.2, h: 2.4 }, 0.5), "mid");

  /**
   * A thing the hub can't reach: the hub on its feet behind it on the left,
   * and the cable from the hub's port lying on the ground, its plug pulled
   * out short of the port on the thing's left side, which glows, waiting
   * for it. `port` the port's centre on that side (a face toward +y).
   */
  const severed = (hubPlan: Plan, port: Point3, hubTop = 7) => {
    const { svg, front } = hub(hubPlan, hubTop);
    const from = front.pt(front.w - 4, front.h / 2, 0);
    const ground = 0.9;
    const end: Point3 = [port[0], port[1] + 9, ground + 0.2];
    const side = sideFace(port[1], port[0] - 2, port[2] + 1.4, 4, 2.8);
    return {
      behind:
        svg +
        L(
          rect(
            front,
            { u: front.w - 5.6, v: front.h / 2 - 1.2, w: 3.2, h: 2.4 },
            0.5
          ),
          "mid"
        ),
      front:
        `<path class="fig-glow loops" d="${rect(side, { u: -0.6, v: -0.4, w: 5.2, h: 3.6 }, 1, 0.05)}"/>` +
        L(rect(side, { u: 0.4, v: 0.5, w: 3.2, h: 1.8 }, 0.4, 0.05), "mid") +
        cable([
          [from[0] + 0.4, from[1], from[2]],
          [from[0] + 4, from[1], from[2] - 1],
          [from[0] + 6, from[1] - 1, ground],
          [end[0] - 3, end[1] + 4, ground],
          [end[0], end[1] + 0.5, ground],
          end,
        ]) +
        plug(end, [0, -1]),
    };
  };

  /** A laptop with its lid shut, lying on the ground: its sleep light the one lit part. */
  const closedLaptop = (plan: Plan) => {
    const base = 1.4;
    const lid = 0.9;
    const front = standingFace(
      plan.x + plan.w,
      plan.y + plan.d - 3,
      base - 0.3,
      plan.d - 6,
      base - 0.6
    );
    return [
      halo(insetPlan(plan, 1), 0, base + lid),
      S(slabOf(plan, 0, base, P, 4, 0.3), { tone: "mid" }),
      S(slabOf(insetPlan(plan, 0.3), base, lid, P, 4, 0.3), { tone: "mid" }),
      L(
        rect(front, { u: front.w / 2 - 3, v: 0, w: 6, h: front.h }, 0.3),
        "faint"
      ),
      litDot(front, front.w / 2, front.h / 2, 0.45),
    ].join("");
  };

  return {
    ...writers,
    P,
    closedLaptop,
    severed,
    on,
    rect,
    circle,
    words,
    paragraph,
    stroke,
    raised,
    tray,
    glass,
    litDot,
    caret,
    litLine,
    glyph,
    button,
    field,
    row,
    divider,
    sheet,
    pane,
    sessionHead,
    composer,
    hub,
    cable,
    plug,
    socket,
  };
}
