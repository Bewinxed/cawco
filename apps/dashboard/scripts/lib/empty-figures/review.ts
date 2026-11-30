/**
 * No tasks in review: an in-tray on a platform scale. A task lands in the
 * tray once its checks pass, and the scale weighs what waits there. The
 * tray is empty, so the needle, the one lit part, swings in when the panel
 * shows and comes to rest on zero.
 */
import type { Plane } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  cylinder,
  insetPlan,
  knurl,
  lineOnTop,
  planOutline,
  ring,
  sideArc,
  sideMatrix,
  sideRing,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { BENCH_H, camera, figure, pen } from "./draw";

const BENCH = { x: -34, y: -50, w: 78, d: 96, r: 5 };
const BODY = { x: -24, y: -34, w: 50, d: 66, r: 5 };
const FOOT_H = 3.5;
const BODY_Z = FOOT_H;
const BODY_TOP = 28;
const FRONT = BODY.x + BODY.w;
const COLUMN = { z0: BODY_TOP, z1: 40, r: 6 };
const PAN = { x: -28, y: -38, w: 58, d: 74, r: 3 };
const PAN_TOP = COLUMN.z1 + 3;
const TRAY = { x: -25, y: -33, w: 52, d: 64, r: 1.6 };
const FLOOR_TOP = PAN_TOP + 1.4;
const WALL = 1.8;
const WALL_H = 10;
const LIP_H = 5.5;
/** The dial on the body's face: its centre, radius and sweep. */
const DIAL = { y: 7, z: (BODY_Z + BODY_TOP) / 2, r: 9.6 };
const SWEEP = (300 * Math.PI) / 180;
const DIVISIONS = 50;

const VIEW = camera(
  [
    ...boxCorners(BENCH, -BENCH_H - 3, 0),
    ...boxCorners(TRAY, 0, FLOOR_TOP + WALL_H),
  ],
  32
);
const { P } = VIEW;
const {
  bench,
  housing,
  S,
  L,
  D,
  front,
  frontRect,
  frontDisc,
  sideRect,
  halo,
  screwFront,
} = pen(P);

function body() {
  const out = [
    housing(BODY, { feet: 6, foot: FOOT_H, top: BODY_TOP, steps: 6, seam: 3 }),
  ];
  out.push(L(planOutline(insetPlan(BODY, 3), BODY_TOP, P, 6), "faint"));
  // The level vial: a ring with its bubble centred.
  out.push(
    L(ring(FRONT - 7, BODY.y + BODY.d - 8, 2.6, BODY_TOP, P, 28), "mid")
  );
  out.push(L(ring(FRONT - 7, BODY.y + BODY.d - 8, 1, BODY_TOP, P, 16), "lo"));
  out.push(D([[FRONT - 7, BODY.y + BODY.d - 8, BODY_TOP]], 0.4, "mid"));
  // The tare knob, knurled, its pointer at rest.
  const knob: Plane = [FRONT - 8, BODY.y + 9];
  out.push(
    S(cylinder(knob[0], knob[1], 3.8, BODY_TOP, 1, P, 28), { tone: "mid" })
  );
  out.push(
    S(cylinder(knob[0], knob[1], 3, BODY_TOP + 1, 3.4, P, 28), { tone: "mid" })
  );
  out.push(
    L(knurl(knob[0], knob[1], 3, BODY_TOP + 1, BODY_TOP + 4.4, 26, P), "lo")
  );
  out.push(
    L(
      lineOnTop(
        [knob[0] - 1.6, knob[1]],
        [knob[0] + 2.4, knob[1]],
        BODY_TOP + 4.4,
        P
      ),
      "hi"
    )
  );
  // A hand grip let into the side, and the two screws of its cover.
  const side = BODY.y + BODY.d;
  out.push(L(sideRect(side, -14, 12, BODY_Z + 10, BODY_Z + 15, 2.5), "mid"));
  out.push(
    L(sideRect(side, -12.6, 10.6, BODY_Z + 11.4, BODY_Z + 13.6, 1.1), "faint")
  );
  out.push(
    D(
      [
        [-18, side, BODY_Z + 12.5],
        [16, side, BODY_Z + 12.5],
      ],
      0.42,
      "mid"
    )
  );
  // The name plate on the face, its rule lines standing for the print.
  const face = FRONT;
  out.push(L(frontRect(face, -12, -28, BODY_Z + 8, BODY_TOP - 6, 0.8), "lo"));
  out.push(
    screwFront(face, -14, BODY_TOP - 8.5, 0.6),
    screwFront(face, -26, BODY_TOP - 8.5, 0.6)
  );
  out.push(
    L(
      front(face, [
        [-15.5, BODY_Z + 12.5],
        [-24.5, BODY_Z + 12.5],
      ]),
      "lo",
      true
    )
  );
  out.push(
    L(
      front(face, [
        [-15.5, BODY_Z + 10.5],
        [-21.5, BODY_Z + 10.5],
      ]),
      "lo",
      true
    )
  );
  return out.join("");
}

