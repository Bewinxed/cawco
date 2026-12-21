/**
 * A drawing (Tune plan v3 §3.5a): a step's declarations set inline with
 * `!important` on each element the change moves, through `element.style`.
 * No stylesheet changes: an inline change restyles the element alone, in
 * every engine, and an inline `!important` declaration wins over every
 * author rule, layered or not.
 *
 * What Tune set is Tune's to put back: for each declaration it sets, the
 * inline value it replaced is kept, and taking a drawing back restores
 * exactly those. Where the page writes the element's style while a drawing
 * stands (a component's re-render, a library's animation), an observer on
 * the drawn elements keeps what the page wrote as the value to put back and
 * draws Tune's again, at most once a task per element and
 * {@link PUT_BACKS} times in all, so a page that strips it each time never
 * loops. A read (tune-cascade-read.ts) sees the element's style as the page
 * set it ({@link Drawings.pageStyle}).
 */

import { withInline } from "./tune-inline";

/** How many times one element's drawing is put back after the page writes over it before it is let go. */
const PUT_BACKS = 200;

interface Held {
  puts: number;
  putThisTask: boolean;
  /** Each declaration Tune set. */
  set: Map<string, Drawn>;
}

/** One declaration Tune set on an element. */
interface Drawn {
  /** The value as the element's style says it back (`#123456` is `rgb(18, 52, 86)` there): what tells the page's write over it from Tune's own. */
  said: string;
  value: string;
  /** What stood inline before, and its priority. */
  was: string;
  wasPriority: string;
}

/** Every drawing standing, across the documents Tune reaches. */
export class Drawings {
  private readonly held = new Map<Element, Held>();
  private readonly observers = new WeakMap<Window, MutationObserver>();
  /** Called when the page writes over a drawing past its put-backs, or takes a drawn element out. */
  onLost: (el: Element) => void = () => undefined;
  /** Whether an element is easing to or from a drawing. */
  private readonly gliding: (el: Element) => boolean;

  constructor(gliding: (el: Element) => boolean) {
    this.gliding = gliding;
  }

  /** Whether Tune draws `name` on `el` now. */
  drawn(el: Element, name: string): boolean {
    return this.held.get(el)?.set.has(name) === true;
  }

  /** Whether a drawing stands on `el` now. */
  has(el: Element): boolean {
    return this.held.has(el);
  }

  /** The elements a drawing stands on now. */
  elements(): Element[] {
    return [...this.held.keys()];
  }

  /** Sets `declarations` on `el`, inline and important, over whatever Tune drew there before. */
  draw(
    el: Element,
    declarations: readonly (readonly [string, string])[]
  ): void {
    const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
    if (!style) {
      return;
    }
    const held = this.held.get(el) ?? {
      set: new Map(),
      puts: 0,
      putThisTask: false,
    };
    const next = new Map(declarations);
    for (const [name, one] of held.set) {
      if (!next.has(name)) {
        restore(style, name, one.was, one.wasPriority);
        held.set.delete(name);
      }
    }
    for (const [name, value] of next) {
      const had = held.set.get(name);
      held.set.set(name, {
        said: "",
        value,
        was: had ? had.was : style.getPropertyValue(name),
        wasPriority: had ? had.wasPriority : style.getPropertyPriority(name),
      });
      style.setProperty(name, value, "important");
    }
    // Asked once every one is set: one may set a part of another (`margin-inline`, then `margin-left`).
    for (const [name, one] of held.set) {
      one.said = style.getPropertyValue(name);
    }
    if (held.set.size === 0) {
      this.held.delete(el);
      return;
    }
    this.held.set(el, held);
    this.watch(el);
  }

  /** Takes Tune's drawing off `el`, every element's where none is named: what stood inline before put back. */
  undraw(els: Iterable<Element> = [...this.held.keys()]): void {
    for (const el of els) {
      const held = this.held.get(el);
      const style = (el as HTMLElement).style as
        CSSStyleDeclaration | undefined;
      if (!(held && style)) {
        continue;
      }
      this.held.delete(el);
      for (const [name, one] of held.set) {
        restore(style, name, one.was, one.wasPriority);
      }
    }
  }

