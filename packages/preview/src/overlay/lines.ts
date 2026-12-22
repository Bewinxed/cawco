/**
 * The lines of a part's copy, broken where the page broke them (picture.ts).
 *
 * A copy laid out from the page's own styles, faces and width still breaks
 * its lines by the browser's choice, made anew: a computed width is a
 * rounded one, and WebKit's `text-wrap: pretty` breaks one paragraph two
 * ways by the layout it is made in (its InlineContentConstrainer.cpp; a clone
 * beside its own original broke otherwise). So where each line began on the
 * page is read off the live text's own rects, a forced break is put there in
 * the copy, and the copy breaks nowhere else.
 */

import { WHOLE } from "./parts";
import { insides } from "./trees";

const HTML_NS = "http://www.w3.org/1999/xhtml";

/** A line's beginning: before `node`, or at `at` in the text it is. */
interface Beginning {
  at: number;
  node: Node;
}

/** An element set in the line being read, and whether anything in it has been. */
interface Open {
  node: Element;
  started: boolean;
}

/** Whether `next` begins a line after `last`: under it, and back toward the line's start from where `last` ends. */
const beginsLine = (last: DOMRect, next: DOMRect, rtl: boolean) =>
  next.top > last.top + 1 &&
  (next.top >= last.bottom - 1 ||
    (rtl ? next.right > last.left + 1 : next.left < last.right - 1));

/** Whether `rect` is drawn: a space a line ends with, or one collapsed, has no width. */
const drawn = (rect: DOMRect | undefined): rect is DOMRect =>
  !!rect && rect.width > 0;

/** The lines one block's insides are set in, read in order. */
class LineReader {
  readonly beginnings: Beginning[] = [];
  readonly #open: Open[] = [];
  readonly #range: Range;
  readonly #rtl: boolean;
  #last: DOMRect | null = null;

  constructor(doc: Document, rtl: boolean) {
    this.#range = doc.createRange();
    this.#rtl = rtl;
  }

  /** The next thing read begins a line of its own, whatever stood before: a `<br>`, a block among the lines. */
  fresh() {
    this.#last = null;
  }

  /** `node`, an element set in the line, opened; `read` reads its insides. */
  within(node: Element, read: () => void) {
    this.#open.push({ node, started: false });
    read();
    this.#open.pop();
  }

  /** `el`, a box set in the line as one letter is. */
  box(el: Element) {
    const rect = el.getBoundingClientRect();
    if (drawn(rect)) {
      this.#take(el, 0, rect);
      this.#last = rect;
    }
  }

  /** `text`'s lines: a rect each, or more where its direction turns. */
  text(text: Text) {
    this.#range.selectNodeContents(text);
    let from = 0;
    for (const rect of this.#range.getClientRects()) {
      if (!drawn(rect)) {
        continue;
      }
      const last = this.#last;
      if (last && beginsLine(last, rect, this.#rtl)) {
        from = this.#firstAt(text, from, rect.top);
        // A break the text itself holds needs none of ours.
        if (from === 0 || text.data[from - 1] !== "\n") {
          this.#begin(text, from);
        }
      }
      this.#start();
      this.#last = rect;
    }
  }

  #take(node: Node, at: number, rect: DOMRect) {
    if (this.#last && beginsLine(this.#last, rect, this.#rtl)) {
      this.#begin(node, at);
    }
    this.#start();
  }

  #start() {
    for (const open of this.#open) {
      open.started = true;
    }
  }

  /** A line begins at `at` in `node`: before the outermost element that begins with it, so that one's own edge is in the line too. */
  #begin(node: Node, at: number) {
    const whole =
      at === 0 || !(node as Text).data.slice(0, at).trim()
        ? this.#open.find((open) => !open.started)
        : undefined;
    this.beginnings.push(whole ? { node: whole.node, at: 0 } : { node, at });
  }

  /** The first character of `text` from `from` drawn at `top` or under it; its lines only go down. */
  #firstAt(text: Text, from: number, top: number): number {
    let low = from;
    let high = text.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const at = this.#topFrom(text, middle);
      if (at !== null && at < top - 1) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  /** Where the first drawn character of `text` from `at` stands; null when none is. */
  #topFrom(text: Text, at: number): number | null {
    for (let i = at; i < text.length; i += 1) {
      this.#range.setStart(text, i);
      this.#range.setEnd(text, i + 1);
      const rect = [...this.#range.getClientRects()].find(drawn);
      if (rect) {
        return rect.top;
      }
    }
    return null;
  }
}