/** The dial's tick at fraction `t` of the sweep, `from` and `to` in from the rim. */
function tick(t: number, from: number, to: number, x: number) {
  const angle = t * SWEEP;
  const point = (r: number): [number, number] => [
    DIAL.y - r * Math.sin(angle),
    DIAL.z + r * Math.cos(angle),
  ];
  return front(x, [point(DIAL.r - from), point(DIAL.r - to)]);
}

function dial() {
  const out: string[] = [];
  const glass = FRONT + 1.6;
  out.push(
    S(frontDisc(FRONT, FRONT + 1.2, DIAL.y, DIAL.z, DIAL.r + 1.4), {
      tone: "mid",
      crease: "none",
    })
  );
  out.push(
    S(frontDisc(FRONT + 1.2, glass, DIAL.y, DIAL.z, DIAL.r + 0.4), {
      tone: "lo",
      crease: "none",
    })
  );
  const minor: string[] = [];
  const major: string[] = [];
  for (let index = 1; index <= DIVISIONS; index += 1) {
    if (index % 10 === 0) {
      major.push(tick(index / DIVISIONS, 0.6, 2.8, glass));
    } else {
      minor.push(
        tick(index / DIVISIONS, 0.6, index % 5 === 0 ? 2.1 : 1.5, glass)
      );
    }
  }
  out.push(
    `<path class="iso-line" data-tone="faint" d="${sideRing([glass, DIAL.y, DIAL.z], DIAL.r - 0.6, "x", P, 64)}"/>`
  );
  out.push(L(minor.join(""), "lo"), L(major.join(""), "mid"));
  out.push(L(tick(0, 0.6, 3.4, glass), "hi"));
  // The needle in the dial's own plane, at zero; the hub over its root.
  const plane = sideMatrix([glass, DIAL.y], DIAL.z, P, "right");
  out.push(
    `<g transform="${plane}"><g class="fig-needle"><path class="iso-line fig-lit-line" data-free="" d="M0 2.4L0 ${-(DIAL.r - 1.4)}"/><path class="fig-lens" d="M1.1 0A1.1 1.1 0 1 1 -1.1 0A1.1 1.1 0 1 1 1.1 0Z"/></g></g>`
  );
  return out.join("");
}

function column() {
  const out: string[] = [];
  out.push(
    S(cylinder(0, 0, COLUMN.r + 1.2, COLUMN.z0, 1.4, P, 36), { tone: "mid" })
  );
  // The bellows boot over the spring: its pleats ring the visible side.
  out.push(
    S(
      cylinder(
        0,
        0,
        COLUMN.r - 0.8,
        COLUMN.z0 + 1.4,
        COLUMN.z1 - COLUMN.z0 - 2.8,
        P,
        36
      ),
      {
        tone: "mid",
        crease: "none",
        inner: L(
          [31.5, 33, 34.5, 36, 37.5]
            .map((z) => sideArc(0, 0, COLUMN.r - 0.8, z, P, 24))
            .join(""),
          "faint"
        ),
      }
    )
  );
  out.push(
    S(cylinder(0, 0, COLUMN.r + 0.6, COLUMN.z1 - 1.4, 1.4, P, 36), {
      tone: "mid",
    })
  );
  out.push(
    S(cylinder(0, 0, 3, COLUMN.z1, PAN_TOP - 2.2 - COLUMN.z1, P, 24), {
      tone: "mid",
    })
  );
  return out.join("");
}

