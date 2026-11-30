/**
 * No machines have joined yet: a small rack cabinet on a bench, the hub
 * in its top two units and three empty bays under it, a shelf in each with
 * its guides bare and its link light dark. The hub's beacon is the one lit
 * part: it breathes as the hub announces itself on the network and listens,
 * and nothing has answered. Each machine that joins takes a bay, and its
 * port's link light comes on beside the beacon.
 */
import type { Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  corners,
  dotGrid,
  dotsSvg,
  insetPlan,
  pathOf,
  planOutline,
  roundedPlan,
  sideSeam,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { BENCH_H, camera, figure, pen } from "./draw";

const BENCH = { x: -34, y: -54, w: 76, d: 108, r: 5 };
const CAB = { x: -26, y: -40, w: 52, d: 80, r: 1.2 };
const FOOT_H = 4;
const FLOOR = FOOT_H;
const PLINTH_TOP = FLOOR + 6;
const TOP = 88;
const LID_H = 4;
const FRONT = CAB.x + CAB.w;
const WALL = 2.6;
/** The front rails' inner faces, where a unit's ears land. */
const RAIL_IN = 30;
const RAIL_OUT = CAB.y + CAB.d - WALL;
/** The hub, two units under the lid. */
const HUB = { z0: 72, z1: 86 };
/** The three bays' shelves: each a tray a machine would stand in. */
const SHELVES = [50, 29.5, PLINTH_TOP];
const PORTS = [-6, -11, -16, -21];

const VIEW = camera(
  [
    ...boxCorners(BENCH, -BENCH_H - 3, 0),
    ...boxCorners(CAB, 0, TOP + LID_H + 1),
  ],
  30
);
const { P } = VIEW;
const {
  bench,
  S,
  L,
  D,
  at,
  front,
  frontRect,
  frontRing,
  halo,
  screwTop,
  screwFront,
  feet,
} = pen(P);

function carcass() {
  const out = [halo(insetPlan(CAB, 2), 0, FLOOR)];
  out.push(feet(CAB, 6, 0, FOOT_H, 2.6));
  out.push(
    S(slabOf(CAB, FLOOR, PLINTH_TOP - FLOOR, P, 4, 0.6), { tone: "mid" })
  );
  out.push(L(sideSeam(insetPlan(CAB, 0), FLOOR + 2.4, P, 4), "faint"));
  // Back panel.
  out.push(
    S(
      slabOf(
        { x: CAB.x, y: CAB.y, w: WALL, d: CAB.d, r: 0.4 },
        PLINTH_TOP,
        TOP - PLINTH_TOP,
        P,
        2
      ),
      { tone: "mid" }
    )
  );
  // The far wall's inside face.
  out.push(
    S(
      slabOf(
        { x: CAB.x, y: CAB.y, w: CAB.w, d: WALL, r: 0.4 },
        PLINTH_TOP,
        TOP - PLINTH_TOP,
        P,
        2
      ),
      { tone: "mid" }
    )
  );
  return out.join("");
}

function rail(y0: number, y1: number) {
  const out = [
    S(
      slabOf(
        { x: FRONT - 4, y: y1, w: 3, d: y0 - y1, r: 0.3 },
        PLINTH_TOP,
        TOP - PLINTH_TOP,
        P,
        2
      ),
      { tone: "mid" }
    ),
  ];
  const y = (y0 + y1) / 2;
  const holes: Point3[] = [];
  for (let z = PLINTH_TOP + 3; z < TOP - 1; z += 3) {
    holes.push([FRONT - 1, y, z]);
  }
  out.push(D(holes, 0.42, "lo"));
  return out.join("");
}

function shelf(z: number, index: number) {
  const out: string[] = [];
  const tray = {
    x: CAB.x + WALL + 2,
    y: -RAIL_IN,
    w: FRONT - 5 - (CAB.x + WALL + 2),
    d: RAIL_IN * 2,
    r: 0.6,
  };
  if (index < SHELVES.length - 1) {
    out.push(S(slabOf(tray, z - 2, 2, P, 2, 0.3), { tone: "mid" }));
  }
  // Two guides a machine slides in on, bare.
  for (const gy of [RAIL_IN - 11, -RAIL_IN + 9]) {
    out.push(
      S(
        slabOf(
          { x: tray.x + 3, y: gy, w: tray.w - 6, d: 2, r: 0.3 },
          z,
          1.6,
          P,
          2
        ),
        { tone: "mid", crease: "lo" }
      )
    );
  }
  // The tray's vent field between the guides.
  out.push(
    dotsSvg(dotGrid(tray.x + 8, -18, 7, 10, 4, z, P), {
      size: 0.38,
      tone: "faint",
    })
  );
  return out.join("");
}

/** The bay's front plate on the rails, with its two captive screws. */
function shelfPlate(z: number) {
  const out: string[] = [];
  const plate = { y0: RAIL_OUT - 1, y1: -RAIL_OUT + 1 };
  out.push(
    S(
      slabOf(
        { x: FRONT - 1, y: plate.y1, w: 1.4, d: plate.y0 - plate.y1, r: 0.3 },
        z - 2,
        3.2,
        P,
        2
      ),
      { tone: "mid", crease: "lo" }
    )
  );
  out.push(screwFront(FRONT + 0.4, RAIL_OUT - 3.2, z - 0.4, 0.8));
  out.push(screwFront(FRONT + 0.4, -RAIL_OUT + 3.2, z - 0.4, 0.8));
  return out.join("");
}

function hubChassis() {
  return S(
    slabOf(
      {
        x: CAB.x + WALL + 2,
        y: -RAIL_IN + 1,
        w: FRONT - 4 - (CAB.x + WALL + 2),
        d: RAIL_IN * 2 - 2,
        r: 0.4,
      },
      HUB.z0,
      HUB.z1 - HUB.z0,
      P,
      2
    ),
    { tone: "mid" }
  );
}

function hub() {
  const out: string[] = [];
  const face = FRONT + 1.6;
  // The face plate, its ears on the rails.
  out.push(
    S(
      slabOf(
        {
          x: FRONT - 1,
          y: -RAIL_OUT + 0.6,
          w: 2.6,
          d: RAIL_OUT * 2 - 1.2,
          r: 0.5,
        },
        HUB.z0,
        HUB.z1 - HUB.z0,
        P,
        3,
        0.4
      ),
      { tone: "hi", crease: "lo" }
    )
  );
  for (const y of [RAIL_OUT - 3.2, -RAIL_OUT + 3.2]) {
    out.push(
      screwFront(face, y, HUB.z0 + 3, 0.8),
      screwFront(face, y, HUB.z1 - 3, 0.8)
    );
  }
  // Vent slots.
  for (let y = 25; y >= 15; y -= 2.5) {
    out.push(L(frontRect(face, y, y - 1.2, HUB.z0 + 3, HUB.z1 - 3, 0.6), "lo"));
  }
  // The beacon: a bezel, and its lens, the one lit part.
  out.push(L(frontRing(face, 9, (HUB.z0 + HUB.z1) / 2, 2.4), "mid"));
  out.push(
    `<path class="fig-glow" d="${frontRing(face + 0.2, 9, (HUB.z0 + HUB.z1) / 2, 3.4)}"/>`
  );
  out.push(
    `<path class="fig-lens" d="${frontRing(face + 0.2, 9, (HUB.z0 + HUB.z1) / 2, 1.4)}"/>`
  );
  // The label plate.
  out.push(L(frontRect(face, 4, -3, HUB.z0 + 6.5, HUB.z1 - 2.5, 0.5), "lo"));
  out.push(
    L(
      front(face, [
        [2.8, HUB.z1 - 4.5],
        [-1.6, HUB.z1 - 4.5],
      ]),
      "lo",
      true
    )
  );
  out.push(
    L(
      front(face, [
        [2.8, HUB.z1 - 6.2],
        [0, HUB.z1 - 6.2],
      ]),
      "lo",
      true
    )
  );
  // Four ports, each with its link light, all dark: no machine on any.
  for (const y of PORTS) {
    out.push(
      L(
        frontRect(face, y + 1.6, y - 1.6, HUB.z0 + 2.8, HUB.z0 + 5.8, 0.3),
        "mid"
      )
    );
    out.push(
      L(
        front(face, [
          [y + 0.8, HUB.z0 + 5.8],
          [y + 0.8, HUB.z0 + 5.1],
          [y - 0.8, HUB.z0 + 5.1],
          [y - 0.8, HUB.z0 + 5.8],
        ]),
        "lo"
      )
    );
    out.push(L(frontRing(face, y, HUB.z1 - 3.4, 0.55), "lo"));
  }
  // The power rocker.
  out.push(L(frontRect(face, -24.5, -27, HUB.z0 + 4, HUB.z1 - 4, 0.4), "mid"));
  out.push(
    L(
      front(face, [
        [-24.5, (HUB.z0 + HUB.z1) / 2],
        [-27, (HUB.z0 + HUB.z1) / 2],
      ]),
      "lo"
    )
  );
  return out.join("");
}

function nearWall() {
  const out: string[] = [];
  const wall = { x: CAB.x, y: CAB.y + CAB.d - WALL, w: CAB.w, d: WALL, r: 0.4 };
  out.push(
    S(slabOf(wall, PLINTH_TOP, TOP - PLINTH_TOP, P, 2), { tone: "mid" })
  );
  // Its louvres, closed slots across the side panel.
  for (let z = 18; z <= 66; z += 6) {
    const y = wall.y + WALL;
    out.push(
      L(
        pathOf(
          roundedPlan({ x: -16, y: z, w: 26, d: 2, r: 1 }, 4).map(([x, zz]) =>
            at([x, y, zz])
          ),
          true
        ),
        "lo"
      )
    );
  }
  return out.join("");
}

function lid() {
  const plan = {
    x: CAB.x - 1,
    y: CAB.y - 1,
    w: CAB.w + 2,
    d: CAB.d + 2,
    r: 1.6,
  };
  const out = [S(slabOf(plan, TOP, LID_H, P, 4, 0.8), { tone: "mid" })];
  for (let y = -24; y <= 24; y += 6) {
    out.push(
      L(
        planOutline({ x: -14, y: y - 1, w: 28, d: 2, r: 1 }, TOP + LID_H, P, 4),
        "lo"
      )
    );
  }
  for (const corner of corners(plan, 3.5)) {
    out.push(screwTop(corner, TOP + LID_H, 0.9));
  }
  return out.join("");
}

export function machines() {
  return figure(
    VIEW,
    "A small rack cabinet on a bench. The hub sits in its top two units, its four network ports and their link lights dark, its beacon breathing as it listens. The three bays under it are empty: each shelf's guides are bare.",
    [
      bench(BENCH, true),
      carcass(),
      ...SHELVES.map((z, index) => shelf(z, index)),
      hubChassis(),
      rail(RAIL_OUT, RAIL_IN),
      rail(-RAIL_IN, -RAIL_OUT),
      ...SHELVES.map(shelfPlate),
      hub(),
      nearWall(),
      lid(),
    ]
  );
}
