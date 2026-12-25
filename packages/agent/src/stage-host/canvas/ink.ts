/**
 * How big a drawing is, one rule for every reading of it: the design
 * graph's frame, a Preview's (preview-page.ts), the report's box (rig.ts) and the
 * picture (stage.ts `picture`). A story that names a crop
 * (`parameters.crop`, core `StoryCrop`) is laid out at its own width and
 * shown cut exactly to its element's border box and pad ({@link holdCrop});
 * any other is what it paints, laid out at its width but never padded out to
 * it ({@link drawnWidth}), and as far past each side as it paints (paint.ts).
 * Either is grown to hold the floating layers its story opened outside it
 * (layers.ts).
 */

import { isA, viewOf } from "@cawco/core/realm";
import type { StoryCrop } from "@cawco/core/stage";
import { graphWords } from "@cawco/core/words/graph";
import { rectOf } from "@cawco/preview/overlay/frames";
import {
  CUT_FRAME,
  layersBox,
  layersOf,
  pastShown,
  reachPast,
  watchLayers,
  windowOf,
} from "./layers";
import { atEnd } from "./page";
import { inkWidth, paintedIn } from "./paint";

/** A box in px, from the drawing body's start. */
export interface DrawnBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

/** Every element crop `crop` names in drawing `body`; a selector the browser can't read finds none. */
const cropFound = (body: HTMLElement, crop: StoryCrop): Element[] =>
  crop.selector.flatMap((selector) => {
    try {
      return [...body.querySelectorAll(selector)];
    } catch {
      return [];
    }
  });

/**
 * The box crop `crop` names in drawing `body`: the border boxes of every
 * element its selectors find there, one box round them all, `pad` px out
 * on each side, from the body's start; null where they find none.
 */
function cropBoxOf(body: HTMLElement, crop: StoryCrop): DrawnBox | null {
  const from = body.getBoundingClientRect();
  let box: { bottom: number; left: number; right: number; top: number } | null =
    null;
  for (const el of cropFound(body, crop)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      continue;
    }
    box = box
      ? {
          left: Math.min(box.left, r.left),
          top: Math.min(box.top, r.top),
          right: Math.max(box.right, r.right),
          bottom: Math.max(box.bottom, r.bottom),
        }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  if (!box) {
    return null;
  }
  const x = Math.floor(box.left - from.left - crop.pad);
  const y = Math.floor(box.top - from.top - crop.pad);
  return {
    x,
    y,
    w: Math.ceil(box.right - from.left + crop.pad) - x,
    h: Math.ceil(box.bottom - from.top + crop.pad) - y,
  };
}

/** Each cropped body's box as {@link holdCrop} last cut it. */
const cutBoxes = new WeakMap<HTMLElement, DrawnBox>();

/**
 * Frame `frame` stood at `box` of its body `body`: as big as the box,
 * clipping the rest, what it shows moved so the box stands at its start;
 * the whole drawing where `box` is null. Where the frame holds the body's
 * width's document (the stage's drawing), that document is moved and the
 * story keeps the layout it has in the app's window, so a layer it opens
 * above or before the box has the room the app gives it; in a build's
 * cut (mount.ts), inside that document, the body is moved. Whatever is placed from
 * the frame's corner reads where things stand off their own boxes, so the
 * move is carried to it.
 */
function cutTo(frame: HTMLElement, body: HTMLElement, box: DrawnBox | null) {
  if (box) {
    cutBoxes.set(body, box);
  } else {
    cutBoxes.delete(body);
  }
  if (box) {
    frame.dataset[CUT_FRAME] = "";
  } else {
    delete frame.dataset[CUT_FRAME];
  }
  frame.style.inlineSize = box ? `${box.w}px` : "";
  frame.style.blockSize = box ? `${box.h}px` : "";
  frame.style.overflow = box ? "clip" : "";
  frame.style.overflowClipMargin = box ? "0px" : "";
  const host = body.ownerDocument.defaultView?.frameElement;
  const moved =
    isA(host, "HTMLIFrameElement") && frame.contains(host) ? host : body;
  moved.style.marginInlineStart = box ? `${-box.x}px` : "";
  moved.style.marginBlockStart = box ? `${-box.y}px` : "";
}