function pan() {
  const out = [halo(insetPlan(PAN, 6), PAN_TOP - 2.2, 0.1)];
  out.push(S(slabOf(PAN, PAN_TOP - 2.2, 2.2, P, 6, 0.6), { tone: "mid" }));
  return out.join("");
}

function tray() {
  const out: string[] = [];
  const z = PAN_TOP;
  out.push(
    S(slabOf(TRAY, z, FLOOR_TOP - z, P, 4, 0.4), { tone: "hi", crease: "lo" })
  );
  // The floor's ribs, and the rubber pads a task's sheets would rest on.
  for (const y of [-20, -8, 4, 16]) {
    out.push(
      L(
        planOutline(
          { x: TRAY.x + 7, y: y - 0.7, w: TRAY.w - 14, d: 1.4, r: 0.7 },
          FLOOR_TOP,
          P,
          3
        ),
        "faint"
      )
    );
  }
  const back = { x: TRAY.x, y: TRAY.y, w: WALL, d: TRAY.d, r: 0.4 };
  const right = {
    x: TRAY.x + WALL,
    y: TRAY.y,
    w: TRAY.w - WALL * 2,
    d: WALL,
    r: 0.3,
  };
  const left = {
    x: TRAY.x + WALL,
    y: TRAY.y + TRAY.d - WALL,
    w: TRAY.w - WALL * 2,
    d: WALL,
    r: 0.3,
  };
  for (const wall of [back, right, left]) {
    out.push(
      S(slabOf(wall, FLOOR_TOP, WALL_H, P, 2, 0.3), {
        tone: "hi",
        crease: "lo",
      })
    );
  }
  // The low front, open in the middle where a hand takes a sheet out.
  const lipX = TRAY.x + TRAY.w - WALL;
  for (const [y0, y1] of [
    [TRAY.y + TRAY.d, 7],
    [-7, TRAY.y],
  ] as const) {
    out.push(
      S(
        slabOf(
          { x: lipX, y: y1, w: WALL, d: y0 - y1, r: 0.4 },
          FLOOR_TOP,
          LIP_H,
          P,
          2,
          0.3
        ),
        { tone: "hi", crease: "lo" }
      )
    );
  }
  // Its label holder: a card in a frame, two rivets.
  const face = lipX + WALL;
  out.push(
    L(frontRect(face, 26, 12, FLOOR_TOP + 1, FLOOR_TOP + LIP_H - 1, 0.4), "lo")
  );
  // The card's one printed mark: a tick, for the checks a task passes to land here.
  out.push(
    L(
      front(face, [
        [23.4, FLOOR_TOP + 2.7],
        [22.2, FLOOR_TOP + 1.8],
        [20, FLOOR_TOP + 3.8],
      ]),
      "mid",
      true
    )
  );
  out.push(
    L(
      front(face, [
        [18.6, FLOOR_TOP + 2.8],
        [14, FLOOR_TOP + 2.8],
      ]),
      "faint",
      true
    )
  );
  out.push(
    D(
      [
        [face, 27.4, FLOOR_TOP + LIP_H / 2],
        [face, 10.6, FLOOR_TOP + LIP_H / 2],
      ],
      0.4,
      "mid"
    )
  );
  // Corner rivets on the walls' tops.
  out.push(
    D(
      [
        [TRAY.x + WALL / 2, TRAY.y + 2, FLOOR_TOP + WALL_H],
        [TRAY.x + WALL / 2, TRAY.y + TRAY.d - 2, FLOOR_TOP + WALL_H],
        [TRAY.x + TRAY.w - 4, TRAY.y + WALL / 2, FLOOR_TOP + WALL_H],
        [TRAY.x + TRAY.w - 4, TRAY.y + TRAY.d - WALL / 2, FLOOR_TOP + WALL_H],
      ],
      0.4,
      "mid"
    )
  );
  return out.join("");
}

export function review() {
  return figure(
    VIEW,
    "An in-tray on a platform scale. Tasks land in the tray once their checks pass; it is empty, and the scale's needle rests on zero.",
    [bench(BENCH, true), body(), dial(), column(), pan(), tray()]
  );
}
