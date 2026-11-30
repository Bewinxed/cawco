/**
 * No sessions running: a strip-chart recorder on a bench, switched on.
 * Its chart paper feeds steadily under the pen, the one lit part, which
 * would swing out across the chart for every session at work; with none
 * running it holds at zero and draws one flat line. The moving paper says
 * the recorder is live; the flat line says nothing is running.
 */
import type { Plane, Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  corners,
  cylinder,
  knurl,
  lineOnTop,
  onTop,
  radialTicks,
  sideSeam,
  slabOf,
  topMatrix,
  topTicks,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { BENCH_H, camera, figure, pen } from "./draw";

const BENCH = { x: -36, y: -62, w: 78, d: 120, r: 5 };
const BODY = { x: -28, y: -52, w: 58, d: 100, r: 3 };
const FOOT_H = 3;
const BODY_Z = FOOT_H;
const DECK = 24;
const FRONT = BODY.x + BODY.w;
/** The chart: across x from its zero edge, along y the way it feeds. */
const PAPER = { x: -22, y: -40, w: 34, d: 76 };
const PLATEN_TOP = DECK + 0.6;
const PAPER_Z = PLATEN_TOP + 0.2;
/** One square of the chart's grid, and how far the feed moves it per loop. */
const GRID = 6;
/** The pen's zero: a fifth of the way across the chart. */
const ZERO = PAPER.x + 6;
const PEN_Y = -6;
const RAIL = { z: 33, h: 2.6, d: 3.2 };
const CAP = 5.6;

const VIEW = camera(
  [
    ...boxCorners(BENCH, -BENCH_H - 3, 0),
    ...boxCorners(BODY, 0, RAIL.z + RAIL.h + 6),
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
  sideRect,
  screwTop,
  screwFront,
} = pen(P);

function body() {
  const out = [
    housing(BODY, { feet: 7, foot: FOOT_H, top: DECK, steps: 4, seam: 4 }),
  ];
  // Vents along the face, closed slots.
  for (let y = 40; y >= 12; y -= 3.5) {
    out.push(L(frontRect(FRONT, y, y - 1.4, BODY_Z + 6, DECK - 5, 0.7), "lo"));
  }
  // The name plate, its rule lines standing for the print.
  out.push(L(frontRect(FRONT, 2, -22, BODY_Z + 8, DECK - 6, 0.8), "lo"));
  out.push(
    screwFront(FRONT, 0, (BODY_Z + DECK) / 2 + 1, 0.6),
    screwFront(FRONT, -20, (BODY_Z + DECK) / 2 + 1, 0.6)
  );
  out.push(
    L(
      front(FRONT, [
        [-3, DECK - 8],
        [-15, DECK - 8],
      ]),
      "lo",
      true
    )
  );
  out.push(
    L(
      front(FRONT, [
        [-3, DECK - 10],
        [-10, DECK - 10],
      ]),
      "lo",
      true
    )
  );
  out.push(
    L(
      front(FRONT, [
        [-3, DECK - 12],
        [-12.5, DECK - 12],
      ]),
      "lo",
      true
    )
  );
  // On the side: the mains inlet, its three pins, and the fuse drawer beside it.
  const side = BODY.y + BODY.d;
  out.push(L(sideRect(side, -22, -12, BODY_Z + 7, BODY_Z + 15, 1.6), "mid"));
  for (const x of [-19.5, -17, -14.5]) {
    out.push(
      L(
        sideRect(side, x - 0.4, x + 0.4, BODY_Z + 9.6, BODY_Z + 12.4, 0.3),
        "lo"
      )
    );
  }
  out.push(L(sideRect(side, -8, -3, BODY_Z + 8, BODY_Z + 14, 0.8), "mid"));
  out.push(
    L(sideRect(side, -6.4, -4.6, BODY_Z + 9.6, BODY_Z + 12.4, 0.6), "lo")
  );
  // Its louvres, nearer the front.
  for (let z = BODY_Z + 6; z <= DECK - 6; z += 3) {
    out.push(L(sideRect(side, 4, 22, z, z + 1.4, 0.7), "lo"));
  }
  // The power switch, on.
  out.push(L(frontRect(FRONT, -32, -38, BODY_Z + 7, DECK - 7, 0.6), "mid"));
  out.push(
    L(
      front(FRONT, [
        [-33.4, DECK - 9],
        [-36.6, DECK - 9],
      ]),
      "lo"
    )
  );
  return out.join("");
}

function deck() {
  const out: string[] = [];
  // The platen the chart runs over, and the chart on it.
  const platen = {
    x: PAPER.x - 2,
    y: PAPER.y - 2,
    w: PAPER.w + 4,
    d: PAPER.d + 4,
    r: 0.8,
  };
  out.push(
    S(slabOf(platen, DECK, PLATEN_TOP - DECK, P, 3), {
      tone: "lo",
      crease: "none",
    })
  );
  const plane = topMatrix([PAPER.x, PAPER.y], PAPER_Z, P, "x");
  const lines: string[] = [];
  // Lines across the feed (time), a heavier one every fifth; they ride the feed.
  // Those still to feed in wait under the supply lid, cut by the chart's edge.
  for (let v = -GRID * 5; v <= PAPER.d; v += GRID) {
    const tone = Math.round(v / GRID) % 5 === 0 ? "lo" : "faint";
    lines.push(
      `<path class="iso-line" data-tone="${tone}"${v < 0 ? ' data-free=""' : ""} d="M0 ${v}H${PAPER.w}"/>`
    );
  }
  // Sprocket holes along both margins, riding with them.
  const holes: string[] = [];
  for (let v = -GRID * 5 + GRID / 2; v <= PAPER.d; v += GRID / 2) {
    for (const u of [1.6, PAPER.w - 1.6]) {
      holes.push(
        `M${u + 0.55} ${v}A0.55 0.55 0 1 1 ${u - 0.55} ${v}A0.55 0.55 0 1 1 ${u + 0.55} ${v}Z`
      );
    }
  }
  // Lines along the feed (amplitude), still; the zero line heavier.
  const still: string[] = [];
  for (let u = 6; u < PAPER.w - 3; u += GRID) {
    still.push(
      `<path class="iso-line" data-tone="${u === ZERO - PAPER.x ? "lo" : "faint"}" d="M${u} 0V${PAPER.d}"/>`
    );
  }
  out.push(
    `<g transform="${plane}"><clipPath id="fig-chart"><path d="M0 0H${PAPER.w}V${PAPER.d}H0Z"/></clipPath><path class="fig-paper" d="M0 0H${PAPER.w}V${PAPER.d}H0Z"/><g clip-path="url(#fig-chart)"><g class="fig-feed loops" style="--fig-feed:${GRID * 5}px">${lines.join("")}<path class="fig-hole" d="${holes.join("")}"/></g></g>${still.join("")}<path class="iso-line" data-tone="mid" d="M3.2 0V${PAPER.d}M${PAPER.w - 3.2} 0V${PAPER.d}"/><path class="iso-line" data-tone="mid" d="M0 0H${PAPER.w}V${PAPER.d}H0Z"/></g>`
  );
  // The trace: flat, from the pen to the tear bar.
  out.push(
    L(
      lineOnTop(
        [ZERO, PEN_Y + CAP / 2 + 1],
        [ZERO, PAPER.y + PAPER.d],
        PAPER_Z,
        P
      ),
      "hi"
    )
  );
  // The lid over the chart's supply roll, hinged at its back edge, two thumb screws.
  const lid = {
    x: platen.x - 1,
    y: BODY.y + 2.5,
    w: platen.w + 2,
    d: PAPER.y - 4 - BODY.y - 2.5,
    r: 1.2,
  };
  out.push(
    S(slabOf(lid, DECK, 5, P, 4, 0.5), {
      tone: "mid",
      inner: L(sideSeam(lid, DECK + 1.6, P, 4), "faint"),
    })
  );
  out.push(
    L(
      lineOnTop(
        [lid.x, lid.y + 1.4],
        [lid.x + lid.w, lid.y + 1.4],
        DECK + 5,
        P
      ),
      "faint"
    )
  );
  for (const x of [lid.x + 10, lid.x + lid.w - 8]) {
    out.push(
      S(cylinder(x, lid.y + lid.d / 2 + 0.6, 1.4, DECK + 5, 1.6, P, 20), {
        tone: "mid",
      })
    );
    out.push(
      L(
        knurl(x, lid.y + lid.d / 2 + 0.6, 1.4, DECK + 5, DECK + 6.6, 12, P),
        "lo"
      )
    );
  }
  // The supply slot the chart comes up through, and the tear bar it leaves under.
  out.push(
    S(
      slabOf(
        { x: platen.x - 1, y: PAPER.y - 4, w: platen.w + 2, d: 5, r: 0.8 },
        DECK,
        2.4,
        P,
        3,
        0.4
      ),
      { tone: "mid" }
    )
  );
  const bar = {
    x: platen.x - 1,
    y: PAPER.y + PAPER.d - 1,
    w: platen.w + 2,
    d: 5,
    r: 0.8,
  };
  out.push(S(slabOf(bar, DECK, 2.4, P, 3, 0.4), { tone: "mid" }));
  // Its teeth, edge to edge across the bar's top.
  out.push(
    L(
      onTop(
        Array.from({ length: 21 }, (_, index): Plane => [
          bar.x + (index * bar.w) / 20,
          bar.y + 1.6 + (index % 2 === 0 ? 0 : 0.9),
        ]),
        DECK + 2.4,
        P
      ),
      "lo"
    )
  );
  return out.join("");
}

function controls() {
  const out: string[] = [];
  const x = FRONT - 9;
  // The chart-speed selector, the zero knob, the span knob: knurled, each with its pointer.
  for (const [y, r] of [
    [36, 3.6],
    [26, 3],
    [17.5, 3],
  ] as const) {
    out.push(S(cylinder(x, y, r + 0.9, DECK, 0.9, P, 28), { tone: "mid" }));
    out.push(S(cylinder(x, y, r, DECK + 0.9, 3.4, P, 28), { tone: "mid" }));
    out.push(L(knurl(x, y, r, DECK + 0.9, DECK + 4.3, 26, P), "lo"));
    out.push(L(lineOnTop([x, y], [x + r - 0.6, y - 0.8], DECK + 4.3, P), "hi"));
  }
  // The selector's detents, ticks on the deck round it.
  const dial = radialTicks(
    x,
    36,
    5.8,
    12,
    3,
    DECK,
    [0.7, 1.2],
    P,
    -Math.PI * 0.75,
    Math.PI * 1.5
  );
  out.push(L(dial.minor, "lo"), L(dial.major, "mid"));
  // The power lamp, lit steady: the recorder is on.
  out.push(S(cylinder(x, 6, 1.8, DECK, 1, P, 20), { tone: "mid" }));
  out.push(
    S(cylinder(x, 6, 1.1, DECK + 1, 0.8, P, 16), { tone: "hi", crease: "none" })
  );
  // Four corner screws on the deck.
  for (const corner of corners(BODY, 3.4)) {
    out.push(screwTop(corner, DECK, 0.8));
  }
  return out.join("");
}

const POSTS = [PAPER.x - 6.5, PAPER.x + PAPER.w + 2.5] as const;
const CARRIAGE = {
  x: ZERO - CAP / 2,
  y: PEN_Y - CAP / 2,
  w: CAP,
  d: CAP,
  r: 0.8,
};

/** A run of the rail the pen's carriage rides, across the chart, its scale on top. */
function rail(x0: number, x1: number) {
  const out: string[] = [];
  out.push(
    S(
      slabOf(
        { x: x0, y: PEN_Y - RAIL.d / 2, w: x1 - x0, d: RAIL.d, r: 0.3 },
        RAIL.z,
        RAIL.h,
        P,
        2,
        0.3
      ),
      { tone: "mid" }
    )
  );
  const from = Math.max(PAPER.x, x0 + 0.6);
  const to = Math.min(PAPER.x + PAPER.w, x1 - 0.6);
  const ticks = topTicks(
    from,
    to,
    1.2,
    5,
    PEN_Y + RAIL.d / 2,
    RAIL.z + RAIL.h,
    [0.8, 1.4],
    P,
    "x"
  );
  out.push(L(ticks.minor, "lo"), L(ticks.major, "mid"));
  return out.join("");
}

function posts() {
  const out: string[] = [];
  for (const px of POSTS) {
    out.push(
      S(
        slabOf(
          { x: px, y: PEN_Y - CAP / 2 - 1, w: 4, d: CAP + 2, r: 0.6 },
          DECK,
          RAIL.z - DECK,
          P,
          2,
          0.3
        ),
        { tone: "mid" }
      )
    );
  }
  return out.join("");
}

/** The carriage over the zero, its arm down to the pen on the chart. */
function carriage() {
  const out: string[] = [];
  out.push(
    S(slabOf(CARRIAGE, RAIL.z - 1.2, RAIL.h + 3.4, P, 3, 0.4), { tone: "mid" })
  );
  out.push(screwTop([ZERO, PEN_Y], RAIL.z + RAIL.h + 2.2, 0.8));
  // The arm, from the carriage's near face down to the pen.
  out.push(
    S(
      slabOf(
        { x: ZERO - 0.8, y: PEN_Y + CAP / 2, w: 1.6, d: 2, r: 0.3 },
        PAPER_Z + 2.6,
        RAIL.z + 1 - PAPER_Z - 2.6,
        P,
        2
      ),
      { tone: "mid" }
    )
  );
  out.push(
    S(cylinder(ZERO, PEN_Y + CAP / 2 + 1, 1.3, PAPER_Z + 0.6, 2, P, 20), {
      tone: "hi",
      lit: true,
      className: "fig-pen",
    })
  );
  out.push(
    S(cylinder(ZERO, PEN_Y + CAP / 2 + 1, 0.6, PAPER_Z, 0.6, P, 12), {
      tone: "hi",
      lit: true,
      crease: "none",
      className: "fig-pen",
    })
  );
  return out.join("");
}

function railEnds() {
  return D(
    POSTS.map((px): Point3 => [px + 2, PEN_Y, RAIL.z + RAIL.h]),
    0.42,
    "mid"
  );
}

export function sessions() {
  return figure(
    VIEW,
    "A strip-chart recorder on a bench, switched on. Its chart feeds under the pen, which would swing out for every session at work; none is running, so it holds at zero and draws one flat line.",
    [
      bench(BENCH, false),
      body(),
      deck(),
      controls(),
      posts(),
      rail(POSTS[0], CARRIAGE.x),
      carriage(),
      rail(CARRIAGE.x + CARRIAGE.w, POSTS[1] + 4),
      railEnds(),
    ]
  );
}