/** {@link cutTo}, written only where the frame doesn't stand there already. */
function cutAnew(
  frame: HTMLElement,
  body: HTMLElement,
  box: DrawnBox | null
): void {
  const was = cutBoxes.get(body);
  if (
    box?.x !== was?.x ||
    box?.y !== was?.y ||
    box?.w !== was?.w ||
    box?.h !== was?.h
  ) {
    cutTo(frame, body, box);
  }
}

/** How many frames a layer may take to follow the body its anchor stands in: past a kit that places it on the frame after one that moved it, and one more to hear where it landed. Ours. */
const FOLLOW_FRAMES = 10;

/** How many steps may land a box further from the corner than it stood: a layer read before its kit placed it, one that turns to its anchor's other side. Ours: a layer that turns back and forth ends there. */
const MISSES = 3;

/** One axis of a cut: how far before the frame's corner its body stands, and how its last step went. */
interface CutAxis {
  /** The body's place before the frame's corner, px. */
  at: number;
  /** A step has brought the box nearer: it moves with the body, some of the way at least. */
  followed: boolean;
  /** Frames the box has stood still since the last step. */
  frames: number;
  /** How far the box stood from the corner as the last step was taken; null while none is out. */
  from: number | null;
  /** Steps that landed it further off. */
  misses: number;
  /** The box stopped following: the body moves no more. */
  stopped: boolean;
}
const uncutAxis = (): CutAxis => ({
  at: 0,
  followed: false,
  frames: 0,
  from: null,
  misses: 0,
  stopped: false,
});

/**
 * Axis `axis` stepped toward a box that starts at `start` in its body. The
 * box is the frame's once it stands at its corner, so the body moves back by
 * what is left. In flow it always arrives. A layer placed by the window
 * follows its anchor there, or part of the way (kept clear of the window's
 * edge), or never: a step it has not moved for in {@link FOLLOW_FRAMES} is
 * taken back and was the last, for each further one would find the box as
 * far off again.
 */
function step(axis: CutAxis, start: number): void {
  const off = start - axis.at;
  if (axis.stopped || off === 0) {
    axis.from = null;
    return;
  }
  if (axis.from !== null) {
    if (Math.abs(off) < Math.abs(axis.from)) {
      axis.followed = true;
    } else if (off === axis.from && axis.frames < FOLLOW_FRAMES) {
      axis.frames += 1;
      return;
    } else {
      axis.misses += 1;
    }
    if (off === axis.from || axis.misses > MISSES) {
      axis.at -= axis.from;
      axis.from = null;
      axis.stopped = true;
      return;
    }
  }
  axis.from = off;
  axis.at = start;
  axis.frames = 0;
}

/** What can be seen of what a crop names: whether any of it is `drawn` (laid out, at an opacity past 0), and whether any is `met` where it stands, as a press meets it (one its engine hides with its anchor is drawn by its style alone); null where none stands in the window to be met. */
interface CropSeen {
  drawn: boolean;
  met: boolean | null;
}

function cropSeen(body: HTMLElement, crop: StoryCrop): CropSeen {
  const drawn = cropFound(body, crop).filter((el) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  );
  const { innerHeight, innerWidth } = viewOf(body);
  const inWindow = drawn.flatMap((el) => {
    const { bottom, left, right, top } = el.getBoundingClientRect();
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    return x >= 0 && y >= 0 && x < innerWidth && y < innerHeight
      ? [el.ownerDocument.elementsFromPoint(x, y).includes(el)]
      : [];
  });
  return {
    drawn: drawn.length > 0,
    met: inWindow.length > 0 ? inWindow.includes(true) : null,
  };
}

