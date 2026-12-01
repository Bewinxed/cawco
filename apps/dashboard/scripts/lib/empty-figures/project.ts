/**
 * A project's empties, each its own screen drawn as an object in the state
 * its words say: the board with every column empty, the board before its
 * stages are cut, the board whose tasks the hub couldn't send, the
 * decisions list with no page, a decision page that didn't open, the
 * routines ledger with nothing scheduled, the sources a routine could watch
 * with none connected, and a view the project couldn't open.
 */
import type { Face, Glyph, Rect } from "./parts";
import { cutSheet, onSheet, onWindow, type Parts } from "./stage";

/** Where a sheet's head ends and its body starts. */
const HEAD = 11;

/**
 * A screen's head: its section glyph and title, and the button at its end.
 * `act` the button's glyph, lit when it is the act.
 */
function head(
  k: Parts,
  face: Face,
  {
    mark,
    title = 22,
    act,
    lit = false,
    tabs = false,
  }: {
    act?: Glyph;
    lit?: boolean;
    mark?: Glyph;
    tabs?: boolean;
    title?: number;
  }
) {
  const out: string[] = [];
  const mid = 5.5;
  let u = 4;
  if (mark) {
    out.push(k.glyph(face, mark, u + 1.4, mid, 3.2, "mid"));
    u += 5;
  }
  out.push(
    k.words(face, u, mid - 0.8, title, "mid"),
    k.words(face, u, mid + 1, title * 0.6, "lo")
  );
  let end = face.w - 4;
  if (act) {
    const button: Rect = { u: end - 15, v: mid - 2.3, w: 15, h: 4.6 };
    out.push(k.button(face, button, { mark: act, label: 7.4, lit }));
    end -= 18;
  }
  if (tabs) {
    const groove: Rect = { u: end - 24, v: mid - 2.3, w: 24, h: 4.6 };
    out.push(k.L(k.rect(face, groove, 2.3), "lo"));
    out.push(
      k.raised(
        face,
        { u: groove.u + 0.5, v: groove.v + 0.5, w: 11.5, h: 3.6 },
        0.5,
        { radius: 1.8 }
      ),
      k.words(face, groove.u + 3, mid, 5.5, "lo", 0.5),
      k.words(face, groove.u + 14.5, mid, 5, "lo")
    );
  }
  return out.join("");
}

/** The board's columns: four trays across the body, each with its stage mark and name at its head. */
function columns(
  k: Parts,
  face: Face,
  { lit, cut = true }: { cut?: boolean; lit?: number } = {}
) {
  const gap = 2;
  const margin = 3;
  const w = (face.w - margin * 2 - gap * 3) / 4;
  const out: string[] = [];
  for (let index = 0; index < 4; index += 1) {
    const r: Rect = {
      u: margin + index * (w + gap),
      v: HEAD,
      w,
      h: face.h - HEAD - margin,
    };
    // Not cut yet: where each stage will run, only scored on the plate.
    out.push(cut ? k.tray(face, r) : k.L(k.rect(face, r, 1), "faint"));
    out.push(
      index === lit
        ? k.litDot(face, r.u + 3, r.v + 3.2, 0.85)
        : k.L(k.circle(face, r.u + 3, r.v + 3.2, 0.9), cut ? "mid" : "faint"),
      k.words(
        face,
        r.u + 5.4,
        r.v + 3.2,
        [7.5, 10, 8.5, 6][index] ?? 7,
        cut ? "lo" : "faint"
      )
    );
  }
  return out.join("");
}

/** Nothing on the board yet: the board, its four columns empty, its New task button the act. */
export const board = () =>
  onSheet(
    "A project's board: its four columns, ready, working, review and done, each an empty tray with its stage mark at its head. No task is on it. The New task button in its head is lit.",
    (k, face) => [
      head(k, face, { act: "plus", lit: true, tabs: true }),
      columns(k, face),
    ]
  );

