/**
 * What stands at the top of the page, for the host's head over it: the
 * colour there, which the head's own row is drawn in, and whether the page
 * is scrolled away from its top. Read only; the page is left as it is. The
 * host moves its own frame by it (dashboard preview/page-head.svelte.ts).
 */
import { drawnBy } from "@cawco/core/realm";
import { pinnedToView, positionOf } from "./frames";
import { ownNode } from "./own-nodes";
import { CLEAR } from "./parts";
import { groundOf } from "./picture";
import { hitsAt } from "./trees";

/** What the host is told of the page's top (`cawco:page-head`). */
export interface PageTop {
  /** The page is scrolled away from its top. */
  away: boolean;
  /** The colour the head stands on, `rgb(r g b)`. */
  ground: string;
  /** How light that colour is, 0 to 1 (OKLab's lightness). */
  light: number;
  /** A bar of the page's own stands at its window's top while it scrolls. */
  pinned: boolean;
  /** How far the page scrolls, px. */
  runs: number;
}

/** Where across the window its top is looked at, as shares of its width: a bar, or a corner's button. */
const ACROSS = [0.04, 0.25, 0.5, 0.75, 0.96];
/** How far down it is looked at, px: across a head's height (dashboard `--spacing-bar-band`). */
const DOWN = [1, 24, 46];

/** The page's topmost element at a point, the overlay's own left out; null for none. */
const topmostAt = (x: number, y: number): Element | null =>
  hitsAt(document, x, y).find((hit) => !ownNode(hit)) ?? null;

/** Whether a box covers the window whole (a scrim, a backdrop): no bar of the page's. */
const coversWindow = ({ height, width }: DOMRect): boolean =>
  width >= document.documentElement.clientWidth && height >= innerHeight;

/** Whether `el` stands in a bar that holds its place at the window's top: a fixed box, or a sticky one that has stuck. */
function inPinnedBar(el: Element): boolean {
  for (let at: Element | null = el; at; at = drawnBy(at)) {
    if (!pinnedToView(at)) {
      continue;
    }
    const box = at.getBoundingClientRect();
    if (coversWindow(box)) {
      return false;
    }
    const top = Number.parseFloat(getComputedStyle(at).top);
    return positionOf(at) === "fixed" || box.top <= top + 1;
  }
  return false;
}

/** Whether a bar of the page's own holds the window's top. */
const pinnedTop = (): boolean =>
  DOWN.some((y) =>
    ACROSS.some((share) => {
      const hit = topmostAt(innerWidth * share, y);
      return hit !== null && inPinnedBar(hit);
    })
  );

/** The one pixel a colour is read on, in whatever space it is written. */
let reader: CanvasRenderingContext2D | null = null;
/** `colour` as sRGB bytes and its alpha; clear where the browser gives no canvas. */
function bytesOf(colour: string): [number, number, number, number] {
  if (!reader) {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    reader = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!reader) {
    return [0, 0, 0, 0];
  }
  reader.clearRect(0, 0, 1, 1);
  reader.fillStyle = colour;
  reader.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = reader.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a];
}
const OPAQUE = 255;

/** OKLab's lightness of an sRGB colour (Björn Ottosson, "A perceptual color space for image processing"). */
function lightOf(r: number, g: number, b: number): number {
  const linear = (byte: number) => {
    const share = byte / OPAQUE;
    return share <= 0.040_45 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  return (
    0.210_454_255_3 *
      Math.cbrt(
        0.412_221_470_8 * lr + 0.536_332_536_3 * lg + 0.051_445_994 * lb
      ) +
    0.793_617_785 *
      Math.cbrt(
        0.211_903_498_2 * lr + 0.680_699_545_1 * lg + 0.107_396_956_6 * lb
      ) -
    0.004_072_046_8 *
      Math.cbrt(
        0.088_302_461_9 * lr + 0.281_718_837_6 * lg + 0.629_978_700_5 * lb
      )
  );
}

/** The first colour of a gradient as computed: what a box painted by one shows at its start. */
const FIRST_STOP =
  /gradient\([^#]*?((?:rgb|rgba|color|oklch|oklab|lab|lch)\([^)]*\))/u;

/** What `el` paints its whole box with, if nothing shows through it; null else. */
function paintOf(el: Element): string | null {
  const { backgroundColor, backgroundImage } = getComputedStyle(el);
  const colour = FIRST_STOP.exec(backgroundImage)?.[1] ?? backgroundColor;
  return !CLEAR.has(colour) && bytesOf(colour)[3] === OPAQUE ? colour : null;
}

/**
 * The colour at the page's very top: what the nearest box there as wide as
 * the page paints, so a head over it reads as the page's own (its bar's, its
 * hero's); with the page scrolled beneath the head, the page's own ground,
 * which what passes under the head fades into.
 */
function groundNow(beneath: boolean): string {
  if (!beneath) {
    const across = document.documentElement.clientWidth;
    let at = topmostAt(innerWidth / 2, 1);
    for (; at; at = drawnBy(at)) {
      const paint =
        at.getBoundingClientRect().width >= across - 1 ? paintOf(at) : null;
      if (paint) {
        return paint;
      }
    }
  }
  return groundOf(window);
}

/** The page's top as it stands now; `away`, whether what scrolls it is off its top; `covered`, whether the host's head lies over it, or stands above it. */
export function pageTopNow(away: boolean, covered: boolean): PageTop {
  const [r, g, b] = bytesOf(groundNow(away && covered));
  const { clientHeight, scrollHeight } =
    document.scrollingElement ?? document.documentElement;
  return {
    away,
    ground: `rgb(${r} ${g} ${b})`,
    light: Math.round(lightOf(r, g, b) * 100) / 100,
    pinned: away && pinnedTop(),
    runs: Math.max(0, scrollHeight - clientHeight),
  };
}