/** Where a cut stands on each axis, and what it is to be looked at again for. */
interface CutPlace {
  across: CutAxis;
  down: CutAxis;
  /** Frames left in which a layer may still move, or go out of sight, for the last step. */
  looks: number;
  /** What was seen of what it crops to before the cut moved it: only that can the cut have hidden. */
  seen: CropSeen;
}
const cutPlace = (): CutPlace => ({
  across: uncutAxis(),
  down: uncutAxis(),
  looks: 0,
  seen: { drawn: false, met: false },
});

/** Whether axis `axis`, whose box starts at `start` now, can't be cut to it: the box never followed, or stopped before the corner, where the cut would hide its start. */
const lost = (axis: CutAxis, start: number): boolean =>
  axis.stopped && !(axis.followed && start >= axis.at);

/**
 * Cut `place` stepped toward box `box`, in or round a layer, of which `sees`
 * is seen now: `coming` while its kit is still placing it and it has yet to
 * show, `lost` where no cut can hold it, `held` else.
 */
function followed(
  place: CutPlace,
  box: DrawnBox,
  sees: CropSeen
): "coming" | "held" | "lost" {
  const { across, down, looks, seen } = place;
  if (!(seen.drawn || sees.drawn)) {
    return "coming";
  }
  const [x, y] = [across.at, down.at];
  step(across, box.x);
  step(down, box.y);
  // Past the last step's frames, what goes out of sight went by the story's own hand (a menu the person closes).
  const hidden =
    looks > 0 &&
    ((seen.drawn && !sees.drawn) || (seen.met === true && sees.met === false));
  if (hidden || lost(across, box.x) || lost(down, box.y)) {
    return "lost";
  }
  place.seen = { drawn: true, met: seen.met || sees.met };
  const out = across.from !== null || down.from !== null;
  if (out || x !== across.at || y !== down.at) {
    place.looks = FOLLOW_FRAMES;
  }
  return "held";
}

/** A story's crop, held ({@link holdCrop}). */
export interface CropHeld {
  /** Settles once it has found what it names and stands as it will: cut to it, or whole where no cut can hold it. Never, for one that finds nothing. */
  found: Promise<void>;
  release: () => void;
}

/**
 * Frame `frame` held cut to the crop its story names ({@link cropBoxOf}),
 * grown on every side to hold the layers its story opened (a popover that
 * opens upward from it): the box every reading of it says
 * ({@link drawnBox}). Measured now and again in the next animation frame
 * after the drawing or a layer moves ({@link watchLayers}), so a crop of
 * an element that arrives or moves after the mount follows it. `beside`: no
 * layer grows it (layers.ts `watchLayers`). The release puts the whole
 * drawing back.
 *
 * A box in or round a layer may follow the cut part of the way ({@link step}):
 * the frame then opens back to its corner and shows what stands before the
 * box too. One that never follows, or that goes out of sight with the anchor
 * the cut took away (`position-visibility: anchors-visible`, the initial
 * value), can't be shown cut: the drawing stands whole for the rest of its
 * mount, and says why under it.
 */
export function holdCrop(
  frame: HTMLElement,
  body: HTMLElement,
  crop: StoryCrop,
  beside = false
): CropHeld {
  const found = Promise.withResolvers<void>();
  let asked = 0;
  let place = cutPlace();
  let words: HTMLElement | null = null;
  const whole = () => {
    cutTo(frame, body, null);
    words = body.ownerDocument.createElement("p");
    words.style.cssText =
      "all: initial; display: block; padding-block-start: 8px; font: 13px/18px system-ui, sans-serif; color: inherit;";
    words.textContent = graphWords.cropNotHeld(crop.selector);
    body.append(words);
    found.resolve();
  };
  const cut = () => {
    asked = 0;
    if (words) {
      return;
    }
    const layers = layersOf(body);
    // One on its way is cut to where it lands, never followed there.
    const { box, sees } = atEnd(watch.moving(), () => ({
      box: cropBoxOf(body, crop)
        ? drawnBox(body, crop, beside ? [] : layers)
        : null,
      sees: cropSeen(body, crop),
    }));
    if (!box) {
      place = cutPlace();
      cutAnew(frame, body, null);
      return;
    }
    if (layers.length === 0) {
      // In flow, it moves with the body.
      place.across.at = box.x;
      place.down.at = box.y;
    } else {
      const stood = followed(place, box, sees);
      if (stood === "coming") {
        return;
      }
      if (stood === "lost") {
        whole();
        return;
      }
    }
    const { across, down } = place;
    cutAnew(frame, body, {
      x: across.at,
      y: down.at,
      w: box.x + box.w - across.at,
      h: box.y + box.h - down.at,
    });
    if (place.looks > 0) {
      place.looks -= 1;
      soon();
    } else {
      found.resolve();
    }
  };
  const soon = () => {
    asked ||= requestAnimationFrame(cut);
  };
  const watch = watchLayers(body, soon, beside);
  cut();
  return {
    found: found.promise,
    release: () => {
      cancelAnimationFrame(asked);
      watch.release();
      words?.remove();
      cutTo(frame, body, null);
    },
  };
}