/** Not set up yet: the board's plate with no stages cut in it, only scored where they will run, the first stage's mark lit. */
export const setup = () =>
  onSheet(
    "A project's board before it is set up: a bare plate with the project's name at its head, and four faint outlines scored where its stages will be cut. The first stage's mark is lit.",
    (k, face) => [head(k, face, {}), columns(k, face, { cut: false, lit: 0 })]
  );

/** Tasks are not available: the board with its columns blank, its cable from the hub pulled out of its port. */
export const boardUnread = () =>
  cutSheet(
    "A project's board with its columns blank: no task came. Behind it the hub stands on its feet, and the cable from it lies on the ground, its plug pulled out of the board's port, which glows where it plugs in.",
    (k, face) => [head(k, face, { tabs: true }), columns(k, face)]
  );

/** Starter cards in a row along a sheet's foot, the first one lit: the act an empty page offers. */
function starters(k: Parts, face: Face, v: number, count = 3) {
  const gap = 3;
  const w = (face.w - 8 - gap * (count - 1)) / count;
  const out: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const r: Rect = { u: 4 + index * (w + gap), v, w, h: 9 };
    const first = index === 0;
    out.push(
      k.raised(face, r, 0.8, { lit: first, radius: 1.2 }),
      k.glyph(face, "chat", r.u + 3, r.v + 3, 2.2, first ? "hi" : "mid", 0.8),
      k.paragraph(
        face,
        r.u + 6,
        r.v + 2.4,
        [w * 0.55, w * 0.35],
        first ? "mid" : "lo",
        0.8
      )
    );
  }
  return out.join("");
}

/** No decision pages yet: the decisions list, its tray empty, the starters under it, the first one lit. */
export const decisions = () =>
  onSheet(
    "A project's decisions list, its tray empty: no page waits for an answer. Under it lie three starter cards that ask Caw for one, the first lit.",
    (k, face) => {
      const list: Rect = {
        u: 3,
        v: HEAD,
        w: face.w - 6,
        h: face.h - HEAD - 15,
      };
      return [
        head(k, face, { mark: "fork" }),
        k.tray(face, list),
        k.paragraph(face, list.u + 3, list.v + 3, [14, 9], "faint"),
        starters(k, face, face.h - 12),
      ];
    }
  );

/** Decisions are not available: the list blank, its cable from the hub pulled out. */
export const decisionsUnread = () =>
  cutSheet(
    "A project's decisions list, blank: no page came. Behind it the hub stands on its feet, and the cable from it lies on the ground, its plug pulled out of the list's port, which glows where it plugs in.",
    (k, face) => [
      head(k, face, { mark: "fork" }),
      k.tray(face, { u: 3, v: HEAD, w: face.w - 6, h: face.h - HEAD - 3 }),
    ]
  );

/** This decision page didn't open: the page standing, its cards' places only outlined, a warning lit in the first. */
export const decisionPageFailed = () =>
  onWindow(
    "A decision page standing with only the places of its cards outlined, nothing in them, and a warning lit in the first: the page didn't open.",
    (k, face) => [
      k.glyph(face, "fork", 3.4, 3.4, 2.8, "mid"),
      k.words(face, 6.6, 3.4, 22, "mid"),
      k.divider(face, 0, 6.4, face.w, "lo"),
      k.L(k.rect(face, { u: 3, v: 9, w: face.w - 6, h: 18 }, 1.2), "faint"),
      k.L(
        k.rect(face, { u: 3, v: 30, w: face.w - 6, h: face.h - 33 }, 1.2),
        "faint"
      ),
      k.glyph(face, "alert", face.w / 2, 18, 8, "lit"),
    ],
    { pane: { x: 0, left: 30, w: 60, h: 50, t: 2.4, foot: 1.4 } }
  );

