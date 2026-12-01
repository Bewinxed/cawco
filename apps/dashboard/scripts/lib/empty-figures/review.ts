/**
 * No tasks in review: the project's board itself, drawn as an object. Its
 * head carries the project's name, the Board and Table tabs (Board chosen)
 * and the New task button; under it, the four columns a code project's
 * stages make (hub stages.ts, the `code` template: ready, working, review,
 * done), each a recessed tray with its stage mark, its name and its count
 * at its head. Tasks wait in ready, two are being worked on (each with its
 * attempt's live dot), and three are done; the review column is empty. Its
 * stage mark is the one lit part, breathing: the column that waits on the
 * person, with nothing in it.
 */
import type { Flat, Plan } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  cameraOf,
  insetPlan,
  lineOnTop,
  onTop,
  planOutline,
  ring,
  sideSeam,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { camera, figure, pen } from "./draw";

/** The board: its plate and its top. */
const BOARD = { x: -35, y: -52, w: 64, d: 104, r: 3 };
const TOP = 2.4;
/** How deep a column's tray is sunk into the plate. */
const SINK = 0.8;
const FLOOR = TOP - SINK;
/** A card's thickness: it stands proud of the plate's top. */
const CARD_H = 1.2;
/** Where the columns start, behind them the board's head. */
const HEAD = 11;
const GAP = 2;
const MARGIN = 3;

/** The code template's stages, left to right, each with its tasks: how many, and what each card says past its title. */
const COLUMNS = [
  { name: 7.5, cards: ["label", "plain", "label"] },
  { name: 10, cards: ["live", "live"] },
  { name: 8.5, cards: [] },
  { name: 6, cards: ["done", "done", "done"] },
] as const;
const REVIEW = 2;
type Card = (typeof COLUMNS)[number]["cards"][number];

const COLUMN_D = (BOARD.d - MARGIN * 2 - GAP * (COLUMNS.length - 1)) / 4;
/** Each column's tray, in plan: the first on the left of the screen (the larger y). */
const TRAYS: Plan[] = COLUMNS.map((_, index) => ({
  x: BOARD.x + HEAD,
  y: BOARD.y + BOARD.d - MARGIN - (index + 1) * COLUMN_D - index * GAP,
  w: BOARD.w - HEAD - MARGIN,
  d: COLUMN_D,
  r: 1,
}));

const VIEW = camera([...boxCorners(BOARD, 0, TOP + CARD_H)], 32);
const { P } = VIEW;
const { S, L, D, halo } = pen(P);

/** A rule line standing for words: along y from `y` leftward by `length`, on a top at `z`. */
const words = (x: number, y: number, length: number, z: number) =>
  L(lineOnTop([x, y], [x, y - length], z, P), "lo", true);

/**
 * Where a tray's floor and its two far walls show through its opening:
 * sunk `SINK`, the floor stands where the opening would stand moved toward
 * the viewer by SINK·cot(elevation), so each part is a plan shape inside
 * the opening, on the plate's top, and nothing is clipped. The wall at the
 * back (facing +x) and the one on the right (facing +y) take the shade
 * their facing takes; the near walls face away.
 */
function tray(plan: Plan) {
  const { sinA, cosA, sinE, cosE } = cameraOf(P);
  const reach = (SINK * cosE) / sinE;
  const [dx, dy] = [reach * cosA, reach * sinA];
  const shadeOf = (normal: [number, number]) =>
    Math.min(
      3,
      Math.max(
        0,
        Math.floor(((-sinA * normal[0] + cosA * normal[1] + 1) / 2) * 4)
      )
    );
  const { x, y, w, d } = plan;
  const quad = (points: Flat[], shade: number) =>
    `<path class="iso-shade shade-${shade}" d="${onTop(points, TOP, P, true)}"/>`;
  return [
    `<path class="iso-shade shade-${shadeOf([1, 0])}" d="${planOutline(plan, TOP, P, 4)}"/>`,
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
    L(planOutline(plan, TOP, P, 4), "lo"),
  ].join("");
}

/** A column's head on its tray's floor: its stage mark, its name, and its count. */
function columnHead(plan: Plan, index: number) {
  const column = COLUMNS[index];
  if (!column) {
    return "";
  }
  const x = plan.x + 3.2;
  const left = plan.y + plan.d;
  const out: string[] = [];
  if (index === REVIEW) {
    // The review column's mark: the one lit part, breathing.
    out.push(
      `<path class="fig-glow loops" d="${ring(x, left - 3, 1.9, FLOOR, P, 24)}"/>`,
      `<path class="fig-lens" d="${ring(x, left - 3, 0.85, FLOOR, P, 20)}"/>`
    );
  } else {
    out.push(
      L(ring(x, left - 3, 0.9, FLOOR, P, 20), "mid"),
      D([[x, left - 3, FLOOR]], 0.4, "mid")
    );
  }
  out.push(words(x, left - 5.4, column.name, FLOOR));
  if (column.cards.length > 0) {
    out.push(words(x, plan.y + 3.4, 1.2, FLOOR));
  }
  return out.join("");
}

