/**
 * The capture `bun run bones` (scripts/bones.ts) runs on /dev/bones, in the
 * browser, under one viewport at a time: each piece drawn by its fixture in
 * a box whose width it sweeps, one px at a time from the piece's narrowest
 * (Piece.svelte `narrowest`, else the script's), read at every width with
 * boneyard's snapshot (ink-bones.ts). It answers, per piece:
 *
 * - its layers: the widths where its layout holds, a new one wherever a
 *   bone appears or goes, changes kind, or stops moving on one line in the
 *   box's width, each with its captures at both ends; except where all that
 *   differs is the lines its runs of words set (a line wraps, a truncated
 *   line stops growing) and every other bone stands where those lines move
 *   it, which is a wrap of the layer before: only the runs' own lines are
 *   kept there (draw.ts `Wrap`);
 * - per layer, each run of words: its line step, and what one more and one
 *   fewer line moved (the run's words grown or cut until it sets one more
 *   or one fewer line, read again, and put back);
 * - per layer, a list's two rows (`data-bones-row`), whose first is the row
 *   the skeleton repeats;
 * - per capture, where the part that takes its place's extra height stands
 *   (`data-bones-stretch`);
 * - its natural width, in a box that does not narrow it, and its least
 *   width, in a box as narrow as its content allows (min-content);
 * - a digest of every width's layout, so the script can tell whether two
 *   viewports draw it alike.
 *
 * Each piece is read at rest: its animations and transitions that end are
 * put at their end first (`rest`).
 *
 * A piece whose layout is written a frame after its width changes (Piece
 * `settle`: a masonry whose lanes a frameObserver counts from its width) is
 * read at each width once that layout has landed: frame-observer.ts answers
 * a width change in the frame after the delivery that heard it, and what it
 * writes may be heard again, so the capture waits for an answer of its own
 * from the same frames (`readNext`), applies Svelte's pending writes, and
 * reads again until two readings agree. A piece that does not ask is read
 * the moment its width is set, as before.
 */

import { normalizeBone } from "boneyard-js";
import { flushSync } from "svelte";
import type {
  Bone,
  Capture,
  CaptureSet,
  Growth,
  LayerModel,
  Lines,
  ListModel,
  RunModel,
  Wrap,
} from "#lib/components/ui/skeleton/bones/draw.js";
import { linePx, predict } from "#lib/components/ui/skeleton/bones/draw.js";
import {
  Clips,
  inkLines,
  ownTexts,
} from "#lib/components/ui/skeleton/fixtures/ink.js";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { type RunBones, snapshotRuns } from "./ink-bones.js";

/** What the capture answers for one piece under one viewport. */
export interface PieceCapture {
  breakpoints: Record<string, Capture>;
  /** One layout digest per swept width, narrowest first. */
  digests: string[];
  layers: LayerModel[];
  /** Its least width: the narrowest its box can lay it out, its min-content. */
  least: number;
  natural: number;
}

declare global {
  interface Window {
    __bonesCapture?: (
      from: number,
      to: number
    ) => Promise<Record<string, PieceCapture>>;
  }
}

/** Within this many px of the line through a layer's ends, a coordinate keeps the layer: boneyard rounds tops and heights to whole px, so a line read at its two rounded ends stands up to 1px off its rounded middle. */
const TOLERANCE = 1;
/** How many words a run may be grown or cut by to set one more or one fewer line. */
const MOST_WORDS = 400;
/** How many rounds of frames a settling piece may take to stand still after a change. */
const SETTLE_MOST = 12;
const SPACES = /\s+/u;
/** A run's last word and the spaces around it. */
const LAST_WORD = /\s*\S+\s*$/u;

interface Shot {
  bones: Bone[];
  height: number;
  runs: RunBones[];
  stretch?: [number, number];
  width: number;
}

interface Fixture {
  box: HTMLElement;
  name: string;
  /** The narrowest box it is drawn in, px. */
  narrowest: number;
  /** Its layout is written a frame after its width changes. */
  settle: boolean;
  target: Element;
}

