/**
 * The capture's measure: boneyard's `snapshotBones`, with every run of words
 * boned at its ink instead of at its box, and every bone cut to what the
 * piece shows.
 *
 * boneyard bones each leaf at `getBoundingClientRect()`, its border box. For
 * an element of words that box is its line boxes: the whole line height
 * (the leading above the capitals and below the baseline included) and, for
 * a block, the whole width of its column. Lines set solid, as the type roles
 * set them (`type-label` 14px on a 20px line, `type-meta` 12px on 16px, no
 * gap between), give boxes that touch, so a row's name and its meta were
 * one 36px bar where the words stand 9px apart. Here each run of words
 * (skeleton/bones/ink.ts) is left out of boneyard's walk and boned once per
 * line it sets in sight: from its capitals' top down to its baseline,
 * across the words it holds, cut to the boxes that clip it. A run drawn on
 * a surface of its own (a pill of words) keeps that surface as a container
 * bone under it.
 *
 * boneyard also bones a leaf at its whole box where a box round it clips it
 * (a status glyph's strip of frames, scrolled through its window by an
 * animation; an output cut at 96px with every line under the cut), and a
 * button as one box whatever it holds. So each box that clips what it holds,
 * and each button laid out as a row (ink.ts `isWalkedControl`), is a
 * section: left out of the walk that holds it and walked on its own, its
 * own surface boned where it has one and what it holds cut to what it shows.
 * What is hidden from sight (`sr-only`, clipped to a px) is left out.
 *
 * The capture on /dev/bones (capture.ts) reads every piece with it, and
 * learns from it which bones are which run's lines.
 */

import type { Bone, SkeletonResult, SnapshotConfig } from "boneyard-js";
import { normalizeBone, snapshotBones } from "boneyard-js";
import {
  Clips,
  clipsAway,
  findRuns,
  inkLines,
  isBox,
  isWalkedControl,
  meet,
  type Rect,
  shown,
  surfaced,
} from "#lib/components/ui/skeleton/bones/ink.js";

/** What marks a run while boneyard walks past it. */
const RUN = "data-ink-run";
/** What marks a section while the walk that holds it passes it. */
const SECTION = "data-ink-section";
/** What marks a part hidden from sight while the walk passes it. */
const HIDDEN = "data-ink-hidden";

/** boneyard's leaf tags: one bone while all they hold is inline. */
const LEAF_TAGS: ReadonlySet<string> = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "td",
  "th",
]);

/** Where one run's line bones stand in the result's bones. */
export interface RunBones {
  /** How many lines it sets. */
  count: number;
  /** Its first line's index in `bones`. */
  first: number;
  /** The run's element. */
  run: Element;
}

/** The snapshot, and where each run's lines stand in it. */
export function snapshotRuns(
  root: Element,
  name = "component",
  config?: SnapshotConfig
): { result: SkeletonResult; runs: RunBones[] } {
  const clips = new Clips(root);
  const runs = findRuns(root, config);
  const isRun = new Set(runs);
  const sections: Element[] = [];
  const hidden: Element[] = [];
  for (const child of root.children) {
    findSections(child, config, isRun, sections, hidden);
  }
  for (const part of hidden) {
    part.setAttribute(HIDDEN, "");
  }
  for (const run of runs) {
    run.setAttribute(RUN, "");
  }
  for (const section of sections) {
    section.setAttribute(SECTION, "");
  }
  try {
    const walk: SnapshotConfig = {
      ...config,
      excludeSelectors: [
        ...(config?.excludeSelectors ?? []),
        `[${RUN}]`,
        `[${SECTION}]`,
        `[${HIDDEN}]`,
      ],
    };
    const result = snapshotBones(root, name, walk);
    const frame = root.getBoundingClientRect();
    for (const section of sections) {
      result.bones.push(...sectionBones(section, frame, clips, walk, name));
    }
    const placed: RunBones[] = [];
    for (const run of runs) {
      const { surface, lines } = runBones(run, frame, clips);
      if (surface) {
        result.bones.push(surface);
      }
      placed.push({ run, first: result.bones.length, count: lines.length });
      result.bones.push(...lines);
    }
    return { result, runs: placed };
  } finally {
    for (const run of runs) {
      run.removeAttribute(RUN);
    }
    for (const section of sections) {
      section.removeAttribute(SECTION);
    }
    for (const part of hidden) {
      part.removeAttribute(HIDDEN);
    }
  }
}