/** One task's card, lying in its tray: its id, its title, and what it says past that. */
function card(plan: Plan, kind: Card) {
  const z = FLOOR + CARD_H;
  const out = [
    halo(insetPlan(plan, 0.6), FLOOR, 0.2),
    S(slabOf(plan, FLOOR, CARD_H, P, 3, 0.3), { tone: "mid" }),
  ];
  const left = plan.y + plan.d - 1.8;
  const row = (at: number) => plan.x + at;
  // Its id, in the code face: a short rule.
  out.push(words(row(1.8), left, 4.2, z));
  // Its title, one or two lines.
  out.push(words(row(3.7), left, plan.d * 0.72, z));
  if (kind !== "done") {
    out.push(words(row(5.3), left, plan.d * 0.44, z));
  }
  if (kind === "live") {
    // An attempt working on it: its live dot and the agent's name.
    out.push(
      L(ring(row(7.5), left - 0.6, 0.6, z, P, 16), "mid"),
      D([[row(7.5), left - 0.6, z]], 0.34, "mid"),
      words(row(7.5), left - 2, 6, z)
    );
  } else if (kind === "label") {
    // A label on it.
    out.push(
      L(
        planOutline(
          { x: row(6.7), y: left - 8.6, w: 1.6, d: 8.6, r: 0.8 },
          z,
          P,
          3
        ),
        "lo"
      )
    );
  }
  return out.join("");
}

/** The board's head: the project's name, the Board and Table tabs with Board chosen, the New task button. */
function head() {
  const out: string[] = [];
  const x = BOARD.x + 5.5;
  const left = BOARD.y + BOARD.d - 4;
  out.push(words(x - 0.8, left, 22, TOP), words(x + 1, left, 14, TOP));
  // The tabs: a groove holding two, the chosen one raised in it.
  const tabs = { x: x - 2.3, y: BOARD.y + 22, w: 4.6, d: 24, r: 2.3 };
  out.push(L(planOutline(tabs, TOP, P, 6), "lo"));
  const chosen = { x: tabs.x + 0.5, y: tabs.y + 12, w: 3.6, d: 11.5, r: 1.8 };
  out.push(
    S(slabOf(chosen, TOP, 0.5, P, 6, 0.2), { tone: "mid", crease: "none" })
  );
  out.push(
    words(x, chosen.y + chosen.d - 3, 5.5, TOP + 0.5),
    words(x, tabs.y + 9.5, 5, TOP)
  );
  // The New task button: its plus and its words.
  const button = { x: x - 2.3, y: BOARD.y + 4, w: 4.6, d: 14, r: 2.3 };
  out.push(S(slabOf(button, TOP, 0.6, P, 6, 0.2), { tone: "mid" }));
  const zb = TOP + 0.6;
  const plus = button.y + button.d - 2.6;
  out.push(
    L(lineOnTop([x - 0.9, plus], [x + 0.9, plus], zb, P), "mid", true),
    L(lineOnTop([x, plus + 0.9], [x, plus - 0.9], zb, P), "mid", true),
    words(x, plus - 2.2, 7.4, zb)
  );
  return out.join("");
}

function board() {
  const out = [halo(insetPlan(BOARD, 1), 0, 0.6)];
  out.push(
    S(slabOf(BOARD, 0, TOP, P, 8, 0.6), {
      tone: "mid",
      inner: L(sideSeam(BOARD, 0.8, P, 8), "faint"),
    })
  );
  out.push(head());
  TRAYS.forEach((plan, index) => {
    out.push(tray(plan), columnHead(plan, index));
  });
  // The cards, far ones first: the columns right to left, each from its head down.
  for (let index = TRAYS.length - 1; index >= 0; index -= 1) {
    const plan = TRAYS[index];
    const column = COLUMNS[index];
    if (!(plan && column)) {
      continue;
    }
    const long = column.cards.some((kind) => kind !== "done");
    const w = long ? 9.4 : 6.6;
    column.cards.forEach((kind, at) => {
      out.push(
        card(
          {
            x: plan.x + 6.4 + at * (w + 1.4),
            y: plan.y + 1.4,
            w,
            d: plan.d - 2.8,
            r: 0.8,
          },
          kind
        )
      );
    });
  }
  return out.join("");
}

export function review() {
  return figure(
    VIEW,
    "A project's board: its four columns, ready, working, review and done, each a tray with its stage mark and name at its head. Tasks wait in ready, two are being worked on, three are done, and the review column is empty, its mark breathing.",
    [board()]
  );
}