/**
 * Every animation and transition under the piece that ends, at its end: a
 * piece is read where it comes to rest, never partway through its entrance
 * (a card rising into its place) or a change's transition. A loop (a
 * status glyph's frames, the light) runs on.
 */
function rest(target: Element): void {
  for (const animation of target.getAnimations({ subtree: true })) {
    if (
      animation.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY
    ) {
      animation.finish();
    }
  }
}

function shot(target: Element, name: string): Shot {
  rest(target);
  const { result, runs } = snapshotRuns(target, name);
  const taken: Shot = {
    width: result.width,
    height: result.height,
    runs,
    bones: result.bones.map((any) => {
      const b = normalizeBone(any);
      const bone: Bone = [b.x, b.y, b.w, b.h, b.r];
      if (b.c) {
        bone.push(true);
      }
      return bone;
    }),
  };
  const stretch = target.querySelector("[data-bones-stretch]");
  if (stretch) {
    const { top } = target.getBoundingClientRect();
    const r = stretch.getBoundingClientRect();
    taken.stretch = [Math.round(r.top - top), Math.round(r.bottom - top)];
  }
  return taken;
}

/** Svelte's writes and the observers' answers of one change have landed: a frameObserver answer of its own from the same frames. */
const answered = () =>
  new Promise<void>((resolve) => {
    const site = frameObserver(() => {
      site.disconnect();
      resolve();
    });
    site.readNext();
  });

/**
 * The piece read once what a change wrote has landed: for a settling piece,
 * after the frames its observers answer in, until two readings agree; for
 * any other, at once.
 */
async function read(f: Fixture): Promise<Shot> {
  let was = shot(f.target, f.name);
  if (!f.settle) {
    return was;
  }
  let before = digestOf(was);
  for (let k = 0; k < SETTLE_MOST; k += 1) {
    await answered();
    flushSync();
    const now = shot(f.target, f.name);
    const after = digestOf(now);
    if (after === before) {
      return now;
    }
    was = now;
    before = after;
  }
  throw new Error(
    `"${f.name}" still moved ${SETTLE_MOST} rounds of frames after a change at ${was.width}px`
  );
}

/** The piece at `width` px of box width, read once it has landed there. */
function at(f: Fixture, width: number): Promise<Shot> {
  f.box.style.width = `${width}px`;
  return read(f);
}

/** A bone's box in px. */
const px = (b: Bone, width: number): [number, number, number, number] => [
  (b[0] * width) / 100,
  b[1],
  (b[2] * width) / 100,
  b[3],
];

/** One reading's layout, rounded: what the viewports' readings are told apart by. */
const digestOf = (s: Shot): string =>
  JSON.stringify([
    s.height,
    s.stretch ?? null,
    s.bones.map((b) => px(b, s.width).map(Math.round)),
  ]);

/** The layout's structure: what a layer holds the same at every width. */
const structure = (s: Shot): string =>
  `${s.stretch ? "s" : ""}${s.bones.map((b) => `${b[4]}${b[5] ? "c" : ""}`).join(",")}`;

/** The structure with each run's lines left out: what a wrap holds the same as its layer. */
const frame = (s: Shot): string => {
  const lines = new Set(
    s.runs.flatMap((run) =>
      Array.from({ length: run.count }, (_, k) => run.first + k)
    )
  );
  return `${s.runs.length}|${s.stretch ? "s" : ""}${s.bones
    .filter((_, i) => !lines.has(i))
    .map((b) => `${b[4]}${b[5] ? "c" : ""}`)
    .join(",")}`;
};

/** Whether `mid` lies within the tolerance of the line from `p` to `q`, at `t` along it. */
const near = (p: number, q: number, mid: number, t: number): boolean =>
  Math.abs(p + (q - p) * t - mid) <= TOLERANCE;