/**
 * The sections under `node`, in document order, walked as boneyard walks:
 * past what it leaves out and the leaves it bones whole; and the parts
 * hidden from sight on the way.
 */
function findSections(
  node: Element,
  config: SnapshotConfig | undefined,
  isRun: ReadonlySet<Element>,
  out: Element[],
  hidden: Element[]
): void {
  if (!shown(node) || isRun.has(node)) {
    return;
  }
  if (clipsAway(node)) {
    hidden.push(node);
    return;
  }
  if (isBox(node)) {
    return;
  }
  const tag = node.tagName.toLowerCase();
  if (
    config?.excludeTags?.includes(tag) ||
    config?.excludeSelectors?.some((selector) => node.matches(selector))
  ) {
    return;
  }
  const children = [...node.children].filter(shown);
  const inline = children.every((child) => {
    const { display } = getComputedStyle(child);
    return display === "inline" || display === "contents";
  });
  if (children.length === 0 || (LEAF_TAGS.has(tag) && inline)) {
    return;
  }
  const style = getComputedStyle(node);
  if (
    style.overflowX !== "visible" ||
    style.overflowY !== "visible" ||
    isWalkedControl(node)
  ) {
    out.push(node);
  }
  for (const child of children) {
    findSections(child, config, isRun, out, hidden);
  }
}

/** A section's own surface, where it has one, then what it holds, each cut to what it shows. */
function sectionBones(
  section: Element,
  frame: DOMRect,
  clips: Clips,
  walk: SnapshotConfig,
  name: string
): Bone[] {
  const out: Bone[] = [];
  const box = section.getBoundingClientRect();
  if (surfaced(getComputedStyle(section))) {
    const own = cut(
      {
        left: box.left,
        top: box.top,
        right: box.right,
        bottom: box.bottom,
      },
      clips.of(section)
    );
    if (own) {
      out.push(bone(frame, own, radiusOf(section), true));
    }
  }
  const clip = clips.inside(section);
  for (const any of snapshotBones(section, name, walk).bones) {
    const b = normalizeBone(any);
    const left = box.left + (b.x * box.width) / 100;
    const top = box.top + b.y;
    const seen = cut(
      {
        left,
        top,
        right: left + (b.w * box.width) / 100,
        bottom: top + b.h,
      },
      clip
    );
    if (seen) {
      out.push(bone(frame, seen, b.r, b.c === true));
    }
  }
  return out;
}

/** A box cut to a clip; null where under a px of it shows, as boneyard drops a box under a px. */
function cut(box: Rect, clip: Rect | null): Rect | null {
  const seen = meet(clip, box) ?? box;
  return seen.right - seen.left >= 1 && seen.bottom - seen.top >= 1
    ? seen
    : null;
}

/** A container's corner as boneyard reads it: its top left radius, px. */
function radiusOf(node: Element): number {
  return Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 8;
}

/** The run's surface, when it has one, and one bone per line it sets in sight. */
function runBones(
  run: Element,
  frame: DOMRect,
  clips: Clips
): { surface: Bone | null; lines: Bone[] } {
  const box = run.getBoundingClientRect();
  const style = getComputedStyle(run);
  const seen = surfaced(style)
    ? cut(
        { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
        clips.of(run)
      )
    : null;
  const surface = seen ? bone(frame, seen, 8, true) : null;
  const lines = inkLines(run, clips).map((line) =>
    bone(
      frame,
      { left: line.left, top: line.top, right: line.right, bottom: line.base },
      8,
      false
    )
  );
  return { surface, lines };
}

/** A bone in boneyard's units: x and width in % of the frame, y and height in px. */
function bone(
  frame: DOMRect,
  box: Rect,
  r: Bone["r"],
  container: boolean
): Bone {
  const { width } = frame;
  return {
    x: width > 0 ? +(((box.left - frame.left) / width) * 100).toFixed(4) : 0,
    y: Math.round(box.top - frame.top),
    w: width > 0 ? +(((box.right - box.left) / width) * 100).toFixed(4) : 0,
    h: Math.max(1, Math.round(box.bottom - box.top)),
    r,
    ...(container ? { c: true } : {}),
  };
}
