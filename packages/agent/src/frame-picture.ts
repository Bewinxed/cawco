/**
 * A picture of one state of a design graph: the one path every picture
 * of a state is taken by (the daemon's render, stage-render.ts).
 *
 * The canvas page stands the component on its stage (stage-host canvas
 * stage.ts): one drawing at a time, at 1:1, laid out at its width, the page
 * scrolling where the drawing is larger than the window. So a picture
 * depends on the window being large enough. The stage answers for its own
 * drawing: which state a story names (`stateNamed`, once its states file
 * has drawn), the drawing stood at it for its picture (`pose`: mounted
 * afresh at rest, its interaction forced; it answers the room the window
 * lacks), whether it has settled (`settled`) and how it stands
 * (`picture`). Here the window is grown by the room the stage lacks, the
 * state is posed again in it and left to settle, and the picture is of the
 * drawing alone, by its own rect, refused unless it stands whole in the
 * window at its own size and the png is its CSS size times the device's
 * scale, the scale written in it (its `pHYs`, core picture-scale.ts).
 */
import type { LayoutBox } from "@cawco/core/layout-guides";
import { withPngScale } from "@cawco/core/picture-scale";
import type { FramePictureRead, Interaction } from "@cawco/core/stage";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { Schema } from "effect";
import type { Page } from "playwright-core";
import { holdTimeAnimations } from "./chromium";
import { runPromise } from "./daemon-runtime";
import {
  pictureNow,
  poseNow,
  roomHeld,
  settledNow,
  stateNamedNow,
} from "./in-page/page";
import { fromPromise } from "./rejected";

/** Why a state's picture can't be taken as it is, in words a tool answers. */
class FramePictureRefusal extends Schema.TaggedError<FramePictureRefusal>()(
  "FramePictureRefusal",
  {
    message: Schema.String,
  }
) {}

/**
 * The key of the state story `name` (`Story`, or `file:Story` where two
 * states files name one story alike) stands at in interaction `interaction`,
 * in `direction` (its key) where the design's directions are arg values.
 */
export async function findState(
  page: Page,
  name: string,
  interaction: Interaction = "rest",
  direction: string | null = null
): Promise<string> {
  const found = await page.evaluate(stateNamedNow, [
    name,
    interaction,
    direction,
  ] as const);
  if (!found) {
    throw new FramePictureRefusal({ message: "The page holds no stage." });
  }
  if ("refused" in found) {
    throw new FramePictureRefusal({ message: found.refused });
  }
  return found.key;
}

/**
 * Stands the stage at state `key` for its picture: the stage's `pose`,
 * which mounts it, plays it where its story has a play, and answers the
 * room the window lacks to hold it whole at its own size; the window grown
 * by that, and the state posed again in the room; then settled, by the
 * stage's own rule (its `settled`). Each wait lasts until it holds or
 * `signal` aborts (its waiter let it go: the page went quiet, or the read's
 * asker left).
 */
export async function poseState(
  page: Page,
  key: string,
  /** Aborts once its waiter lets it go (stage-render.ts `pageLive`): each wait here ends with it. */
  signal: AbortSignal
): Promise<void> {
  const lacks = await page.evaluate(poseNow, key);
  if (!lacks) {
    throw new FramePictureRefusal({
      message: `The stage draws no state ${key}.`,
    });
  }
  if ("refused" in lacks) {
    throw new FramePictureRefusal({ message: lacks.refused });
  }
  if (await roomMade(page, key, lacks, signal)) {
    await page.evaluate(poseNow, key);
  }
  await untilLetGo(
    signal,
    page.waitForFunction(settledNow, key, { timeout: 0 })
  ).catch(() => {
    throw new FramePictureRefusal({
      message: stageRenderWords.unsettled(key),
    });
  });
}

/** The window grown by the room it `lacks` for state `key`'s drawing, and the drawing laid out in it; false where it lacks none. */
export async function roomMade(
  page: Page,
  key: string,
  lacks: { h: number; w: number },
  signal: AbortSignal
): Promise<boolean> {
  if (lacks.w <= 0 && lacks.h <= 0) {
    return false;
  }
  const view = page.viewportSize() ?? { width: 0, height: 0 };
  const grown = {
    width: view.width + lacks.w,
    height: view.height + lacks.h,
  };
  await page.setViewportSize(grown);
  // The stage lays the drawing out in the window as it stands: it has its room first.
  await untilLetGo(
    signal,
    page.waitForFunction(roomHeld, key, { timeout: 0 })
  ).catch(() => {
    throw new FramePictureRefusal({
      message: `The stage never had the room for state ${key} at its own size, in a ${grown.width}×${grown.height} window.`,
    });
  });
  return true;
}