/** Every coordinate of `mid`'s bones lies on the line from `one`'s to `two`'s. */
function between(one: Shot, two: Shot, mid: Shot): boolean {
  const span = two.width - one.width;
  const t = span === 0 ? 0 : (mid.width - one.width) / span;
  if (!near(one.height, two.height, mid.height, t)) {
    return false;
  }
  if (
    one.stretch &&
    two.stretch &&
    mid.stretch &&
    !(
      near(one.stretch[0], two.stretch[0], mid.stretch[0], t) &&
      near(one.stretch[1], two.stretch[1], mid.stretch[1], t)
    )
  ) {
    return false;
  }
  return one.bones.every((p, i) => {
    const q = two.bones[i];
    const m = mid.bones[i];
    if (!(q && m)) {
      return false;
    }
    const pp = px(p, one.width);
    const qq = px(q, two.width);
    const mm = px(m, mid.width);
    return pp.every((c, k) => near(c, qq[k] ?? c, mm[k] ?? c, t));
  });
}

/** Every coordinate of every sample between `a` and `b` lies on their line. */
function collinear(samples: Shot[], a: number, b: number): boolean {
  const one = samples[a];
  const two = samples[b];
  if (!(one && two)) {
    return false;
  }
  return samples.slice(a + 1, b).every((mid) => between(one, two, mid));
}

/** The sweep cut into stretches of one layout: [first index, last index]. */
function layersOf(samples: Shot[]): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (let j = 1; j <= samples.length; j += 1) {
    const next = samples[j];
    const head = samples[start];
    const keeps =
      next &&
      head &&
      structure(next) === structure(head) &&
      collinear(samples, start, j);
    if (!keeps) {
      out.push([start, j - 1]);
      start = j;
    }
  }
  return out;
}

/** The run's lines in sight under the piece, read on the layout as it stands. */
const linesOf = (run: Element, target: Element): number =>
  inkLines(run, new Clips(target)).length;

/**
 * Sets the run to `want` lines in sight by growing its last words or
 * cutting them, a word at a time; answers how to put it back, or null
 * where no number of words sets it so (a truncated line, a word longer
 * than its box, lines under a box that clips them).
 */
function setLines(
  run: Element,
  target: Element,
  want: number
): (() => void) | null {
  const texts = ownTexts(run);
  const kept = texts.map((t) => t.data);
  const restore = () => {
    texts.forEach((t, k) => {
      t.data = kept[k] ?? t.data;
    });
  };
  const words = texts
    .map((t) => t.data)
    .join(" ")
    .trim()
    .split(SPACES);
  let count = linesOf(run, target);
  for (let k = 0; k < MOST_WORDS && count !== want; k += 1) {
    if (count < want) {
      const last = texts.at(-1);
      if (!last) {
        break;
      }
      last.data += ` ${words[k % words.length]}`;
    } else {
      const last = texts.findLast((t) => t.data.trim());
      if (!last) {
        break;
      }
      last.data = last.data.replace(LAST_WORD, "");
    }
    count = linesOf(run, target);
  }
  if (count !== want) {
    restore();
    return null;
  }
  return restore;
}

/** Each list row's box, relative to the piece. */
function rowsOf(target: Element): [number, number][] {
  const { top } = target.getBoundingClientRect();
  return [...target.querySelectorAll("[data-bones-row]")].map((row) => {
    const r = row.getBoundingClientRect();
    return [r.top - top, r.bottom - top];
  });
}

/** A run's lines in a shot, from its line `from` on: [x, w] px. */
const linesIn = (s: Shot, run: RunBones, from = 0): [number, number][] =>
  s.bones
    .slice(run.first + from, run.first + run.count)
    .map((b) => [linePx(b[0], s.width), linePx(b[2], s.width)]);

/** The bones that moved, as spans of neighbours that moved alike: [first, how many, dy, dh]. */
function spans(moved: [number, number, number][]): Growth["moves"] {
  const out: Growth["moves"] = [];
  for (const [i, dy, dh] of moved) {
    const last = out.at(-1);
    if (last && last[0] + last[1] === i && last[2] === dy && last[3] === dh) {
      last[1] += 1;
    } else {
      out.push([i, 1, dy, dh]);
    }
  }
  return out;
}

