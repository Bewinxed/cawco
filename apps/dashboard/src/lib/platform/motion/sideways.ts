/**
 * A row that scrolls sideways under the house edge fade (`kit-edge-fade`,
 * edge-fade.css): a strip wider than its box, its scrollbar hidden
 * (`no-scrollbar`), so the fades alone say there is more past an edge (the
 * fluid tabs' track).
 *
 * - {@link glide}: a vertical scroll over the row moves it sideways, a
 *   wheel's notch on a spring, a trackpad's fingers 1:1. A scroll it can't use is never held: a row that
 *   doesn't overflow, or stands at its end in the scroll's direction, leaves
 *   the wheel to what holds it. A sideways swipe is the browser's own scroll
 *   and is left alone.
 * - {@link clearOfFades}: where the row scrolls so an item stands whole in
 *   it, clear of the fades.
 *
 * With reduced motion every move is instant.
 */
import { dur, motionOk } from "./curves.svelte";

/** A line's worth of wheel, px: a wheel that counts in lines (Firefox's). */
const LINE_PX = 16;
/**
 * The least a wheel's notch moves in one event, px: a browser says 100 or
 * 120 for one, half that on a page zoomed to 200%. A trackpad's fingers
 * start every scroll below it.
 */
const NOTCH_PX = 50;
/** A trackpad's scroll sends an event a frame: past this long with none, ms, it is over. */
const STREAM_MS = 100;

/**
 * Where `row` scrolls to so `item` stands whole in it, clear of its edge
 * fades by the fade's length (edge-fade.css `--fade-len`), by the least it
 * takes; null when it already stands so, or the row doesn't scroll.
 */
export function clearOfFades(
  row: HTMLElement,
  item: HTMLElement
): number | null {
  if (row.scrollWidth <= row.clientWidth) {
    return null;
  }
  const fade =
    Number.parseFloat(getComputedStyle(row).getPropertyValue("--fade-len")) ||
    0;
  const box = item.getBoundingClientRect();
  const at = box.left - row.getBoundingClientRect().left + row.scrollLeft;
  const start = at - fade;
  const end = at + box.width + fade - row.clientWidth;
  if (start < row.scrollLeft) {
    return Math.max(0, start);
  }
  if (end > row.scrollLeft) {
    return Math.min(row.scrollWidth - row.clientWidth, end);
  }
  return null;
}

/** A sideways scroller's glide: where it moves under the wheel and to a pick. */
export interface Glide {
  /** Ends the glide where it stands. */
  stop: () => void;
  /** Glides the row to `left`, carrying the speed it has; instant with reduced motion. */
  to: (left: number) => void;
  /**
   * A wheel or a trackpad over the row: a vertical scroll moves it
   * sideways, held from what holds the row only while the row can move that
   * way.
   */
  wheel: (event: WheelEvent) => void;
}

/**
 * The glide of `row`'s sideways scroll: a spring that each notch of a wheel
 * pushes the target of, the row gliding after it and carrying its speed
 * into the next notch, instead of jumping 100px a click. Critically damped
 * at --duration-slow's response, so it lands without overshoot.
 *
 * A trackpad is a hand on the row: its scroll moves the row by what the
 * fingers moved, in the same frame. No event says which device sent it, so
 * a scroll that starts with a step smaller than a notch is a trackpad's,
 * and stays one, however fast it gets, until its events stop.
 */
export function glide(row: HTMLElement): Glide {
  let stiffness = 0;
  let damping = 0;
  let target = 0;
  let at = 0;
  let velocity = 0;
  let frame: number | null = null;
  let last = 0;
  /** When a trackpad's scroll last moved the row (the events' clock). */
  let streamed = Number.NEGATIVE_INFINITY;

  /** Where the glide last put the row, as the row reports it. */
  let written = 0;

  const stop = () => {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  };
  /** Moves the row to `left`, noting where it stands. */
  const put = (left: number) => {
    at = left;
    row.scrollLeft = left;
    written = row.scrollLeft;
  };
  /**
   * The row was moved by something other than the glide since its last
   * frame (a swipe, the browser bringing a focused item in): the glide gives
   * way rather than pull it back.
   */
  const movedElsewhere = () => Math.abs(row.scrollLeft - written) > 1;
  const step = (now: number) => {
    if (movedElsewhere()) {
      frame = null;
      return;
    }
    // @limit measured: two frames at 60 Hz; a longer gap is a stalled tab, not motion
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    velocity += (stiffness * (target - at) - damping * velocity) * dt;
    at += velocity * dt;
    if (Math.abs(target - at) < 0.5 && Math.abs(velocity) < 10) {
      put(target);
      frame = null;
      return;
    }
    put(at);
    frame = requestAnimationFrame(step);
  };
  const to = (left: number) => {
    if (!motionOk.current) {
      stop();
      put(left);
      return;
    }
    if (frame !== null && movedElsewhere()) {
      stop();
    }
    if (frame === null) {
      const response = dur("--duration-slow") / 1000;
      stiffness = ((2 * Math.PI) / response) ** 2;
      damping = (4 * Math.PI) / response;
      at = row.scrollLeft;
      written = at;
      velocity = 0;
      last = performance.now();
      frame = requestAnimationFrame(step);
    }
    target = left;
  };
  /** How far a vertical scroll's event goes, px. */
  const travelOf = ({ deltaMode, deltaY }: WheelEvent): number => {
    if (deltaMode === WheelEvent.DOM_DELTA_LINE) {
      return deltaY * LINE_PX;
    }
    return deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? deltaY * row.clientWidth
      : deltaY;
  };
  const wheel = (event: WheelEvent) => {
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
      // A pinch, or a sideways swipe: the browser's own.
      stop();
      return;
    }
    const delta = travelOf(event);
    const max = row.scrollWidth - row.clientWidth;
    const inHand =
      event.deltaMode === WheelEvent.DOM_DELTA_PIXEL &&
      (Math.abs(delta) < NOTCH_PX || event.timeStamp - streamed < STREAM_MS);
    if (inHand) {
      streamed = event.timeStamp;
      // From where it is drawn, less what rounding a scroll position loses.
      const here = movedElsewhere() ? row.scrollLeft : at;
      const left = Math.max(0, Math.min(max, here + delta));
      if (left === here) {
        return;
      }
      event.preventDefault();
      stop();
      put(left);
      return;
    }
    const from = frame === null ? row.scrollLeft : target;
    const next = Math.max(0, Math.min(max, from + delta));
    // Nothing to move toward: the scroll goes on to what holds the row.
    if (Math.abs(next - from) < 0.5) {
      return;
    }
    event.preventDefault();
    to(next);
  };
  return { stop, to, wheel };
}
