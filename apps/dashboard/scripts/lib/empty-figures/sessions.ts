/**
 * No sessions running: Caw's workstation on a desk mat, the workspace. A
 * session is an agent working through a conversation on a task, on one of
 * the person's machines. Here the machine is on: its screen holds an empty
 * conversation, the composer at its foot with a cursor blinking, the one
 * lit part, waiting for the first word. Its keyboard sits untouched in
 * front of it, and Caw dozes on his perch beside it, eyes shut: the
 * machine is ready, and no agent is at work.
 */
import type { Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  insetPlan,
  planOutline,
  sideSeam,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import type { Knot } from "../../../../../vendor/anatomy/lathe.mjs";
import { caw } from "./caw";
import { BENCH_H, camera, figure, pen } from "./draw";

const BENCH = { x: -36, y: -52, w: 72, d: 104, r: 5 };

/** The terminal: a compact desk computer, its screen on its face. */
const TERM = { x: -30, y: -2, w: 18, d: 48, r: 2 };
const TERM_FOOT = 1.6;
const TERM_TOP = 42;
const FACE = TERM.x + TERM.w;
/** The screen on the face: from `y1` (its right) to `y0`, `z0` to `z1`. */
const SCREEN = { y0: TERM.y + TERM.d - 4, y1: TERM.y + 4, z0: 12, z1: 38 };
/** The keyboard in front of it. */
const KEYS = { x: -4, y: 2, w: 15, d: 40, r: 1.4 };
const KEYS_TOP = 2.6;
/** The perch stand on the right: its post and the bar across its top. */
const PERCH = { x: 4, y: -24 };
/** The service bell at the front: ring it and Caw wakes to a task. */
const BELL = { x: 19, y: -40 };
/** Which way Caw faces on it (radians from +x toward +y): toward the terminal and the viewer; the bar runs across. */
const FACING = 1.0;
const ACROSS: Point3 = [-Math.sin(FACING), Math.cos(FACING), 0];
const BAR = { z: 16, r: 1.6, half: 12 };
const CAW_H = 40;

const VIEW = camera(
  [
    ...boxCorners(BENCH, -BENCH_H - 3, 0),
    ...boxCorners(TERM, 0, TERM_TOP),
    [PERCH.x, PERCH.y, BAR.z + BAR.r + CAW_H],
  ],
  32
);
const { P } = VIEW;
const {
  axis,
  turn,
  puck,
  ribs,
  arc,
  bench,
  housing,
  S,
  L,
  D,
  front,
  frontRect,
  frontRing,
  sideRect,
  halo,
  screwTop,
  screwFront,
} = pen(P);

function terminal() {
  const out = [
    housing(TERM, {
      feet: 4,
      foot: TERM_FOOT,
      top: TERM_TOP,
      steps: 4,
      seam: 3,
    }),
  ];
  // The bezel round the screen, the glass in it.
  out.push(
    L(
      frontRect(
        FACE,
        SCREEN.y0 + 1.6,
        SCREEN.y1 - 1.6,
        SCREEN.z0 - 1.6,
        SCREEN.z1 + 1.6,
        1.4
      ),
      "lo"
    )
  );
  out.push(
    `<path class="fig-screen" d="${frontRect(FACE, SCREEN.y0, SCREEN.y1, SCREEN.z0, SCREEN.z1, 0.8)}"/>`
  );
  out.push(
    L(frontRect(FACE, SCREEN.y0, SCREEN.y1, SCREEN.z0, SCREEN.z1, 0.8), "mid")
  );
  // On it, the conversation: its title rule edge to edge under three window
  // dots, an empty transcript, and the composer at its foot with the prompt
  // and the cursor.
  const head = SCREEN.z1 - 3;
  out.push(
    L(
      front(FACE, [
        [SCREEN.y0, head],
        [SCREEN.y1, head],
      ]),
      "faint"
    )
  );
  out.push(
    D(
      [0, 1, 2].map((index): Point3 => [
        FACE,
        SCREEN.y0 - 2.2 - index * 1.8,
        head + 1.5,
      ]),
      0.4,
      "lo"
    )
  );
  const composer = {
    y0: SCREEN.y0 - 3,
    y1: SCREEN.y1 + 3,
    z0: SCREEN.z0 + 2.4,
    z1: SCREEN.z0 + 7.4,
  };
  out.push(
    L(
      frontRect(FACE, composer.y0, composer.y1, composer.z0, composer.z1, 1.2),
      "lo"
    )
  );
  const mid = (composer.z0 + composer.z1) / 2;
  out.push(
    L(
      front(FACE, [
        [composer.y0 - 2.2, mid + 1.1],
        [composer.y0 - 3.4, mid],
        [composer.y0 - 2.2, mid - 1.1],
      ]),
      "lo",
      true
    )
  );
  // The cursor, in the face's own plane so it blinks where it stands.
  out.push(
    `<g class="fig-blink loops"><path class="fig-glow" d="${frontRect(FACE + 0.05, composer.y0 - 4.6, composer.y0 - 7.4, mid - 2.2, mid + 2.2, 0.6)}"/><path class="fig-lens" d="${frontRect(FACE + 0.1, composer.y0 - 5.2, composer.y0 - 6.8, mid - 1.5, mid + 1.5, 0.2)}"/></g>`
  );
  // Under the screen: the badge plate and the power lamp, lit steady.
  out.push(L(frontRect(FACE, TERM.y + 30, TERM.y + 22, 4.6, 8, 0.6), "lo"));
  out.push(
    screwFront(FACE, TERM.y + 31.4, 6.3, 0.5),
    screwFront(FACE, TERM.y + 20.6, 6.3, 0.5)
  );
  out.push(L(frontRing(FACE, TERM.y + 7, 6.3, 1.2), "mid"));
  out.push(L(frontRing(FACE, TERM.y + 7, 6.3, 0.5), "lo"));
  // On the side: the vents high at the back, two ports and the power inlet.
  const side = TERM.y + TERM.d;
  for (let z = 24; z <= 37; z += 2.6) {
    out.push(L(sideRect(side, TERM.x + 3, TERM.x + 12, z, z + 1.2, 0.6), "lo"));
  }
  for (const x of [TERM.x + 4, TERM.x + 7.4]) {
    out.push(L(sideRect(side, x, x + 2.2, 7, 8.2, 0.3), "mid"));
  }
  out.push(L(sideRect(side, TERM.x + 3.6, TERM.x + 10, 11.4, 15.4, 1), "lo"));
  // On top: the handle slot and two screws.
  out.push(
    L(
      planOutline(
        { x: TERM.x + 4, y: TERM.y + 14, w: 4, d: 24, r: 1.6 },
        TERM_TOP,
        P,
        4
      ),
      "lo"
    )
  );
  out.push(
    screwTop([FACE - 3, TERM.y + 4], TERM_TOP, 0.7),
    screwTop([FACE - 3, side - 4], TERM_TOP, 0.7)
  );
  return out.join("");
}

function keyboard() {
  const out = [halo(insetPlan(KEYS, 1.5), 0, 0.4)];
  out.push(
    S(slabOf(KEYS, 0, KEYS_TOP, P, 4, 0.5), {
      tone: "mid",
      inner: L(sideSeam(KEYS, 0.8, P, 4), "faint"),
    })
  );
  const well = insetPlan(KEYS, 1.6);
  out.push(L(planOutline(well, KEYS_TOP, P, 3), "lo"));
  const rows = 4;
  const pitch = (well.w - 1) / (rows + 1);
  for (let row = 0; row < rows; row += 1) {
    const count = 15;
    const keyPitch = (well.d - 1) / count;
    for (let key = 0; key < count; key += 1) {
      out.push(
        L(
          planOutline(
            {
              x: well.x + 0.5 + row * pitch,
              y: well.y + 0.5 + key * keyPitch + (row % 2) * 0.6,
              w: pitch - 0.6,
              d: keyPitch - 0.6,
              r: 0.3,
            },
            KEYS_TOP,
            P,
            2
          ),
          "faint"
        )
      );
    }
  }
  // The space bar on the front row.
  out.push(
    L(
      planOutline(
        {
          x: well.x + 0.5 + rows * pitch,
          y: well.y + 12,
          w: pitch - 0.6,
          d: well.d - 24,
          r: 0.4,
        },
        KEYS_TOP,
        P,
        3
      ),
      "lo"
    )
  );
  return out.join("");
}

/** The perch stand: a weighted turned base, a post, a seed cup, the bar across its top. */
function perch() {
  const out: string[] = [];
  const foot: Point3 = [PERCH.x, PERCH.y, 0];
  const F = axis(foot, [0, 0, 1]);
  out.push(halo({ x: PERCH.x - 9, y: PERCH.y - 9, w: 18, d: 18, r: 9 }, 0, 1));
  out.push(
    S(
      turn(
        [
          [0, 0],
          [0, 9],
          [1.6, 9],
          [2.2, 8.2],
          [3.2, 6],
          [3.6, 5.2],
          [3.6, 0],
        ],
        F
      ),
      { tone: "mid" }
    )
  );
  out.push(L(ribs(F, 0.2, 1.4, 9, 48), "faint"));
  // The post, a collar halfway, and its cap under the bar.
  out.push(S(puck(3.6, BAR.z - 2.6, 1.3, F), { tone: "mid" }));
  out.push(S(puck(8, 10, 2.2, F, { bevel: 0.3 }), { tone: "mid" }));
  out.push(L(arc(F, 9, 2.2), "faint"));
  out.push(
    S(
      turn(
        [
          [BAR.z - 3.2, 0],
          [BAR.z - 3.2, 1.6],
          [BAR.z - 1.6, 2.4, 1],
          [BAR.z - 0.2, 2.4],
          [BAR.z - 0.2, 0],
        ],
        F
      ),
      { tone: "mid" }
    )
  );
  // The bar across, along y, its turned finials at both ends.
  const barF = axis(
    [
      PERCH.x - ACROSS[0] * BAR.half,
      PERCH.y - ACROSS[1] * BAR.half,
      BAR.z + BAR.r - 0.6,
    ],
    ACROSS
  );
  out.push(S(puck(0, BAR.half * 2, BAR.r, barF), { tone: "mid" }));
  const end = BAR.half * 2;
  const finials: Knot[][] = [
    [
      [-2.6, 0],
      [-2.2, 1.2, 1],
      [-1.2, 2, 1],
      [0, 2],
      [0, 0],
    ],
    [
      [end, 0],
      [end, 2],
      [end + 1.2, 2, 1],
      [end + 2.2, 1.2, 1],
      [end + 2.6, 0],
    ],
  ];
  for (const knots of finials) {
    out.push(S(turn(knots, barF), { tone: "mid" }));
  }
  return out.join("");
}

/**
 * The service bell: a turned base, the dome over it and the plunger on its
 * crown. Ringing it is how the person calls an agent to a task.
 */
function bell() {
  const out: string[] = [];
  const F = axis([BELL.x, BELL.y, 0], [0, 0, 1]);
  out.push(halo({ x: BELL.x - 6, y: BELL.y - 6, w: 12, d: 12, r: 6 }, 0, 0.6));
  out.push(
    S(
      turn(
        [
          [0, 0],
          [0, 6],
          [1.4, 6],
          [1.9, 5.5],
          [2.4, 5.2],
          [2.4, 0],
        ],
        F
      ),
      { tone: "mid" }
    )
  );
  out.push(L(ribs(F, 0.2, 1.2, 6, 40), "faint"));
  // The dome: a quarter round from its rim up to the crown.
  const DOME = 4.6;
  const dome: Knot[] = [
    [2.4, 0],
    [2.4, DOME],
  ];
  for (let index = 1; index <= 10; index += 1) {
    const angle = (index / 10) * (Math.PI / 2) * 0.92;
    dome.push([2.4 + DOME * Math.sin(angle) * 0.82, DOME * Math.cos(angle), 1]);
  }
  const crown = 2.4 + DOME * Math.sin((Math.PI / 2) * 0.92) * 0.82;
  dome.push([crown, 0]);
  out.push(S(turn(dome, F), { tone: "hi" }));
  // The plunger: its stem, and the button on top.
  out.push(S(puck(crown - 0.2, crown + 1.4, 0.5, F), { tone: "mid" }));
  out.push(
    S(
      turn(
        [
          [crown + 1.4, 0],
          [crown + 1.4, 1.5],
          [crown + 2, 1.5, 1],
          [crown + 2.4, 1.1, 1],
          [crown + 2.6, 0],
        ],
        F
      ),
      { tone: "mid" }
    )
  );
  return out.join("");
}

export function sessions() {
  return figure(
    VIEW,
    "Caw's desk: a terminal whose screen shows an empty conversation, its cursor blinking in the composer, the keyboard untouched in front of it, and Caw asleep on his perch beside it. No agent is at work.",
    [
      bench(BENCH, true),
      terminal(),
      perch(),
      caw(P, {
        at: [PERCH.x, PERCH.y, BAR.z + BAR.r * 2 - 0.6],
        size: CAW_H,
        facing: FACING,
        eyes: "shut",
        perch: BAR.r,
      }),
      keyboard(),
      bell(),
    ]
  );
}
