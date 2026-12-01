/**
 * No sessions running: three of the person's session panes standing side
 * by side on their feet, as CawCo draws a session: its head bar with the agent's dot-matrix
 * mark, its title and its state's dot, its transcript, and the composer at
 * its foot. Every pane is dark: no transcript runs and every state's dot
 * is out. The one lit part is the cursor blinking in the front pane's
 * composer, where the next session starts.
 */
import type { Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  insetPlan,
  sideSeam,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { camera, figure, pen } from "./draw";

/** A pane's thickness, its foot's height, its height over its foot. */
const T = 2.2;
const FOOT_H = 1.4;
const H = 34;
const WIDE = 46;

/** The three panes, far first: each pane's back face `x` and its left edge `y`. */
const PANES = [
  { x: -14, y: 58 },
  { x: 2, y: 27 },
  { x: 18, y: -4 },
] as const;

const VIEW = camera(
  [
    ...PANES.flatMap(({ x, y }) =>
      boxCorners({ x, y: y - WIDE, w: T, d: WIDE, r: 0 }, 0, FOOT_H + H)
    ),
  ],
  32
);
const { P } = VIEW;
const { S, L, D, front, frontRect, frontRing, halo } = pen(P);

/** One session pane on its foot; `live` marks the front one, whose composer holds the cursor. */
function pane(x: number, left: number, live: boolean) {
  const right = left - WIDE;
  const foot = { x: x - 3, y: right + 5, w: T + 6, d: WIDE - 10, r: 1.4 };
  const plan = { x, y: right, w: T, d: WIDE, r: 0.9 };
  const face = x + T;
  const top = FOOT_H + H;
  const out = [
    halo(insetPlan(foot, 1), 0, FOOT_H),
    S(slabOf(foot, 0, FOOT_H, P, 4, 0.4), { tone: "lo" }),
    S(slabOf(plan, FOOT_H, H, P, 4, 0.6), {
      tone: "mid",
      inner: L(sideSeam(plan, FOOT_H + 1.2, P, 4), "faint"),
    }),
  ];
  // The bezel, inset from the face's edges.
  const inner = {
    y0: left - 1.4,
    y1: right + 1.4,
    z0: FOOT_H + 1.4,
    z1: top - 1.4,
  };
  out.push(
    L(frontRect(face, inner.y0, inner.y1, inner.z0, inner.z1, 0.8), "lo")
  );
  // The head bar: the agent's mark (a dot matrix), the title, the state's dot, out.
  const bar = top - 5.6;
  out.push(
    L(
      front(face, [
        [inner.y0, bar],
        [inner.y1, bar],
      ]),
      "lo"
    )
  );
  const mid = (bar + inner.z1) / 2;
  const mark: Point3[] = [];
  for (let row = -1; row <= 1; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      mark.push([face, inner.y0 - 1.6 - col * 0.9, mid + row * 0.9]);
    }
  }
  out.push(D(mark, 0.3, "lo"));
  out.push(
    L(
      front(face, [
        [inner.y0 - 5.4, mid + 0.6],
        [inner.y0 - 19, mid + 0.6],
      ]),
      "lo",
      true
    ),
    L(
      front(face, [
        [inner.y0 - 5.4, mid - 0.8],
        [inner.y0 - 13, mid - 0.8],
      ]),
      "faint",
      true
    )
  );
  out.push(L(frontRing(face, inner.y1 + 2.2, mid, 0.7), "lo"));
  // The transcript: dark glass, nothing in it.
  const glass = {
    y0: inner.y0 - 1.2,
    y1: inner.y1 + 1.2,
    z0: FOOT_H + 8,
    z1: bar - 1.2,
  };
  out.push(
    `<path class="fig-screen" d="${frontRect(face, glass.y0, glass.y1, glass.z0, glass.z1, 0.6)}"/>`,
    L(frontRect(face, glass.y0, glass.y1, glass.z0, glass.z1, 0.6), "mid")
  );
  // The composer at its foot, its send button at its end.
  const composer = {
    y0: inner.y0 - 1.2,
    y1: inner.y1 + 1.2,
    z0: FOOT_H + 2.6,
    z1: FOOT_H + 6.6,
  };
  out.push(
    L(
      frontRect(face, composer.y0, composer.y1, composer.z0, composer.z1, 1.6),
      "lo"
    )
  );
  const line = (composer.z0 + composer.z1) / 2;
  out.push(
    L(frontRing(face, composer.y1 + 2.2, line, 1.1), "lo"),
    L(
      front(face, [
        [composer.y1 + 2.2, line - 0.5],
        [composer.y1 + 2.2, line + 0.5],
      ]),
      "lo"
    )
  );
  if (live) {
    // The cursor, waiting for the first word: the one lit part.
    out.push(
      `<g class="fig-blink loops"><path class="fig-glow" d="${frontRect(face + 0.05, composer.y0 - 1, composer.y0 - 3.4, line - 1.8, line + 1.8, 0.5)}"/><path class="fig-lens" d="${frontRect(face + 0.1, composer.y0 - 1.7, composer.y0 - 2.7, line - 1.2, line + 1.2, 0.2)}"/></g>`
    );
  }
  return out.join("");
}

export function sessions() {
  return figure(
    VIEW,
    "Three session panes standing side by side, each with its head bar, its transcript and its composer. Every transcript is dark and every state's dot is out: no session is running. A cursor blinks in the front pane's composer.",
    [...PANES.map(({ x, y }, index) => pane(x, y, index === PANES.length - 1))]
  );
}