/** The drawing's own box: its cut's, where it stands cut to its crop ({@link holdCrop}); else as wide as it draws (paint.ts `inkWidth`), as tall as it lays out, and as far past each side as it paints (layers.ts `pastShown`). */
function ownBox(body: HTMLElement): DrawnBox {
  const box = cutBoxes.get(body);
  if (box) {
    return box;
  }
  const painted = paintedIn(body);
  const past = pastShown(body, painted);
  const own = past.right
    ? body.offsetWidth + past.right
    : inkWidth(body, painted);
  return {
    x: -past.left,
    y: -past.top,
    w: past.left + own,
    h: past.top + body.offsetHeight + past.bottom,
  };
}

/** Box `box` of drawing `body` grown to hold each of `layers` whole, on whichever side it reaches past, from the body's start: an uncut drawing's frame grows for one at its foot and its end (layers.ts `holdLayers`), the only sides a layer reaches past it, and a cut one's holds them on every side ({@link holdCrop}). */
function grownBox(
  body: HTMLElement,
  box: DrawnBox,
  layers: readonly HTMLElement[],
  cropped: boolean
): DrawnBox {
  if (layers.length === 0) {
    return box;
  }
  // Read in the page's viewport (layers.ts), where the drawing may stand scaled (Fit's zoom): its own px are the page's over that scale.
  const at = rectOf(body);
  const scale = body.offsetWidth > 0 ? at.width / body.offsetWidth : 1;
  const left = at.left + box.x * scale;
  const top = at.top + box.y * scale;
  const reach = reachPast(
    {
      left,
      top,
      right: left + box.w * scale,
      bottom: top + box.h * scale,
    },
    layersBox(layers, windowOf(body))
  );
  const own = (page: number) => Math.ceil(page / scale);
  const up = cropped ? own(reach.top) : 0;
  const back = cropped ? own(reach.left) : 0;
  return {
    x: box.x - back,
    y: box.y - up,
    w: box.w + back + own(reach.right),
    h: box.h + up + own(reach.bottom),
  };
}

/**
 * The box drawing `body` stands at for every reading of it: its own box
 * (crop `crop`'s, else {@link ownBox}) grown to hold each floating layer in `layers` (layers.ts
 * `layersOf`, what its story opened outside it) whole, on whichever side it
 * reaches past, from the body's start.
 */
export const drawnBox = (
  body: HTMLElement,
  crop?: StoryCrop | null,
  layers: readonly HTMLElement[] = []
): DrawnBox => {
  const cut = crop ? cropBoxOf(body, crop) : null;
  return grownBox(
    body,
    cut ?? ownBox(body),
    layers,
    cut !== null || cutBoxes.has(body)
  );
};

/** How far right drawing `body` and its `layers` reach from the start of its own box (a crop's where it stands cut to one): how wide it stands for every reading of it ({@link drawnBox}). */
export function drawnWidth(
  body: HTMLElement,
  layers: readonly HTMLElement[] = []
): number {
  const own = ownBox(body);
  const box = grownBox(body, own, layers, cutBoxes.has(body));
  return box.x + box.w - own.x;
}
