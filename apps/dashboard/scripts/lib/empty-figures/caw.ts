/**
 * Caw, CawCo's crow (assets/mascot: a small round fluffy crow, a big round
 * head on a round body, a tuft, big white eyes, a long straight beak, wing
 * tips of a second colour, short legs), drawn as a figure of the bench in
 * the kit's finish: every part a turned solid shaded by the kit's light,
 * his plumage in its own dark inks (`fig-plume`), his eyes white
 * (`fig-eye`), painted far parts first. His wing tips, coral in his art,
 * take the bench's paper here: coral is the figure's one lit part.
 *
 * He stands with his feet at `at`, `size` tall from his feet to his tuft,
 * facing `facing` (radians from +x toward +y), on a flat top or gripping a
 * round bar along his side (`perch`, its radius), eyes open or shut.
 */
import type {
  Point3,
  Projection,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  iso,
  pathOf,
  solidSvg,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import type { Knot } from "../../../../../vendor/anatomy/lathe.mjs";
import {
  add3,
  dot3,
  frameAlong,
  lathe,
  mul3,
  pointOf,
  sphereOf,
  unit3,
  viewOf,
} from "../../../../../vendor/anatomy/lathe.mjs";

export interface CawPose {
  /** Where his feet stand: on the top, or on the bar's top line. */
  at: Point3;
  eyes: "open" | "shut";
  /** Radians from +x toward +y. */
  facing: number;
  /** The radius of the round bar he grips, its axis across his feet; none on a flat top. */
  perch?: number;
  /** From his feet to the top of his tuft. */
  size: number;
}

/**
 * An egg turned on its axis, `length` long and `radius` round, fuller at
 * its start for a negative `skew`: its radius and slope as functions of
 * `s`, so the kit shades it from one smooth surface, and its meridian, its
 * two ends closed just short of the poles.
 */
function egg(
  length: number,
  radius: number,
  P: Projection,
  F: ReturnType<typeof frameAlong>,
  skew = 0
) {
  const angleAt = (s: number) =>
    Math.acos(Math.min(1, Math.max(-1, 1 - (2 * s) / length)));
  const r = (s: number) => {
    const angle = angleAt(s);
    return radius * Math.sin(angle) * (1 + skew * Math.cos(angle));
  };
  const slope = (s: number) => {
    const angle = angleAt(s);
    const turn =
      radius *
      (Math.cos(angle) * (1 + skew * Math.cos(angle)) -
        skew * Math.sin(angle) ** 2);
    return (turn * 2) / (length * Math.max(Math.sin(angle), 1e-3));
  };
  const s0 = (length * (1 - Math.cos(Math.PI * 0.05))) / 2;
  const s1 = length - s0;
  const knots: Knot[] = Array.from({ length: 9 }, (_, index) => {
    const s = s0 + ((s1 - s0) * index) / 8;
    return [s, r(s), 1];
  });
  return lathe([[s0, 0], ...knots, [s1, 0]], F, P, {
    rims: "none",
    smooth: { radius: r, slope, rows: 8 },
  });
}

export function caw(P: Projection, pose: CawPose): string {
  const { at, size: H, facing } = pose;
  const fwd: Point3 = [Math.cos(facing), Math.sin(facing), 0];
  const side: Point3 = [-Math.sin(facing), Math.cos(facing), 0];
  const up: Point3 = [0, 0, 1];
  const V = viewOf(P);
  /** A point in his own frame: `a` forward, `b` to his left, `c` up, in his heights. */
  const W = (a: number, b: number, c: number): Point3 =>
    add3(add3(add3(at, mul3(fwd, a * H)), mul3(side, b * H)), mul3(up, c * H));
  const dir = (a: number, b: number, c: number): Point3 =>
    unit3(add3(add3(mul3(fwd, a), mul3(side, b)), mul3(up, c)));
  /** The side nearer the viewer: +1 his left, -1 his right. */
  const near = dot3(side, V) >= 0 ? 1 : -1;
  const plume = (paths: Parameters<typeof solidSvg>[0]) =>
    solidSvg(paths, { tone: "hi", crease: "none", className: "fig-plume" });
  /** A turned part from `from` along `toward`, its profile an egg. */
  const pod = (
    from: Point3,
    toward: Point3,
    length: number,
    radius: number,
    skew = 0
  ) => egg(length * H, radius * H, P, frameAlong(from, toward), skew);
  const flat = (point: Point3) => iso(point, P);

  const out: string[] = [];

  // His tail: three feathers fanned back and down from his rump.
  for (const spread of [-0.07, 0.07, 0]) {
    out.push(
      plume(
        pod(
          W(-0.12, spread * 0.6, 0.26),
          dir(-1, spread * 3, -0.42),
          0.34,
          0.055
        )
      )
    );
  }

  // Each wing, far one first: a long shell on his flank from the shoulder
  // down and back, over three flight feathers whose tips fan out below it.
  const wing = (hand: number) => {
    const shoulder = W(0.02, hand * 0.2, 0.5);
    const axis = dir(-0.32, hand * 0.1, -1);
    const root = add3(shoulder, mul3(axis, 0.16 * H));
    const tips = [-0.5, -0.15, 0.2].map((turn) =>
      plume(
        pod(
          root,
          dir(-0.32 - turn * 0.6, hand * 0.14, -1 + turn * 0.2),
          0.32,
          0.05
        )
      )
    );
    return [...tips, plume(pod(shoulder, axis, 0.4, 0.095, 0.25))];
  };
  out.push(...wing(-near));

  // His legs, far one first, and their toes.
  const legs = [-near, near].map((hand) => {
    const ankle = W(0.03, hand * 0.08, pose.perch ? 0.012 : 0.02);
    const leg = solidSvg(
      lathe(
        [
          [0, 0],
          [0, 0.024 * H],
          [0.16 * H, 0.02 * H],
          [0.16 * H, 0],
        ],
        frameAlong(ankle, [0, 0, 1]),
        P
      ),
      { tone: "hi", className: "fig-plume" }
    );
    const toes = [-0.45, 0, 0.45, Math.PI].map((turn) => {
      const back = turn === Math.PI;
      const heading = dir(
        Math.cos(back ? Math.PI : turn),
        Math.sin(back ? 0 : turn) + hand * 0.08,
        pose.perch ? -0.55 : -0.04
      );
      return solidSvg(
        lathe(
          [
            [0, 0],
            [0, 0.018 * H],
            [(back ? 0.07 : 0.1) * H, 0.008 * H, 1],
            [(back ? 0.075 : 0.105) * H, 0],
          ],
          frameAlong(add3(ankle, [0, 0, 0.01 * H]), heading),
          P
        ),
        { tone: "hi", className: "fig-plume" }
      );
    });
    // The hind toe first: it points away, behind the leg.
    return [toes[3], leg, toes[0], toes[1], toes[2]].join("");
  });
  out.push(...legs);

  // His body: an egg standing on its end, fuller low.
  out.push(
    plume(egg(0.56 * H, 0.27 * H, P, frameAlong(W(-0.02, 0, 0.1), up), -0.12))
  );

  out.push(...wing(near));

  // His tuft: three feathers curling up and back from the crown, the head over their roots.
  const head = W(0.05, 0, 0.66);
  const R = 0.25 * H;
  for (const [lean, swing, length] of [
    [-0.9, -0.35, 0.16],
    [-0.5, 0.3, 0.14],
    [-0.2, 0, 0.18],
  ] as const) {
    out.push(
      plume(
        pod(
          add3(head, mul3(up, R * 0.78)),
          dir(lean, swing, 1),
          length,
          0.035,
          0.3
        )
      )
    );
  }

  // His head.
  out.push(
    solidSvg(sphereOf(head, R, P, { steps: 64 }), {
      tone: "hi",
      className: "fig-plume",
    })
  );

  // His eyes: big white discs on the face, each where the head turns to the
  // viewer; open, a dark pupil looking ahead; shut, a sleepy crescent.
  /**
   * A shape on the head's surface round the direction `look`, each point
   * `[across, up]` an angle in radians from it: an eye, a pupil, a lid.
   */
  const onHead = (look: Point3, points: [number, number][], lift: number) => {
    const across = unit3([look[1], -look[0], 0]);
    const upward: Point3 = [
      across[1] * look[2] - across[2] * look[1],
      across[2] * look[0] - across[0] * look[2],
      across[0] * look[1] - across[1] * look[0],
    ];
    return pathOf(
      points.map(([u, v]) => {
        const ray = unit3(
          add3(
            mul3(look, Math.cos(Math.hypot(u, v))),
            add3(mul3(across, Math.sin(u)), mul3(upward, Math.sin(v)))
          )
        );
        return flat(add3(head, mul3(ray, R * lift)));
      }),
      true
    );
  };
  const round = (radius: number, steps = 40): [number, number][] =>
    Array.from({ length: steps }, (_, index) => {
      const t = (index / steps) * Math.PI * 2;
      return [radius * Math.cos(t), radius * Math.sin(t)];
    });
  for (const hand of [-near, near]) {
    const look = dir(0.82, hand * 0.62, 0.32);
    if (dot3(look, V) < 0.05) {
      continue;
    }
    if (pose.eyes === "open") {
      out.push(
        `<path class="fig-eye" d="${onHead(look, round(0.36), 1.004)}"/>`
      );
      out.push(
        `<path class="fig-pupil" d="${onHead(dir(0.95, hand * 0.5, 0.28), round(0.17), 1.008)}"/>`
      );
    } else {
      // Shut: a sleepy crescent, its horns up, fullest at the bottom.
      const steps = 24;
      const lower = Array.from(
        { length: steps + 1 },
        (_, index): [number, number] => {
          const t = Math.PI + (index / steps) * Math.PI;
          return [0.28 * Math.cos(t), 0.24 * Math.sin(t) + 0.02];
        }
      );
      const upper = Array.from(
        { length: steps + 1 },
        (_, index): [number, number] => {
          const t = 2 * Math.PI - (index / steps) * Math.PI;
          return [0.28 * Math.cos(t), 0.11 * Math.sin(t) + 0.02];
        }
      );
      out.push(
        `<path class="fig-eye" d="${onHead(look, [...lower, ...upper], 1.004)}"/>`
      );
    }
  }

  // His beak: a long cone from the face, pointing ahead and a little down,
  // the seam between its halves along its side.
  const beakAxis = dir(1, 0, -0.16);
  const beakRoot = add3(head, mul3(beakAxis, R * 0.93));
  const beakF = frameAlong(beakRoot, beakAxis);
  const beakLength = 0.36 * H;
  out.push(
    solidSvg(
      lathe(
        [
          [0, 0],
          [0, 0.085 * H],
          [beakLength * 0.35, 0.07 * H, 1],
          [beakLength * 0.75, 0.035 * H, 1],
          [beakLength, 0.004 * H],
          [beakLength, 0],
        ],
        beakF,
        P
      ),
      { tone: "hi", className: "fig-plume fig-beak" }
    )
  );
  const seam = Array.from({ length: 12 }, (_, index) => {
    const s = (beakLength * 0.98 * index) / 11 + beakLength * 0.02;
    const r = 0.085 * H * (1 - s / beakLength) ** 1.1;
    const toward = mul3(side, near);
    const sideAngle = Math.atan2(dot3(toward, beakF.v), dot3(toward, beakF.u));
    return flat(pointOf(beakF, s, r, sideAngle));
  });
  out.push(
    `<path class="iso-line fig-plume-line" data-tone="lo" d="${pathOf(seam)}"/>`
  );
  return out.join("");
}