/** What one more or one fewer line moved, read at the layer's first width: [index, dy, dh] for each other bone. */
function movedBy(
  before: Shot,
  after: Shot,
  here: RunBones,
  by: 1 | -1
): [number, number, number][] {
  const moves: [number, number, number][] = [];
  before.bones.forEach((b, i) => {
    if (i >= here.first && i < here.first + here.count) {
      return;
    }
    const j = i < here.first ? i : i + by;
    const a = after.bones[j];
    if (a && (a[1] !== b[1] || a[3] !== b[3])) {
      moves.push([i, a[1] - b[1], a[3] - b[3]]);
    }
  });
  return moves;
}

/** How a list's two rows moved: [dy, dh] of each. */
function rowsMoved(
  before: [number, number][],
  after: [number, number][]
): Growth["rows"] {
  const [r1, r2] = before;
  const [s1, s2] = after;
  if (!(r1 && r2 && s1 && s2)) {
    return undefined;
  }
  return [
    s1[0] - r1[0],
    s1[1] - s1[0] - (r1[1] - r1[0]),
    s2[0] - r2[0],
    s2[1] - s2[0] - (r2[1] - r2[0]),
  ];
}

/** Run `k` set to `want` lines at one width: what it read so, and the run as it stood; null where no words set it so. */
async function grownAt(
  fixture: Fixture,
  before: Shot,
  k: number,
  want: number
): Promise<{ after: Shot; here: RunBones; rows: [number, number][][] } | null> {
  const { target } = fixture;
  const here = before.runs[k];
  const rowsBefore = rowsOf(target);
  const restore = here ? setLines(here.run, target, want) : null;
  if (!(here && restore)) {
    return null;
  }
  const after = await read(fixture);
  const rowsAfter = rowsOf(target);
  restore();
  if (fixture.settle) {
    await read(fixture);
  }
  return { after, here, rows: [rowsBefore, rowsAfter] };
}

/** How many of the grown state's first lines stand as the layer's captures hold them at both its ends. */
function keptLines(lines: Lines, run: RunBones, ends: [Shot, Shot]): number {
  const captured = ends.map((end) => linesIn(end, run));
  const holds = (n: number) =>
    captured.every((end, e) => {
      const line = lines[n];
      const was = end[n];
      return (
        line !== undefined &&
        was !== undefined &&
        line[e * 2] === was[0] &&
        line[e * 2 + 1] === was[1]
      );
    });
  let kept = 0;
  while (kept < lines.length - 1 && holds(kept)) {
    kept += 1;
  }
  return kept;
}

/**
 * What one more or one fewer line in run `k` moved, at the layer's two
 * widths. `ends` are the layer's two captures, which the drawing reads
 * the run's kept lines from.
 */
async function growth(
  fixture: Fixture,
  k: number,
  by: 1 | -1,
  base: Shot,
  ends: [Shot, Shot]
): Promise<Growth | undefined> {
  const run = base.runs[k];
  const want = (run?.count ?? 0) + by;
  if (!run || want < 1) {
    return undefined;
  }
  /** The run's lines in the grown state at each end. */
  const grown: [number, number][][] = [];
  let moved: Omit<Growth, "kept" | "lines"> | undefined;
  for (const [n, end] of ends.entries()) {
    const before = n === 0 ? base : await at(fixture, end.width);
    const set = await grownAt(fixture, before, k, want);
    if (!set || set.after.bones.length !== before.bones.length + by) {
      return undefined;
    }
    grown.push(linesIn(set.after, { ...set.here, count: want }));
    if (n === 0) {
      const [rowsBefore = [], rowsAfter = []] = set.rows;
      const rows = rowsMoved(rowsBefore, rowsAfter);
      moved = {
        dH: set.after.height - before.height,
        moves: spans(movedBy(before, set.after, set.here, by)),
        ...(rows ? { rows } : {}),
      };
    }
  }
  const [one, two] = grown;
  if (!(moved && one)) {
    return undefined;
  }
  const lines: Lines = one.map((l, i) => {
    const end = two?.[i] ?? l;
    return [l[0], l[1], end[0], end[1]];
  });
  // The words grow or are cut at the run's end: its first lines stand as
  // captured, which the drawing reads from the captures.
  const kept = keptLines(lines, run, ends);
  return { ...moved, kept, lines: lines.slice(kept) };
}

