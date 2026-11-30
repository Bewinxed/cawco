/**
 * No tasks in review: a review desk. A task an agent finished comes down
 * the chute at the back once it has passed the gauge that stands over it
 * (its checks), and lands on the light table, between four corner guides,
 * for the person to look at under the loupe and accept or send back with
 * one of the two stamps in the rack. The signal flag on the chute's side
 * stands up while a result waits; nothing waits, so it lies down, the one
 * lit part, settling as the panel shows. Caw stands beside the empty glass.
 */
import type { Plan, Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  corners,
  insetPlan,
  planOutline,
  sideMatrix,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { caw } from "./caw";
import { BENCH_H, camera, figure, pen } from "./draw";

const BENCH = { x: -44, y: -52, w: 80, d: 104, r: 5 };
/** The light table, its glass on top. */
const TABLE = { x: -24, y: -12, w: 38, d: 54, r: 2 };
const TABLE_FOOT = 1.4;
const TABLE_TOP = 12;
const GLASS = insetPlan(TABLE, 3);
/** Where a result lands on the glass: a sheet's place, between its guides. */
const SHEET = { x: -17, y: -2, w: 24, d: 34, r: 0 };
/** The chute down from the gauge onto the table's back edge, across y from `y0` to `y1`. */
const CHUTE = {
  x0: -41,
  z0: 26,
  x1: -21,
  z1: TABLE_TOP + 0.6,
  y0: 2,
  y1: 26,
  wall: 3,
  t: 1,
};
/** The gauge over the chute's top: its posts' x, and its beam's height. */
const GAUGE = { x: -37, z: 35 };
/** The flag's pivot on the chute's near rail, and how long its arm is. */
const FLAG = { x: -27, arm: 11 };
const CAW_H = 34;
const CAW_AT: Point3 = [10, -33, 0];
/** The stamp rack in front of the table, on the left. */
const RACK = { x: 18, y: -6, w: 8, d: 20, r: 1.2 };

const VIEW = camera(
  [
    ...boxCorners(BENCH, -BENCH_H - 3, 0),
    [GAUGE.x, CHUTE.y1 + 3, GAUGE.z + 3],
    [GAUGE.x, CHUTE.y0 - 3, GAUGE.z + 3],
    [CAW_AT[0], CAW_AT[1], CAW_H],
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
  box,
  S,
  L,
  D,
  at,
  frontRect,
  sideRect,
  halo,
  screwTop,
  screwFront,
} = pen(P);

const FACE = TABLE.x + TABLE.w;

/** The chute's floor at `x`: its height there. */
const floorAt = (x: number) =>
  CHUTE.z0 + ((x - CHUTE.x0) / (CHUTE.x1 - CHUTE.x0)) * (CHUTE.z1 - CHUTE.z0);

function table() {
  const out = [
    housing(TABLE, {
      feet: 4,
      foot: TABLE_FOOT,
      top: TABLE_TOP,
      steps: 4,
      seam: 2.6,
    }),
  ];
  // The glass, let into the top in its frame, lit from under: its paper.
  out.push(
    `<path class="fig-paper" d="${planOutline(GLASS, TABLE_TOP, P, 3)}"/>`
  );
  out.push(L(planOutline(GLASS, TABLE_TOP, P, 3), "mid"));
  out.push(L(planOutline(insetPlan(GLASS, 1), TABLE_TOP, P, 3), "faint"));
  for (const corner of corners(TABLE, 1.5)) {
    out.push(screwTop(corner, TABLE_TOP, 0.6));
  }
  // The four corner guides where a result lands: each an L of two low
  // strips standing on the glass.
  const { x, y, w, d } = SHEET;
  const arm = 4.4;
  const strip = 0.9;
  for (const [cx, cy, sx, sy] of [
    [x, y, 1, 1],
    [x, y + d, 1, -1],
    [x + w, y, -1, 1],
    [x + w, y + d, -1, -1],
  ] as const) {
    const along = {
      x: sx > 0 ? cx - strip : cx - arm,
      y: sy > 0 ? cy - strip : cy,
      w: arm + strip,
      d: strip,
      r: 0.2,
    };
    const across = {
      x: sx > 0 ? cx - strip : cx,
      y: sy > 0 ? cy : cy - arm,
      w: strip,
      d: arm,
      r: 0.2,
    };
    out.push(S(slabOf(across, TABLE_TOP, 0.5, P, 1), { tone: "lo" }));
    out.push(S(slabOf(along, TABLE_TOP, 0.5, P, 1), { tone: "lo" }));
  }
  // The table's face: the lamp switch, a vent row, the badge plate.
  out.push(L(frontRect(FACE, -1, -7, 4, 9, 0.6), "mid"));
  out.push(L(frontRect(FACE, -3, -5, 5.2, 7.8, 0.4), "lo"));
  for (let vent = 38; vent >= 21; vent -= 2.4) {
    out.push(L(frontRect(FACE, vent, vent - 1.1, 4, 9.4, 0.5), "lo"));
  }
  out.push(L(frontRect(FACE, 16, 3, 4.4, 9, 0.6), "lo"));
  out.push(screwFront(FACE, 14.6, 6.7, 0.45), screwFront(FACE, 4.4, 6.7, 0.45));
  // Its side: the mains inlet.
  const side = TABLE.y + TABLE.d;
  out.push(L(sideRect(side, TABLE.x + 4, TABLE.x + 10, 4, 8.6, 0.8), "mid"));
  return out.join("");
}

/** The loupe on the glass's front corner: a ring foot, its barrel, a knurled grip, its lens. */
function loupe() {
  const out: string[] = [];
  const [x, y] = [GLASS.x + GLASS.w - 5, GLASS.y + 5];
  const F = axis([x, y, TABLE_TOP], [0, 0, 1]);
  out.push(
    halo({ x: x - 3.6, y: y - 3.6, w: 7.2, d: 7.2, r: 3.6 }, TABLE_TOP, 0.4)
  );
  out.push(
    S(
      turn(
        [
          [0, 2.6],
          [0, 3.6],
          [1.2, 3.6],
          [1.6, 3.2],
          [3, 2.8],
          [3, 2.6],
        ],
        F,
        { hole: 2.6 }
      ),
      { tone: "mid" }
    )
  );
  out.push(S(puck(3, 4.6, 3.2, F), { tone: "mid" }));
  out.push(L(ribs(F, 3.2, 4.4, 3.2, 36), "lo"));
  out.push(
    `<path class="fig-glass" d="${planOutline({ x: x - 2.4, y: y - 2.4, w: 4.8, d: 4.8, r: 2.4 }, 4.6 + TABLE_TOP, P, 12)}"/>`
  );
  out.push(
    L(
      planOutline(
        { x: x - 2.4, y: y - 2.4, w: 4.8, d: 4.8, r: 2.4 },
        4.6 + TABLE_TOP,
        P,
        12
      ),
      "mid"
    )
  );
  return out.join("");
}

/** The chute: its floor, its two rails, the post under its top. */
function chute(part: "back" | "front") {
  const out: string[] = [];
  const top: Point3 = [CHUTE.x0, CHUTE.y0, CHUTE.z0 - CHUTE.t];
  const along: Point3 = [CHUTE.x1 - CHUTE.x0, 0, CHUTE.z1 - CHUTE.z0];
  const thick: Point3 = [0, 0, CHUTE.t];
  if (part === "back") {
    // The post under its top end, on its foot.
    out.push(
      S(
        slabOf(
          {
            x: CHUTE.x0 - 1,
            y: (CHUTE.y0 + CHUTE.y1) / 2 - 4,
            w: 6,
            d: 8,
            r: 1,
          },
          0,
          1.2,
          P,
          3
        ),
        { tone: "lo" }
      )
    );
    out.push(
      S(
        slabOf(
          {
            x: CHUTE.x0 + 0.5,
            y: (CHUTE.y0 + CHUTE.y1) / 2 - 1.5,
            w: 3,
            d: 3,
            r: 0.5,
          },
          1.2,
          floorAt(CHUTE.x0 + 2) - CHUTE.t - 1.2,
          P,
          2
        ),
        { tone: "mid" }
      )
    );
    // The far rail, then the floor.
    out.push(
      S(
        box(
          [CHUTE.x0, CHUTE.y0 - 1, CHUTE.z0 - CHUTE.t],
          along,
          [0, 1, 0],
          [0, 0, CHUTE.wall + CHUTE.t]
        ),
        { tone: "mid" }
      )
    );
    out.push(
      S(box(top, along, [0, CHUTE.y1 - CHUTE.y0, 0], thick), { tone: "mid" })
    );
    // The floor's runners, edge to edge along it.
    for (const y of [CHUTE.y0 + 6, CHUTE.y0 + 12, CHUTE.y0 + 18]) {
      out.push(
        L(
          `M${at([CHUTE.x0, y, CHUTE.z0]).join(" ")}L${at([CHUTE.x1, y, CHUTE.z1]).join(" ")}`,
          "faint"
        )
      );
    }
    return out.join("");
  }
  // The near rail, and on its face the flag.
  const rail = CHUTE.y1;
  out.push(
    S(
      box(
        [CHUTE.x0, rail, CHUTE.z0 - CHUTE.t],
        along,
        [0, 1, 0],
        [0, 0, CHUTE.wall + CHUTE.t]
      ),
      { tone: "mid" }
    )
  );
  const pivotZ = floorAt(FLAG.x) + CHUTE.wall / 2;
  out.push(
    D(
      [
        [CHUTE.x0 + 2, rail + 1, floorAt(CHUTE.x0 + 2) + CHUTE.wall / 2],
        [CHUTE.x1 - 2, rail + 1, floorAt(CHUTE.x1 - 2) + CHUTE.wall / 2],
      ],
      0.42,
      "mid"
    )
  );
  // The flag: its arm lying back along the rail, the coral plate at its end,
  // drawn in the rail's own face so it turns there; the pivot over its root.
  const plane = sideMatrix([FLAG.x, rail + 1.3], pivotZ, P, "left");
  const slope = Math.atan2(CHUTE.z0 - CHUTE.z1, CHUTE.x1 - CHUTE.x0);
  const lie = (slope * 180) / Math.PI;
  out.push(
    `<g transform="${plane}"><g class="fig-flag" style="rotate:${lie.toFixed(2)}deg"><g class="fig-flag-arm"><path class="iso-line fig-lit-line" d="M0 0L${-FLAG.arm} 0"/><path class="fig-lens" d="M${-FLAG.arm} -0.4L${-FLAG.arm + 5} -0.4L${-FLAG.arm + 5} -3.6L${-FLAG.arm} -3.6Z"/></g></g><path class="fig-lens" d="M0.9 0A0.9 0.9 0 1 1 -0.9 0A0.9 0.9 0 1 1 0.9 0Z"/></g>`
  );
  return out.join("");
}

/** The gauge over the chute's top: two posts, the beam, the plate with its go and no-go jaws. */
function gauge(part: "back" | "front") {
  const out: string[] = [];
  const post = (y: number) =>
    S(
      slabOf(
        { x: GAUGE.x - 1.5, y, w: 3, d: 3, r: 0.4 },
        0,
        GAUGE.z,
        P,
        2,
        0.3
      ),
      { tone: "mid" }
    );
  if (part === "back") {
    out.push(post(CHUTE.y0 - 4.5));
    // The beam across, and the plate hung under it.
    out.push(
      S(
        slabOf(
          {
            x: GAUGE.x - 2,
            y: CHUTE.y0 - 5,
            w: 4,
            d: CHUTE.y1 - CHUTE.y0 + 10,
            r: 0.6,
          },
          GAUGE.z,
          2.4,
          P,
          2,
          0.3
        ),
        { tone: "mid" }
      )
    );
    return out.join("");
  }
  out.push(post(CHUTE.y1 + 1.5));
  const plate: Plan = {
    x: GAUGE.x - 0.6,
    y: CHUTE.y0 + 1,
    w: 1.2,
    d: CHUTE.y1 - CHUTE.y0 - 2,
    r: 0.2,
  };
  const bottom = floorAt(GAUGE.x) + 4.6;
  out.push(S(slabOf(plate, bottom, GAUGE.z - bottom, P, 2), { tone: "mid" }));
  // Its two jaws on its face, the wider go and the narrower no-go, and their screws.
  const face = plate.x + plate.w;
  out.push(
    L(
      frontRect(
        face,
        CHUTE.y1 - 3,
        CHUTE.y1 - 11,
        bottom + 1.6,
        GAUGE.z - 1.6,
        0.6
      ),
      "lo"
    )
  );
  out.push(
    L(
      frontRect(
        face,
        CHUTE.y0 + 10,
        CHUTE.y0 + 4,
        bottom + 1.6,
        GAUGE.z - 3.6,
        0.6
      ),
      "lo"
    )
  );
  out.push(
    screwFront(face, CHUTE.y0 + 13.5, GAUGE.z - 2, 0.45),
    screwFront(face, CHUTE.y1 - 13.5, GAUGE.z - 2, 0.45)
  );
  return out.join("");
}

/** The stamp rack: its block, the ink pad's tin in front, two stamps standing in it. */
function rack() {
  const out = [halo(insetPlan(RACK, 1), 0, 0.4)];
  out.push(S(slabOf(RACK, 0, 3, P, 3, 0.4), { tone: "mid" }));
  out.push(L(planOutline(insetPlan(RACK, 1), 3, P, 3), "faint"));
  for (const y of [RACK.y + 6, RACK.y + RACK.d - 6]) {
    const F = axis([RACK.x + RACK.w / 2, y, 3], [0, 0, 1]);
    out.push(
      S(
        slabOf(
          { x: RACK.x + 1.5, y: y - 3, w: RACK.w - 3, d: 6, r: 0.4 },
          3,
          2.4,
          P,
          2
        ),
        { tone: "lo" }
      )
    );
    out.push(S(puck(2.4, 5.4, 0.9, F), { tone: "mid" }));
    out.push(
      S(
        turn(
          [
            [5, 0],
            [5, 1.6],
            [6, 2.4, 1],
            [7.4, 2.6, 1],
            [8.6, 2, 1],
            [9.2, 0],
          ],
          F
        ),
        { tone: "hi" }
      )
    );
    out.push(L(arc(F, 5.8, 2.24, { slope: 0.8 }), "faint"));
  }
  // The ink pad in its tin, beside the rack.
  const pad = { x: RACK.x, y: RACK.y - 11, w: 8, d: 8, r: 1 };
  out.push(S(slabOf(pad, 0, 1.8, P, 3, 0.3), { tone: "mid" }));
  out.push(L(planOutline(insetPlan(pad, 1), 1.8, P, 3), "lo"));
  return out.join("");
}

export function review() {
  return figure(
    VIEW,
    "A review desk: a chute brings each finished task through its checks onto a light table, to be looked at under a loupe and stamped accepted or sent back. The glass is empty, the chute's flag lies down, and Caw stands beside the table, waiting.",
    [
      bench(BENCH, true),
      gauge("back"),
      chute("back"),
      gauge("front"),
      table(),
      chute("front"),
      loupe(),
      rack(),
      caw(P, { at: CAW_AT, size: CAW_H, facing: 1.25, eyes: "open" }),
    ]
  );
}