/** The ledger of a project's routines: a time ruler across its head, its rows' dividers, and nothing scheduled. */
function ledger(k: Parts, face: Face) {
  const rows = 5;
  const out: string[] = [];
  const left = 26;
  const ruler: Rect = { u: 3, v: HEAD, w: face.w - 6, h: 4 };
  out.push(k.L(k.rect(face, ruler, 0.6), "lo"));
  for (let hour = 0; hour <= 12; hour += 1) {
    const u = left + ((ruler.w - left) * hour) / 12;
    const major = hour % 3 === 0;
    out.push(
      k.stroke(
        face,
        [
          [u, ruler.v + ruler.h],
          [u, ruler.v + ruler.h - (major ? 1.6 : 0.8)],
        ],
        major ? "mid" : "lo"
      )
    );
  }
  out.push(k.words(face, ruler.u + 2, ruler.v + 2, 12, "lo"));
  const rowH = (face.h - HEAD - 7) / rows;
  for (let index = 1; index <= rows; index += 1) {
    out.push(k.divider(face, 3, ruler.v + ruler.h + index * rowH, face.w - 6));
  }
  out.push(
    k.stroke(
      face,
      [
        [left, ruler.v + ruler.h],
        [left, ruler.v + ruler.h + rows * rowH],
      ],
      "faint"
    )
  );
  return out.join("");
}

/** No routines yet: the routines ledger, its hours ruled and nothing on them, Create routine the act. */
export const routines = () =>
  onSheet(
    "A project's routines: a ledger with the day's hours ruled across its head and its rows empty, nothing scheduled to run. The Create routine button in its head is lit.",
    (k, face) => [
      head(k, face, { mark: "clock", act: "plus", lit: true }),
      ledger(k, face),
    ]
  );

/** Routines are not available: the ledger blank, its cable from the hub pulled out. */
export const routinesUnread = () =>
  cutSheet(
    "A project's routines ledger, blank: none came. Behind it the hub stands on its feet, and the cable from it lies on the ground, its plug pulled out of the ledger's port, which glows where it plugs in.",
    (k, face) => [head(k, face, { mark: "clock" }), ledger(k, face)]
  );

/** No sources connected: the sources ledger, its two columns headed and nothing under them, Connect the act. */
export const sources = () =>
  onSheet(
    "The sources a project's routines can watch: a ledger with its service and source columns headed and nothing under them, no source connected. The Connect button in its head is lit.",
    (k, face) => {
      const band: Rect = { u: 3, v: HEAD, w: face.w - 6, h: 4 };
      const split = band.u + band.w * 0.38;
      return [
        head(k, face, { mark: "hook", act: "link", lit: true }),
        k.tray(face, {
          ...band,
          v: band.v + band.h,
          h: face.h - HEAD - band.h - 3,
        }),
        k.L(k.rect(face, band, 0.6), "lo"),
        k.words(face, band.u + 2.5, band.v + 2, 9, "lo"),
        k.words(face, split + 2.5, band.v + 2, 7, "lo"),
        k.stroke(face, [
          [split, band.v],
          [split, band.v + band.h],
        ]),
      ];
    }
  );

/** This view didn't open: the view's page, its blocks only scored, a warning lit at its middle. */
export const viewFailed = () =>
  onSheet(
    "A project's view that didn't open: its page with the places of its blocks only scored and nothing in them, a warning glyph lit at its middle.",
    (k, face) => {
      const half = (face.w - 9) / 2;
      const low = face.h - HEAD - 24;
      return [
        head(k, face, { mark: "grid" }),
        ...[
          { u: 3, v: HEAD, w: face.w - 6, h: 18 },
          { u: 3, v: HEAD + 21, w: half, h: low },
          { u: 6 + half, v: HEAD + 21, w: half, h: low },
        ].map((r) => k.L(k.rect(face, r, 1), "faint")),
        k.glyph(face, "alert", face.w / 2, HEAD + 9, 7, "lit"),
      ];
    }
  );