function pitchOf(run: Element): number {
  const style = getComputedStyle(run);
  const line = Number.parseFloat(style.lineHeight);
  return Number.isFinite(line) ? line : Number.parseFloat(style.fontSize) * 1.2;
}

function listOf(target: Element, base: Shot): ListModel | undefined {
  const rows = rowsOf(target);
  const [r1, r2] = rows;
  // A list's skeleton repeats its first row down the column: rows laid out
  // side by side (a grid's tiles) are no list, captured as they stand.
  if (rows.length !== 2 || !(r1 && r2) || r2[0] < r1[1] - 0.5) {
    return undefined;
  }
  const within = (row: [number, number]) =>
    base.bones
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => b[1] >= row[0] - 0.5 && b[1] + b[3] <= row[1] + 0.5)
      .map(({ i }) => i);
  return { rows: [r1, r2], row: within(r1), second: within(r2) };
}

/** Where each bone stands up and down: what a wrap moves, beside the structure. */
const rows = (s: Shot): string =>
  `${structure(s)}|${s.height}|${s.bones.map((b) => `${b[1]},${b[3]}`).join(";")}`;

/** Chrome lays boxes out in 64ths of a px (LayoutUnit). */
const LAYOUT_UNIT = 1 / 64;

/**
 * The box width, to a 64th of a px, where the layout read at `below` px
 * gives way to the one at `above` (a line wraps at its words' own width,
 * which is no whole px).
 */
