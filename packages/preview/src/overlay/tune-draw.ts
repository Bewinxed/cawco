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

import { MutationWatch } from "@cawco/core/realm";
import { flatParent } from "./tune-cascade";
import { movedBy, overlap, withInline, writes } from "./tune-inline";

/** What a read made with the drawing off reads: these names, of every element or as each says, or anything (null). */
export type NamesRead =
  readonly string[] | null | ((el: Element) => readonly string[] | null);

/** How many times one element's drawing is put back after the page writes over it before it is let go. */
const PUT_BACKS = 200;

interface Held {
  puts: number;
  putThisTask: boolean;
  /** Each declaration Tune set. */
  set: Map<string, Drawn>;
  /** Declarations that count only in a state of the page ({@link DrawnState}), each group with what it sets while the state holds. */
  states: { declarations: Map<string, string>; selector: string }[];
}

/**
 * Declarations of a drawing that count only in a state (a variant's
 * `aria-expanded`, a group's open state, as tune-holds.ts `stateOf` reads
 * it): set while `selector` matches the element, taken off while it
 * doesn't, as the page's own rule would be.
 */
export interface DrawnState {
  names: readonly string[];
  selector: string;
}

/** The pointer and focus moves and the form and layer events that change a state a selector tests with no attribute written (`:checked`, `:open`, `:focus-within`). */
const STATE_EVENTS = [
  "change",
  "input",
  "toggle",
  "focusin",
  "focusout",
] as const;

const matches = (el: Element, selector: string): boolean => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};

/** One declaration Tune set on an element. */
interface Drawn {
  /** The value as the element's style says it back (`#123456` is `rgb(18, 52, 86)` there): what tells the page's write over it from Tune's own. */
  said: string;
  value: string;
  /** What stood inline before, and its priority. */
  was: string;
  wasPriority: string;
}

/**
 * Of what is drawn on an element (`set`), what comes off for a read of
 * `names` (every one where null), in its order: each declaration that moves
 * one of them, and with it each that writes over it or that it writes over.
 * `font` taken off alone takes the `font-variant-numeric` drawn beside it
 * away, and put back writes over it: the page's own write, by the look of
 * it, and what stood before is then forgotten for good ({@link Drawings}
 * `heard`).
 */
function comesOff(
  set: ReadonlyMap<string, Drawn> | undefined,
  names: readonly string[] | null
): Map<string, Drawn> {
  if (!set || names === null) {
    return new Map(set);
  }
  const off = new Set(
    [...set.keys()].filter((name) =>
      names.some((one) => movedBy(new Set([name]), one))
    )
  );
  // A set's walk reaches what is added on the way.
  for (const one of off) {
    for (const name of set.keys()) {
      if (overlap(one, name)) {
        off.add(name);
      }
    }
  }
  return new Map([...set].filter(([name]) => off.has(name)));
}

/** Every drawing standing, across the documents Tune reaches. */
export class Drawings {
  private readonly held = new Map<Element, Held>();
  private readonly observers = new WeakMap<Window, MutationWatch>();
  /** Called when the page writes over a drawing past its put-backs, or takes a drawn element out. */
  onLost: (el: Element) => void = () => undefined;
  /** Whether an element is easing to or from a drawing. */
  private readonly gliding: (el: Element) => boolean;

  constructor(gliding: (el: Element) => boolean) {
    this.gliding = gliding;
  }

  /** Whether what Tune draws on `el` now sets `name`: by that name, or by a shorthand or a logical name of it (`padding-inline`, as a rule's own declaration is drawn). */
  drawn(el: Element, name: string): boolean {
    return [...(this.held.get(el)?.set.keys() ?? [])].some((one) =>
      writes(one, name)
    );
  }

  /** Whether a drawing stands on `el` now. */
  has(el: Element): boolean {
    return this.held.has(el);
  }

  /** The elements a drawing stands on now. */
  elements(): Element[] {
    return [...this.held.keys()];
  }

  /** Sets `declarations` on `el`, inline and important, over whatever Tune drew there before; those `states` name only while their state holds ({@link DrawnState}). */
  draw(
    el: Element,
    declarations: readonly (readonly [string, string])[],
    states: readonly DrawnState[] = []
  ): void {
    const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
    if (!style) {
      return;
    }
    const held = this.held.get(el) ?? {
      set: new Map(),
      puts: 0,
      putThisTask: false,
      states: [],
    };
    const all = new Map(declarations);
    held.states = states.flatMap(({ names, selector }) => {
      const declared = new Map(
        names.flatMap((name): [string, string][] => {
          const value = all.get(name);
          return value === undefined ? [] : [[name, value]];
        })
      );
      return declared.size > 0 ? [{ declarations: declared, selector }] : [];
    });
    // Out of its state now: none of what it gives is drawn till the element is in it.
    const next = new Map(
      [...all].filter(
        ([name]) =>
          !held.states.some(
            (state) =>
              state.declarations.has(name) && !matches(el, state.selector)
          )
      )
    );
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
    if (held.set.size === 0 && held.states.length === 0) {
      this.held.delete(el);
      return;
    }
    this.held.set(el, held);
    this.watch(el);
    if (held.states.length > 0) {
      this.followStates(el.ownerDocument);
    }
  }