/** Whether a block in `style` breaks its lines where a forced break would leave them the same: not one that fills its lines out, hyphenates, or sets them down the page. */
const breakable = (style: CSSStyleDeclaration) =>
  style.textAlign !== "justify" &&
  style.hyphens !== "auto" &&
  style.writingMode === "horizontal-tb";

const FLEXES = /flex|grid/u;
const OUT_OF_LINE = new Set(["absolute", "fixed"]);

/**
 * Every block in the live `root` whose copy holds lines, broken in the copy
 * as it is on the page. `copyOf` names each live node's copy; one with none
 * was left out of it.
 */
export function holdLines(
  root: Element,
  view: Window,
  copyOf: ReadonlyMap<Node, Node>
) {
  const beginnings: Beginning[] = [];

  /** `el`'s copy, breaking its lines nowhere by itself. */
  const hold = (el: Element) => {
    (copyOf.get(el) as HTMLElement | undefined)?.style.setProperty(
      "text-wrap-mode",
      "nowrap"
    );
  };

  /** The insides of `el`, a block or an element set in a line, read into `reader`. */
  const read = (
    el: Element,
    reader: LineReader,
    held: boolean,
    items = false
  ) => {
    for (const node of insides(el)) {
      if (items) {
        reader.fresh();
      }
      if (node.nodeType === Node.TEXT_NODE) {
        reader.text(node as Text);
      } else if ((node as Element).localName === "slot") {
        // Copied as what it is given, in its place.
        read(node as Element, reader, held, items);
      } else if (node.nodeType === Node.ELEMENT_NODE && copyOf.has(node)) {
        readElement(node as Element, reader, held);
      }
    }
  };

  const readElement = (el: Element, reader: LineReader, held: boolean) => {
    const { display, float, position } = view.getComputedStyle(el);
    if (display === "none") {
      return;
    }
    if (el.localName === "br") {
      reader.fresh();
    } else if (OUT_OF_LINE.has(position) || float !== "none") {
      block(el);
    } else if (
      display === "contents" ||
      (display === "inline" && !WHOLE.has(el.localName))
    ) {
      if (held) {
        hold(el);
      }
      reader.within(el, () => read(el, reader, held));
    } else if (display.startsWith("inline")) {
      reader.box(el);
      block(el);
    } else {
      reader.fresh();
      block(el);
      reader.fresh();
    }
  };

  /** `el`, a box of its own, and every box inside it. */
  function block(el: Element) {
    if (el.namespaceURI !== HTML_NS) {
      return;
    }
    const style = view.getComputedStyle(el);
    const held = breakable(style);
    const reader = new LineReader(el.ownerDocument, style.direction === "rtl");
    if (held) {
      hold(el);
    }
    // Each run of a flex or grid box's own words is an item, with lines of its own.
    read(el, reader, held, FLEXES.test(style.display));
    if (held) {
      beginnings.push(...reader.beginnings);
    }
  }
  block(root);

  // From the last, so a text is split from its end.
  for (const { at, node } of beginnings.reverse()) {
    const copy = copyOf.get(node);
    if (copy?.parentNode) {
      const next =
        at > 0 && copy.nodeType === Node.TEXT_NODE
          ? (copy as Text).splitText(at)
          : copy;
      copy.parentNode.insertBefore(
        (copy.ownerDocument as Document).createElementNS(HTML_NS, "br"),
        next
      );
    }
  }
}
