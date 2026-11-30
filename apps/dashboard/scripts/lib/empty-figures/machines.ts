/**
 * No machines have joined yet: the machines a person joins to CawCo, on a
 * desk, none of them joined. A desktop tower, a server unit (the VPS), a
 * laptop with its lid half closed and a small square mini desktop, every
 * power and link light dark and the laptop's screen black. The one lit
 * part is the laptop's sleep light, breathing coral: the machine is there,
 * asleep, and nothing has joined. Generic shapes, no maker's marks.
 */
import type { Plan, Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  dotGrid,
  dotsSvg,
  insetPlan,
  lineOnTop,
  planOutline,
  sideSeam,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { BENCH_H, camera, figure, pen } from "./draw";

const BENCH = { x: -38, y: -54, w: 88, d: 102, r: 5 };

/** The tower, standing at the back on the left. */
const TOWER = { x: -30, y: 24, w: 34, d: 18, r: 1.2 };
const TOWER_FOOT = 1.5;
const TOWER_TOP = 42;
/** The server unit (the VPS), lying at the back on the right, its ears on its face. */
const SERVER = { x: -32, y: -48, w: 40, d: 38, r: 0.8 };
const SERVER_FOOT = 1.2;
const SERVER_TOP = 9.6;
/** The laptop in front of the tower, its lid half closed over the keys. */
const LAPTOP = { x: 8, y: 4, w: 22, d: 32, r: 1.6 };
const BASE_TOP = 1.8;
const LID_OPEN = (48 * Math.PI) / 180;
const LID_LENGTH = 21.5;
const LID_T = 0.9;
/** The mini desktop in front of the server. */
const MINI = { x: 20, y: -38, w: 20, d: 20, r: 4.5 };
const MINI_FOOT = 0.8;
const MINI_TOP = 6.8;

const VIEW = camera(
  [
    ...boxCorners(BENCH, -BENCH_H - 3, 0),
    ...boxCorners(TOWER, 0, TOWER_TOP),
    ...boxCorners(MINI, 0, MINI_TOP),
  ],
  32
);
const { P } = VIEW;
const {
  bench,
  box,
  inPlane,
  S,
  L,
  D,
  at,
  front,
  frontRect,
  frontRing,
  sideRect,
  halo,
  screwTop,
  screwFront,
  feet,
} = pen(P);

/** A unit's body on its own feet, with its soft shadow. */
function body(plan: Plan, foot: number, top: number, bevel: number) {
  return (
    halo(insetPlan(plan, 2), 0, foot) +
    feet(plan, 3, 0, foot, 1.1) +
    S(slabOf(plan, foot, top - foot, P, 4, bevel), { tone: "mid" })
  );
}

function tower() {
  const out = [body(TOWER, TOWER_FOOT, TOWER_TOP, 0.8)];
  const face = TOWER.x + TOWER.w;
  const side = TOWER.y + TOWER.d;
  // The front bezel, the drive slot, the power button and its light (dark).
  out.push(
    L(frontRect(face, side - 1.5, TOWER.y + 1.5, 3, TOWER_TOP - 1.5, 1), "lo")
  );
  out.push(L(frontRect(face, side - 3.5, TOWER.y + 3.5, 35, 37.4, 0.4), "lo"));
  out.push(
    L(frontRing(face, TOWER.y + 9, 31.6, 1.7), "mid"),
    L(frontRing(face, TOWER.y + 9, 31.6, 0.8), "lo")
  );
  out.push(L(frontRing(face, TOWER.y + 4.6, 31.6, 0.5), "lo"));
  // Two ports and the headphone jack.
  for (const y of [TOWER.y + 15, TOWER.y + 11.8]) {
    out.push(L(frontRect(face, y, y - 2.2, 27.4, 28.4, 0.2), "mid"));
  }
  out.push(L(frontRing(face, TOWER.y + 5, 27.9, 0.55), "mid"));
  // The intake grille under them.
  const grille: Point3[] = [];
  for (let z = 5; z <= 24; z += 1.6) {
    for (let y = TOWER.y + 3.4; y <= side - 3.4; y += 1.6) {
      grille.push([face, y, z]);
    }
  }
  out.push(D(grille, 0.36, "lo"));
  // The side panel, its vent slots high at the back.
  out.push(
    L(sideRect(side, TOWER.x + 2, face - 2, 4, TOWER_TOP - 2.5, 1.2), "lo")
  );
  for (let x = TOWER.x + 5; x <= TOWER.x + 15; x += 2.5) {
    out.push(L(sideRect(side, x, x + 1.2, 28, 37, 0.6), "lo"));
  }
  // Its top, a vent at the back and two screws.
  out.push(
    L(
      planOutline(
        { x: TOWER.x + 4, y: TOWER.y + 4, w: 10, d: 10, r: 1 },
        TOWER_TOP,
        P,
        3
      ),
      "lo"
    )
  );
  out.push(
    screwTop([face - 3, TOWER.y + 3], TOWER_TOP, 0.7),
    screwTop([face - 3, side - 3], TOWER_TOP, 0.7)
  );
  return out.join("");
}

function server() {
  const out = [body(SERVER, SERVER_FOOT, SERVER_TOP, 0.5)];
  const top = SERVER_TOP;
  // The lid in two halves, its label and two screws, vent slots at the back.
  out.push(
    L(lineOnTop([-12, SERVER.y], [-12, SERVER.y + SERVER.d], top, P), "lo")
  );
  const label = { x: -8, y: SERVER.y + 22, w: 10, d: 12, r: 0.6 };
  out.push(L(planOutline(label, top, P, 3), "lo"));
  out.push(
    L(
      lineOnTop(
        [label.x + 6.6, label.y + label.d - 2],
        [label.x + 6.6, label.y + 3],
        top,
        P
      ),
      "lo",
      true
    )
  );
  out.push(
    L(
      lineOnTop(
        [label.x + 4.4, label.y + label.d - 2],
        [label.x + 4.4, label.y + 6],
        top,
        P
      ),
      "lo",
      true
    )
  );
  out.push(
    screwTop([-14.5, SERVER.y + 3], top, 0.7),
    screwTop([-14.5, SERVER.y + SERVER.d - 3], top, 0.7)
  );
  for (let y = SERVER.y + 5; y <= SERVER.y + SERVER.d - 7; y += 3) {
    out.push(
      L(
        planOutline({ x: SERVER.x + 3, y, w: 9, d: 1.4, r: 0.7 }, top, P, 3),
        "lo"
      )
    );
  }
  // The face plate, its ears on either side, each with two screws.
  const plate = {
    x: SERVER.x + SERVER.w,
    y: SERVER.y - 1.5,
    w: 1.6,
    d: SERVER.d + 3,
    r: 0.4,
  };
  out.push(
    S(slabOf(plate, SERVER_FOOT, top - SERVER_FOOT, P, 2, 0.3), { tone: "mid" })
  );
  const face = plate.x + plate.w;
  for (const y of [plate.y + 1, plate.y + plate.d - 1]) {
    out.push(screwFront(face, y, 3.4, 0.55), screwFront(face, y, 7.4, 0.55));
  }
  // Four drive bays, each with its latch and its activity light, dark.
  for (let index = 0; index < 4; index += 1) {
    const y0 = SERVER.y + 3 + index * 4.2;
    out.push(L(frontRect(face, y0 + 3.6, y0, 2.4, 8.4, 0.3), "mid"));
    out.push(
      L(
        front(face, [
          [y0 + 3.6, 7],
          [y0, 7],
        ]),
        "lo"
      )
    );
    out.push(D([[face, y0 + 1.8, 3.6]], 0.36, "lo"));
  }
  // The vent between them and the controls.
  const vent: Point3[] = [];
  for (let z = 3; z <= 8; z += 1.3) {
    for (let y = SERVER.y + 21; y <= SERVER.y + 29; y += 1.3) {
      vent.push([face, y, z]);
    }
  }
  out.push(D(vent, 0.34, "lo"));
  // Power and status: a button, two lights, dark.
  const right = SERVER.y + SERVER.d - 6;
  out.push(
    L(frontRing(face, right, 5.6, 1.4), "mid"),
    L(frontRing(face, right, 5.6, 0.7), "lo")
  );
  out.push(
    L(frontRing(face, right - 3, 6.8, 0.45), "lo"),
    L(frontRing(face, right - 3, 4.4, 0.45), "lo")
  );
  return out.join("");
}

function laptop() {
  const out = [halo(insetPlan(LAPTOP, 2), 0, 0.4)];
  out.push(
    S(slabOf(LAPTOP, 0, BASE_TOP, P, 6, 0.4), {
      tone: "mid",
      inner: L(sideSeam(LAPTOP, 0.6, P, 6), "faint"),
    })
  );
  // The keys in their well, and the trackpad in front of them.
  const well = {
    x: LAPTOP.x + 3,
    y: LAPTOP.y + 2.6,
    w: 10,
    d: LAPTOP.d - 5.2,
    r: 0.8,
  };
  out.push(L(planOutline(well, BASE_TOP, P, 3), "lo"));
  for (let row = 0; row < 4; row += 1) {
    for (let key = 0; key < 12; key += 1) {
      const plan = {
        x: well.x + 0.6 + row * 2.3,
        y: well.y + 0.6 + key * 2.22,
        w: 1.8,
        d: 1.8,
        r: 0.35,
      };
      out.push(L(planOutline(plan, BASE_TOP, P, 2), "faint"));
    }
  }
  out.push(
    L(
      planOutline(
        { x: LAPTOP.x + 15, y: LAPTOP.y + 10, w: 5.4, d: 12, r: 0.8 },
        BASE_TOP,
        P,
        3
      ),
      "lo"
    )
  );
  // Two ports on its side.
  const side = LAPTOP.y + LAPTOP.d;
  out.push(
    L(sideRect(side, LAPTOP.x + 4, LAPTOP.x + 6.4, 0.5, 1.3, 0.3), "lo")
  );
  out.push(
    L(sideRect(side, LAPTOP.x + 7.2, LAPTOP.x + 9.6, 0.5, 1.3, 0.3), "lo")
  );
  // The sleep light on the front edge: the one lit part, breathing.
  const face = LAPTOP.x + LAPTOP.w;
  const mid = LAPTOP.y + LAPTOP.d / 2;
  out.push(
    `<path class="fig-glow loops" d="${frontRect(face + 0.1, mid + 2.6, mid - 2.6, 0, 2.2, 1.1)}"/>`
  );
  out.push(
    `<path class="fig-lens" d="${frontRect(face + 0.1, mid + 1.4, mid - 1.4, 0.65, 1.15, 0.25)}"/>`
  );
  // The lid, half closed over the keys, its hinge on the back edge.
  const hinge: Point3 = [LAPTOP.x + 0.4, LAPTOP.y, BASE_TOP];
  const along: Point3 = [
    Math.cos(LID_OPEN) * LID_LENGTH,
    0,
    Math.sin(LID_OPEN) * LID_LENGTH,
  ];
  const across: Point3 = [0, LAPTOP.d, 0];
  const outward: Point3 = [
    -Math.sin(LID_OPEN) * LID_T,
    0,
    Math.cos(LID_OPEN) * LID_T,
  ];
  out.push(S(box(hinge, along, across, outward), { tone: "mid" }));
  // Its screen, black: asleep. The camera over it.
  out.push(
    `<path class="fig-screen" d="${inPlane(
      hinge,
      along,
      across,
      [
        [0.07, 0.04],
        [0.93, 0.04],
        [0.93, 0.96],
        [0.07, 0.96],
      ],
      true
    )}"/>`
  );
  out.push(
    L(
      inPlane(
        hinge,
        along,
        across,
        [
          [0.07, 0.04],
          [0.93, 0.04],
          [0.93, 0.96],
          [0.07, 0.96],
        ],
        true
      ),
      "lo"
    )
  );
  out.push(
    dotsSvg(
      [
        at([
          hinge[0] + along[0] * 0.965,
          LAPTOP.y + LAPTOP.d / 2,
          hinge[2] + along[2] * 0.965,
        ]),
      ],
      { size: 0.4, tone: "mid" }
    )
  );
  return out.join("");
}

function mini() {
  const out = [halo(insetPlan(MINI, 2), 0, MINI_FOOT)];
  out.push(S(slabOf(insetPlan(MINI, 2), 0, MINI_FOOT, P, 6), { tone: "lo" }));
  out.push(
    S(slabOf(MINI, MINI_FOOT, MINI_TOP - MINI_FOOT, P, 8, 0.8), { tone: "mid" })
  );
  // The vent field on its lid.
  const field = insetPlan(MINI, 3.4);
  out.push(L(planOutline(field, MINI_TOP, P, 6), "lo"));
  out.push(
    dotsSvg(dotGrid(field.x + 2.4, field.y + 2.4, 6, 6, 2, MINI_TOP, P), {
      size: 0.36,
      tone: "lo",
    })
  );
  // Its face: a power light, dark, and two ports.
  const face = MINI.x + MINI.w;
  out.push(
    L(
      frontRing(face, MINI.y + MINI.d - 5, (MINI_FOOT + MINI_TOP) / 2, 0.5),
      "lo"
    )
  );
  out.push(
    L(frontRect(face, MINI.y + 8.6, MINI.y + 6.2, 3.4, 4.2, 0.4), "mid")
  );
  out.push(L(frontRect(face, MINI.y + 5.4, MINI.y + 3, 3.4, 4.2, 0.4), "mid"));
  return out.join("");
}

export function machines() {
  return figure(
    VIEW,
    "The machines a person joins to CawCo, on a desk: a desktop tower, a server unit, a laptop with its lid half closed and a small mini desktop. None has joined: every power and link light is dark, the laptop's screen is black, and its sleep light breathes.",
    [bench(BENCH, true), tower(), server(), laptop(), mini()]
  );
}