  /** The documents whose states a drawing follows ({@link followStates}). */
  private readonly following = new Map<Document, () => void>();

  /**
   * A state a drawing counts in followed in `doc` while one stands: each
   * attribute the page writes (a trigger's `aria-expanded`), and the events
   * that change a state no attribute says, put each such drawing on or
   * off as its selector holds, in the task they come in.
   */
  private followStates(doc: Document): void {
    if (this.following.has(doc)) {
      return;
    }
    const view = doc.defaultView;
    if (!view) {
      return;
    }
    const again = () => this.restate(doc);
    const heard = new MutationWatch(again);
    heard.observe(doc, { attributes: true, subtree: true });
    for (const type of STATE_EVENTS) {
      doc.addEventListener(type, again, { capture: true, passive: true });
    }
    this.following.set(doc, () => {
      heard.disconnect();
      for (const type of STATE_EVENTS) {
        doc.removeEventListener(type, again, { capture: true });
      }
    });
  }

  /** Each drawing of `doc` that counts in a state put on or off as its state holds now; the following let go once none stands. */
  private restate(doc: Document): void {
    let any = false;
    for (const [el, held] of this.held) {
      if (held.states.length > 0 && el.ownerDocument === doc) {
        any = true;
        restated(el, held);
      }
    }
    if (!any) {
      this.following.get(doc)?.();
      this.following.delete(doc);
    }
  }

  /** Takes Tune's drawing off `el`, every element's where none is named: what stood inline before put back. */
  undraw(els: Iterable<Element> = [...this.held.keys()]): void {
    this.undrawEach(els);
    if (![...this.held.values()].some((held) => held.states.length > 0)) {
      for (const stop of this.following.values()) {
        stop();
      }
      this.following.clear();
    }
  }

  private undrawEach(els: Iterable<Element>): void {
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
   * it: taken off and put back in this task, nothing easing either way. Of
   * what `take` reads (`els` and those it names in `reads`, such as the ones
   * that inherit from them), the transitions of each element a drawing
   * stands on, or on one it stands in, are held before the drawing comes
   * off: an element whose own transition sees the drawing go would start
   * easing back at the read's style flush, and the read would see that
   * transition's start, the drawn value, as its rest. What the drawn ones
   * stand in themselves computes the same either way, and is left as it is.
   * Where `take` reads `names` alone, only what moves one of those comes off:
   * a padding taken off for the read of a colour lays the page out, and the
   * next style asked for walks every layer of it in WebKit (11 ms with 400
   * rows more).
   */
  atRest<T>(
    els: readonly Element[],
    take: () => T,
    reads: readonly Element[] = [],
    names: NamesRead = null
  ): T {
    const drawn = els.flatMap((el) => {
      const read = typeof names === "function" ? names(el) : names;
      const set = comesOff(this.held.get(el)?.set, read);
      return set.size > 0
        ? [{ el, set, style: (el as HTMLElement).style }]
        : [];
    });
    const off = new Set(drawn.map(({ el }) => el));
    const all = reads.length > 0 ? [...new Set([...els, ...reads])] : els;
    const moving = new Set(all.filter((el) => off.has(el) || this.gliding(el)));
    const still = moving.size > 0 ? all.filter(standsIn(moving)) : [];
    const undrawn = () => {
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
    };
    // One that eases to or from a drawing eases whatever it drew before.
    const moves = all.some(this.gliding)
      ? null
      : new Set(drawn.flatMap(({ set }) => [...set.keys()]));
    return withInline(new Map(still.map((el) => [el, []])), undrawn, moves);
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
      observer = new MutationWatch((records) => this.heard(records));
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

/** Whether an element is one of `those` or stands in one, slots and shadow hosts followed as what inherits is: each asked once. */
const standsIn = (those: ReadonlySet<Element>): ((el: Element) => boolean) => {
  const known = new Map<Element, boolean>();
  const within = (el: Element): boolean => {
    let said = known.get(el);
    if (said === undefined) {
      const up = flatParent(el);
      said = those.has(el) || (up !== null && within(up));
      known.set(el, said);
    }
    return said;
  };
  return within;
};

/** What `el`'s drawing gives in a state put on where the state holds now, and taken off where it doesn't. */
const restated = (el: Element, held: Held): void => {
  const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
  if (!style) {
    return;
  }
  for (const { declarations, selector } of held.states) {
    const on = matches(el, selector);
    for (const [name, value] of declarations) {
      const one = held.set.get(name);
      if (on && !one) {
        held.set.set(name, {
          said: "",
          value,
          was: style.getPropertyValue(name),
          wasPriority: style.getPropertyPriority(name),
        });
        style.setProperty(name, value, "important");
      } else if (!on && one) {
        restore(style, name, one.was, one.wasPriority);
        held.set.delete(name);
      }
    }
  }
  for (const [name, one] of held.set) {
    one.said = style.getPropertyValue(name);
  }
};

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