async function threshold(
  fixture: Fixture,
  below: number,
  above: number
): Promise<number> {
  const was = rows(await at(fixture, below));
  let lo = below;
  let hi = above;
  while (hi - lo > LAYOUT_UNIT) {
    const mid = (lo + hi) / 2;
    if (rows(await at(fixture, mid)) === was) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
}

/** A capture as the file keeps it. */
const captureOf = (s: Shot): Capture => ({
  width: s.width,
  height: s.height,
  bones: s.bones,
  ...(s.stretch ? { stretch: s.stretch } : {}),
});

/** Within the tolerance of each other. */
const close = (p: number, q: number) => Math.abs(p - q) <= TOLERANCE;

/** A run's lines through two captures: [x, w] px at the first, then at the second. */
const linesThrough = (one: Shot, two: Shot, k: number): Lines | null => {
  const r1 = one.runs[k];
  const r2 = two.runs[k];
  if (!(r1 && r2) || r1.count !== r2.count) {
    return null;
  }
  const end = linesIn(two, r2);
  return linesIn(one, r1).map((l, n) => {
    const e = end[n] ?? l;
    return [l[0], l[1], e[0], e[1]];
  });
};

/** The layer's own model sets these lines for run `run` at both ends, within the tolerance. */
function layerSets(
  plain: (ReturnType<typeof predict> | null)[],
  run: RunModel,
  lines: Lines
): boolean {
  return (
    lines.length === run.count &&
    plain.every((drawn, e) =>
      lines.every((line, n) => {
        const box = drawn?.boxes[run.first + n];
        return (
          box !== undefined &&
          close(line[e * 2] ?? 0, box[0]) &&
          close(line[e * 2 + 1] ?? 0, box[2])
        );
      })
    )
  );
}

/** The layer's model, with the wrap's runs set as it sets them, draws `s` within the tolerance. */
function drawsAs(
  layer: LayerModel,
  set: CaptureSet,
  wrap: Wrap,
  s: Shot
): boolean {
  const drawn = predict(layer, set, s.width, wrap);
  if (
    !drawn ||
    drawn.boxes.length !== s.bones.length ||
    !close(drawn.height, s.height)
  ) {
    return false;
  }
  return s.bones.every((b, i) => {
    const box = drawn.boxes[i];
    return (
      box !== undefined && px(b, s.width).every((c, n) => close(c, box[n] ?? c))
    );
  });
}

/** The stretching part stands at `s` where the layer's captures put it. */
function stretchHolds(layer: LayerModel, set: CaptureSet, s: Shot): boolean {
  const one = set.breakpoints[layer.from]?.stretch;
  const two = set.breakpoints[layer.to]?.stretch ?? one;
  if (!(one && two && s.stretch)) {
    return true;
  }
  const span = layer.to - layer.from;
  const t = span === 0 ? 0 : (s.width - layer.from) / span;
  return (
    near(one[0], two[0], s.stretch[0], t) &&
    near(one[1], two[1], s.stretch[1], t)
  );
}

/**
 * The stretch from `one` to `two` as a wrap of `layer` (its first capture
 * `head`): where it holds the layer's structure but for its runs' lines,
 * and every bone stands where the layer's model, with those runs set as
 * they stand here, draws it at both its ends. The runs it keeps are those
 * whose lines differ from the layer's own; null where it is no wrap.
 */
function wrapOf(
  layer: LayerModel,
  set: CaptureSet,
  head: Shot,
  one: Shot,
  two: Shot
): Wrap | null {
  if (frame(one) !== frame(head) || frame(two) !== frame(head)) {
    return null;
  }
  const plain = [one, two].map((s) => predict(layer, set, s.width));
  const runs: [number, Lines][] = [];
  for (const [k, run] of layer.runs.entries()) {
    const lines = linesThrough(one, two, k);
    // A count the layer's model cannot set is no wrap.
    const settable =
      lines?.length === run.count ||
      Boolean((lines?.length ?? 0) > run.count ? run.more : run.less);
    if (!(lines && settable)) {
      return null;
    }
    if (!layerSets(plain, run, lines)) {
      runs.push([k, lines]);
    }
  }
  const wrap: Wrap = { from: one.width, to: two.width, runs };
  const holds = [one, two].every(
    (s) => drawsAs(layer, set, wrap, s) && stretchHolds(layer, set, s)
  );
  return holds ? wrap : null;
}

/** A layer's model at its first capture: its runs' growth and a list's rows. */
async function layerAt(
  fixture: Fixture,
  one: Shot,
  two: Shot,
  at_: number | null
): Promise<LayerModel> {
  const { target } = fixture;
  const base = await at(fixture, one.width);
  const list = listOf(target, base);
  const ends: [Shot, Shot] = [one, two];
  const runs: RunModel[] = [];
  for (const [k, run] of base.runs.entries()) {
    const model: RunModel = {
      first: run.first,
      count: run.count,
      pitch: pitchOf(run.run),
    };
    const more = await growth(fixture, k, 1, base, ends);
    if (more) {
      model.more = more;
    }
    await at(fixture, one.width);
    const less = await growth(fixture, k, -1, base, ends);
    if (less) {
      model.less = less;
    }
    await at(fixture, one.width);
    runs.push(model);
  }
  return {
    ...(at_ === null || at_ === one.width ? {} : { at: at_ }),
    from: one.width,
    to: two.width,
    runs,
    ...(list ? { list } : {}),
  };
}

async function capturePiece(
  fixture: Fixture,
  samples: Shot[]
): Promise<Omit<PieceCapture, "least" | "natural">> {
  const breakpoints: Record<string, Capture> = {};
  const layers: LayerModel[] = [];
  /** The layer that later stretches may be wraps of, and its first capture. */
  let open: { layer: LayerModel; head: Shot } | null = null;
  let before: [Shot, Shot] | null = null;
  for (const [a, b] of layersOf(samples)) {
    const one = samples[a];
    const two = samples[b];
    if (!(one && two)) {
      continue;
    }
    // Where the stretch before held its rows still and this one moves them,
    // the change is a wrap: found to the sub-px it happens at. A change in
    // a stretch whose rows move with the width (a picture held at its
    // ratio) or one that moves nothing up or down (a word stops being cut)
    // has no such point, and starts at its first whole px.
    const wraps =
      before !== null &&
      rows(before[0]) === rows(before[1]) &&
      rows(before[1]) !== rows(one);
    const at_ =
      wraps && before
        ? await threshold(fixture, before[1].width, one.width)
        : null;
    before = [one, two];
    const set: CaptureSet = { breakpoints, layers: [], media: null };
    const wrap = open ? wrapOf(open.layer, set, open.head, one, two) : null;
    if (open && wrap) {
      // A wrap even where no run sets other lines: the layer's own drawing
      // holds only the widths it was measured in, where its runs' grown
      // lines are true.
      if (at_ !== null && at_ !== one.width) {
        wrap.at = at_;
      }
      open.layer.wraps = [...(open.layer.wraps ?? []), wrap];
      continue;
    }
    breakpoints[one.width] = captureOf(one);
    breakpoints[two.width] = captureOf(two);
    const layer = await layerAt(fixture, one, two, at_);
    layers.push(layer);
    open = { layer, head: one };
  }
  return { breakpoints, layers, digests: samples.map(digestOf) };
}

/**
 * Whether the page's address asks for this piece: `?pieces=a,b` names the
 * pieces to read (`bun run bones a b`), each with its empty state; none
 * named reads them all.
 */
function asked(name: string): boolean {
  const pieces = new URLSearchParams(location.search).get("pieces");
  if (!pieces) {
    return true;
  }
  return pieces
    .split(",")
    .some((piece) => name === piece || name === `${piece}.empty`);
}

/**
 * Sweeps every piece asked for from its narrowest (`from` where it names
 * none) to `to` px of box width.
 */
async function capture(
  from: number,
  to: number
): Promise<Record<string, PieceCapture>> {
  const fixtures: Fixture[] = [
    ...document.querySelectorAll<HTMLElement>("[data-bones-piece]"),
  ].flatMap((box) => {
    const target = box.firstElementChild;
    const name = box.dataset.bonesPiece;
    const narrowest = Number(box.dataset.bonesNarrowest) || from;
    // A piece not asked for leaves the page's layout: each frame a
    // settling piece waits for lays out only the pieces being read.
    if (!(name && asked(name))) {
      box.hidden = true;
    }
    return target && name && asked(name)
      ? [
          {
            box,
            name,
            target,
            narrowest,
            settle: box.dataset.bonesSettle !== undefined,
          },
        ]
      : [];
  });
  const samples = new Map<string, Shot[]>(fixtures.map((f) => [f.name, []]));
  const start = Math.min(from, ...fixtures.map((f) => f.narrowest));
  for (let width = start; width <= to; width += 1) {
    const here = fixtures.filter((f) => f.narrowest <= width);
    for (const f of here) {
      f.box.style.width = `${width}px`;
    }
    // Every settling piece's frames at once: each width's change is heard
    // by all of them in the same delivery.
    const read_ = await Promise.all(here.map(read));
    here.forEach((f, k) => {
      const s = read_[k];
      if (s) {
        samples.get(f.name)?.push(s);
      }
    });
  }
  const out: Record<string, PieceCapture> = {};
  for (const f of fixtures) {
    const captured = await capturePiece(f, samples.get(f.name) ?? []);
    /** The piece's width in a box sized to its content (`max-content`, `min-content`). */
    const widthIn = async (size: string) => {
      f.box.style.width = size;
      if (f.settle) {
        await read(f);
      }
      return (
        Math.round(f.target.getBoundingClientRect().width / LAYOUT_UNIT) *
        LAYOUT_UNIT
      );
    };
    const natural = await widthIn("max-content");
    const least = await widthIn("min-content");
    f.box.style.width = "";
    out[f.name] = { ...captured, least, natural };
  }
  return out;
}

export function installCapture(): void {
  window.__bonesCapture = capture;
}