/** Playwright's wait `wait` (given no timeout), rejected with `signal`'s reason once it aborts: a wait inside a liveness wait ends with it. */
export const untilLetGo = <T>(
  signal: AbortSignal,
  wait: Promise<T>
): Promise<T> =>
  runPromise(
    fromPromise(() => wait),
    { signal }
  );

/** Lengths that differ by less than this are one length: layout's float noise, never a zoom. */
const SAME = 0.05;

/** Box `cut`, in the px of a drawing standing at `rect`, on the page: what of it the drawing holds. */
function cutIn(rect: FramePictureRead["rect"], cut: LayoutBox): LayoutBox {
  const x = Math.max(rect.x, rect.x + cut.x);
  const y = Math.max(rect.y, rect.y + cut.y);
  return {
    x,
    y,
    w: Math.min(rect.x + rect.w, rect.x + cut.x + cut.w) - x,
    h: Math.min(rect.y + rect.h, rect.y + cut.y + cut.h) - y,
  };
}

/** A png's size, from its header. */
const pngSize = (png: Buffer) => ({
  w: png.readUInt32BE(16),
  h: png.readUInt32BE(20),
});

/**
 * The picture of state `key`'s drawing, posed (`poseState`): its own rect,
 * time's animations held (a scroller's drawn where its scroller stands), the
 * caret hidden, with the clip it was taken by in page
 * CSS px (its corner on a whole device pixel at or before the body's, so a
 * point of the page stands in the png at `(x − clip.x) × scale`). Refused
 * when the drawing stands scaled or not whole in the window, or when the png is
 * not its CSS size times the device's scale. With `cut`, a box in the
 * drawing's own px, the picture is of what of it stands there.
 */
export async function statePicture(
  page: Page,
  key: string,
  cut: LayoutBox | null = null
): Promise<{
  clip: { x: number; y: number; w: number; h: number };
  png: Buffer;
  read: FramePictureRead;
}> {
  const read = await page.evaluate(pictureNow, key);
  if (!read) {
    throw new FramePictureRefusal({
      message: `The stage draws no state ${key}.`,
    });
  }
  const { rect, own, scale } = read;
  // At its own size the box on the page is its layout box; anything else is
  // a zoom or a transform still running over it.
  if (Math.abs(rect.w - own.w) > SAME || Math.abs(rect.h - own.h) > SAME) {
    throw new FramePictureRefusal({
      message: `State ${key} stands ${rect.w.toFixed(2)}×${rect.h.toFixed(2)} px on the page for its own ${own.w.toFixed(2)}×${own.h.toFixed(2)}, ${read.view}: its picture would be scaled.`,
    });
  }
  if (!read.whole) {
    throw new FramePictureRefusal({
      message: `State ${key} does not stand whole in the window (${JSON.stringify(rect)}, ${read.view}): its picture would be cut.`,
    });
  }
  const shown = cut ? cutIn(rect, cut) : rect;
  if (shown.w <= 0 || shown.h <= 0) {
    throw new FramePictureRefusal({
      message: stageRenderWords.partOutside,
    });
  }
  // The clip as the screenshot takes it, so it rounds nothing: its corner on
  // a whole device pixel at or before the box's, and its size in whole CSS
  // pixels (Playwright floors a clip's size to whole CSS pixels before
  // Chromium sees it, `helper.enclosingIntSize`), out to the box's far edge.
  // The picture then holds every pixel the drawing touches.
  const left = Math.floor(shown.x * scale) / scale;
  const top = Math.floor(shown.y * scale) / scale;
  const width = Math.ceil(shown.x + shown.w - left - SAME);
  const height = Math.ceil(shown.y + shown.h - top - SAME);
  await holdTimeAnimations(page);
  const png = await page.screenshot({
    clip: { x: left, y: top, width, height },
    caret: "hide",
  });
  const size = pngSize(png);
  const want = {
    w: Math.round(width * scale),
    h: Math.round(height * scale),
  };
  if (
    size.w !== want.w ||
    size.h !== want.h ||
    size.w < (cut ? shown : own).w * scale - SAME * scale ||
    size.h < (cut ? shown : own).h * scale - SAME * scale
  ) {
    throw new FramePictureRefusal({
      message: `State ${key}'s picture came out ${size.w}×${size.h} px for its own ${own.w.toFixed(2)}×${own.h.toFixed(2)} at ×${scale} (its clip, ${width}×${height} CSS px from (${left}, ${top}), is ${want.w}×${want.h}).`,
    });
  }
  // The png records the scale it was taken at (core picture-scale.ts), so a
  // page that shows it draws it at the drawing's own size.
  return {
    clip: { x: left, y: top, w: width, h: height },
    png: Buffer.from(withPngScale(png, scale)),
    read,
  };
}