  /**
   * `take`'s answer with Tune's drawing off each of `els`, as the page drew
   * it: taken off and put back in this task, nothing easing either way. The
   * transitions of every element `take` reads (`els` and those it names in
   * `reads`, such as the ones that inherit from them) are held before the
   * drawing comes off: an element whose own transition sees the drawing go
   * would start easing back at the read's style flush, and the read would
   * see that transition's start, the drawn value, as its rest.
   */
  atRest<T>(
    els: readonly Element[],
    take: () => T,
    reads: readonly Element[] = []
  ): T {
    const drawn = els.flatMap((el) => {
      const set = this.held.get(el)?.set;
      return set ? [{ set, style: (el as HTMLElement).style }] : [];
    });
    const read = reads.length > 0 ? [...new Set([...els, ...reads])] : els;
    const still = drawn.length > 0 || read.some(this.gliding) ? read : [];
    return withInline(new Map(still.map((el) => [el, []])), () => {
      for (const { set, style } of drawn) {
        for (const [name, one] of set) {
          restore(style, name, one.was, one.wasPriority);
        }
      }
      try {
        return take();
      } finally {
        for (const { set, style } of drawn) {
          for (const [name, one] of set) {
            style.setProperty(name, one.value, "important");
          }
        }
      }
    });
  }

  /** `el`'s inline style as the page set it: Tune's declarations replaced by what they replaced; its own style where Tune draws nothing on it. */
  pageStyle(el: Element): CSSStyleDeclaration | undefined {
    const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
    const held = this.held.get(el);
    if (!(held && style)) {
      return style;
    }
    const copy = el.ownerDocument.createElement("div").style;
    copy.cssText = style.cssText;
    for (const [name, one] of held.set) {
      restore(copy, name, one.was, one.wasPriority);
    }
    return copy;
  }

  private watch(el: Element): void {
    const view = el.ownerDocument.defaultView;
    if (!view) {
      return;
    }
    let observer = this.observers.get(view);
    if (!observer) {
      observer = new view.MutationObserver((records) => this.heard(records));
      this.observers.set(view, observer);
    }
    observer.observe(el, { attributes: true, attributeFilter: ["style"] });
  }

  /** The page wrote a drawn element's style: what it wrote kept to put back, Tune's drawn again. */
  private heard(records: MutationRecord[]): void {
    for (const el of new Set(records.map((one) => one.target as Element))) {
      const held = this.held.get(el);
      const style = (el as HTMLElement).style as
        CSSStyleDeclaration | undefined;
      if (!(held && style) || held.putThisTask) {
        continue;
      }
      const over = [...held.set].filter(
        ([name, one]) =>
          style.getPropertyValue(name) !== one.said ||
          style.getPropertyPriority(name) !== "important"
      );
      if (over.length === 0) {
        continue;
      }
      held.puts += 1;
      if (held.puts > PUT_BACKS) {
        this.held.delete(el);
        this.onLost(el);
        continue;
      }
      held.putThisTask = true;
      setTimeout(() => {
        held.putThisTask = false;
      }, 0);
      for (const [name, one] of over) {
        one.was = style.getPropertyValue(name);
        one.wasPriority = style.getPropertyPriority(name);
        style.setProperty(name, one.value, "important");
      }
      for (const [name, one] of held.set) {
        one.said = style.getPropertyValue(name);
      }
    }
  }
}

/** A declaration put back as it stood: its value and priority, or none. */
const restore = (
  style: CSSStyleDeclaration,
  name: string,
  was: string,
  priority: string
): void => {
  if (was === "") {
    style.removeProperty(name);
  } else {
    style.setProperty(name, was, priority);
  }
};
