/**
 * How wide a drawing is: what its story draws, laid out at the story's
 * width but never padded out to it. A story shown as one cut of a screen
 * (the calls page's crop, a single bar) is as wide as that cut; one that
 * fills its screen, or draws across its whole width, is its width. One rule
 * for every reading of a drawing: a Preview's frame (embed.ts), the
 * report's box (rig.ts) and the picture (stage.ts `picture`).
 */

/** A color of no alpha, as a computed value writes it. */
const NO_ALPHA = /^rgba\(.*,\s*0\)$|\/\s*0\)$/u;

/** Whether a color is painted at all: neither transparent nor of no alpha. */
const painted = (color: string): boolean =>
  color !== "transparent" && !NO_ALPHA.test(color);

/**
 * Whether element `el` draws something of its own: a box with no element
 * in it, a border, an outline, a shadow, a background image, or a
 * background of its own on a box narrower than the drawing (`across`, its
 * body's width). A box that holds others across the drawing's whole width
 * with only a background (a story's wrapper laid out at the screen's
 * width) is the drawing's ground, not something it shows.
 */
function drawsOwn(el: Element, across: number): boolean {
  if (!el.firstElementChild) {
    return true;
  }
  const style = getComputedStyle(el);
  const border = ["top", "right", "bottom", "left"].some(
    (side) =>
      style.getPropertyValue(`border-${side}-style`) !== "none" &&
      Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
      painted(style.getPropertyValue(`border-${side}-color`))
  );
  return (
    border ||
    style.boxShadow !== "none" ||
    (style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth) > 0) ||
    style.backgroundImage !== "none" ||
    (painted(style.backgroundColor) &&
      el.getBoundingClientRect().width < across - 1)
  );
}

/**
 * How far right what a drawing draws reaches from its body's start, px,
 * or its whole width where it stands as far in from its end as from its
 * start (a screen with its padding, a centred one):
 * every box that draws something of its own ({@link drawsOwn}) and every
 * run of text, each cut where an ancestor clips its overflow. A story laid
 * out at a screen's width that shows one cut of it (the calls page's crop)
 * draws that cut alone, and its Preview stands at that width, not the
 * screen's.
 */
function inkWidth(body: HTMLElement): number {
  const { left, width: across } = body.getBoundingClientRect();
  const clipKept = new Map<Element, number>();
  /** The rightmost edge `el`'s ancestors up to the body let it show at. */
  const clipOf = (el: Element | null): number => {
    if (!el || el === body) {
      return Number.POSITIVE_INFINITY;
    }
    const kept = clipKept.get(el);
    if (kept !== undefined) {
      return kept;
    }
    const style = getComputedStyle(el);
    const own =
      style.overflowX === "visible"
        ? Number.POSITIVE_INFINITY
        : el.getBoundingClientRect().right;
    const clip = Math.min(own, clipOf(el.parentElement));
    clipKept.set(el, clip);
    return clip;
  };
  let right = 0;
  let start = Number.POSITIVE_INFINITY;
  // Every node: an element or a run of text is read, anything else passed by.
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_ALL);
  const range = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    let box: DOMRect | null = null;
    let from: Element | null = null;
    if (node instanceof Text) {
      if (node.data.trim()) {
        range.selectNodeContents(node);
        box = range.getBoundingClientRect();
        from = node.parentElement;
      }
    } else if (node instanceof Element && drawsOwn(node, across)) {
      box = node.getBoundingClientRect();
      from = node.parentElement;
    }
    if (box && box.width > 0 && box.height > 0) {
      right = Math.max(right, Math.min(box.right, clipOf(from)) - left);
      start = Math.min(start, box.left - left);
    }
  }
  // Drawn as far in from its end as from its start (a screen padded, or centred): it is laid out across its whole width.
  return across - right <= Math.max(0, start) + 1 ? across : Math.ceil(right);
}

/** The width drawing body `body` stands at for every reading of it ({@link inkWidth}): its body's own where its story fills its screen (runtime.ts `sizeBody` set its height). */
export function drawnWidth(body: HTMLElement): number {
  const own = body.offsetWidth;
  return body.style.blockSize ? own : Math.min(own, inkWidth(body));
}
