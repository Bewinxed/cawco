/**
 * A drawing (Tune plan v3 §3.5a): a step's declarations set inline with
 * `!important` on each element the change moves, through `element.style`.
 * No stylesheet changes: an inline change restyles the element alone, in
 * every engine, and an inline `!important` declaration wins over every
 * author rule, layered or not.
 *
 * What the page declares there is kept whole beside it (tune-laid.ts), and
 * taking a drawing back gives the element that again. Where the page writes
 * the element's style while a drawing stands (a component's re-render, a
 * library's animation), an observer on the drawn elements has what it wrote
 * taken in as the page's own and draws Tune's again, at most once a task per
 * element: over a page that writes on its own clock, on every frame even, it
 * stands. One that undoes it as it is drawn, {@link UNDONE_MOST} tasks on
 * end, has it taken off, and is said to ({@link Drawings.onLost}). A read
 * (tune-cascade-read.ts) sees the element's style as the page set it
 * ({@link Drawings.pageStyle}).
 */

import { isA, MutationWatch } from "@cawco/core/realm";
import { flatParent } from "./tune-cascade";
import { movedBy, withInline } from "./tune-inline";
import {
  inlineOf,
  laidOn,
  lay,
  letGo,
  pageStyleOf,
  writes,
  writtenOver,
} from "./tune-laid";

/** What a read made with the drawing off reads: these names, of every element or as each says, or anything (null). */
export type NamesRead =
  readonly string[] | null | ((el: Element) => readonly string[] | null);

/** How many tasks on end the page undoes an element's drawing in, each as it is drawn again, before it is let go. Ours: a tenth of a second of them. */
const UNDONE_MOST = 20;

interface Held {
  /** Every declaration of the drawing's, those that count only in a state among them. */
  all: ReadonlyMap<string, string>;
  putThisTask: boolean;
  /** Those that stand now. */
  set: ReadonlyMap<string, string>;
  /** Those that count only in a state of the page ({@link DrawnState}). */
  states: readonly DrawnState[];
  /** How many tasks on end the page has undone it in. */
  undone: number;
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

/** Of a drawing's declarations, those that stand on `el` as its states hold now. */
const standing = (
  el: Element,
  { all, states }: Pick<Held, "all" | "states">
): ReadonlyMap<string, string> => {
  const out = new Set(
    states.flatMap(({ names, selector }) =>
      matches(el, selector) ? [] : names
    )
  );
  return new Map([...all].filter(([name]) => !out.has(name)));
};

/** The elements that ease to or from a drawing: whether one does, and which of many, each with the transitions that run on it now. */
export interface Gliding {
  among: (els: readonly Element[]) => Eases;
  has: (el: Element) => boolean;
}

/** Every drawing standing, across the documents Tune reaches. */
export class Drawings {
  private readonly held = new Map<Element, Held>();
  private readonly observers = new WeakMap<Window, MutationWatch>();
  /** Called when the page undoes an element's drawing for good ({@link UNDONE_MOST}): none stands on it then. */
  onLost: (el: Element) => void = () => undefined;
  private readonly gliding: Gliding;

  constructor(gliding: Gliding) {
    this.gliding = gliding;
  }

  /** Whether `name` computes on `el` as Tune has it now: what it draws there sets it, by that name, a shorthand or a logical name of it (`padding-inline`, as a rule's own declaration is drawn); or `el` eases to or from a drawing. */
  drawn(el: Element, name: string): boolean {
    return (
      this.gliding.has(el) ||
      [...(this.held.get(el)?.set.keys() ?? [])].some((one) =>
        writes(one, name)
      )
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
    if (!inlineOf(el)) {
      return;
    }
    const all = new Map(declarations);
    if (all.size === 0) {
      this.undrawEach([el]);
      return;
    }
    const held: Held = this.held.get(el) ?? {
      all,
      putThisTask: false,
      set: all,
      states: [],
      undone: 0,
    };
    held.all = all;
    held.states = states.filter(({ names }) =>
      names.some((name) => all.has(name))
    );
    this.held.set(el, held);
    this.stand(el, held);
    this.watch(el);
    if (held.states.length > 0) {
      this.followStates(el.ownerDocument);
    }
  }

  /** Lays what stands of `el`'s drawing now on it. */
  private stand(el: Element, held: Held): void {
    held.set = standing(el, held);
    lay(el, held.set);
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
        const now = standing(el, held);
        if (
          now.size !== held.set.size ||
          [...now.keys()].some((name) => !held.set.has(name))
        ) {
          this.stand(el, held);
        }
      }
    }
    if (!any) {
      this.following.get(doc)?.();
      this.following.delete(doc);
    }
  }

  /** All kept of `doc`'s elements let go, its window having left it: nothing of it is drawn. */
  letGoOf(doc: Document): void {
    for (const el of [...this.held.keys()]) {
      if (el.ownerDocument === doc) {
        this.held.delete(el);
      }
    }
    this.following.get(doc)?.();
    this.following.delete(doc);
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
      if (this.held.delete(el)) {
        letGo(el);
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
   * rows more). A glide is held by the same rule: one of a padding stopped
   * for the read of a colour jumps to its end, and lays the page out too.
   */
  atRest<T>(
    els: readonly Element[],
    take: () => T,
    reads: readonly Element[] = [],
    names: NamesRead = null
  ): T {
    /** Of `moved` on `el`, what moves a name read there. */
    const mattering = (el: Element, moved: Iterable<string>): string[] => {
      const read = typeof names === "function" ? names(el) : names;
      return [...moved].filter(
        (name) =>
          read === null || read.some((one) => movedBy(new Set([name]), one))
      );
    };
    const drawn = els.flatMap((el) => {
      const set = mattering(el, this.held.get(el)?.set.keys() ?? []);
      return set.length > 0 ? [{ el, set: new Set(set) }] : [];
    });
    const off = new Set(drawn.map(({ el }) => el));
    const all = reads.length > 0 ? [...new Set([...els, ...reads])] : els;
    const glides = new Map(
      [...this.gliding.among(all)].flatMap(([el, eases]) => {
        const eased = mattering(
          el,
          eases.map((one) => one.transitionProperty)
        );
        return eased.length > 0 ? [[el, eased] as const] : [];
      })
    );
    const moving = new Set([...off, ...glides.keys()]);
    const still = moving.size > 0 ? all.filter(standsIn(moving)) : [];
    const undrawn = () => {
      const stood = drawn.map(({ el, set }) => {
        const before = laidOn(el) ?? new Map<string, string>();
        lay(el, new Map([...before].filter(([name]) => !set.has(name))));
        return [el, before] as const;
      });
      try {
        return take();
      } finally {
        for (const [el, before] of stood) {
          lay(el, before);
        }
      }
    };
    const moves = new Set([
      ...drawn.flatMap(({ set }) => [...set]),
      ...[...glides.values()].flat(),
    ]);
    return withInline(new Map(still.map((el) => [el, []])), undrawn, moves);
  }

  /** `el`'s inline style as the page set it, whatever Tune draws on it. */
  pageStyle(el: Element): CSSStyleDeclaration | undefined {
    return pageStyleOf(el);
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

  /** The page wrote a drawn element's style: what it wrote taken in as its own, Tune's drawn again. */
  private heard(records: MutationRecord[]): void {
    for (const el of new Set(records.map((one) => one.target as Element))) {
      this.drawAgain(el);
    }
  }

  /** Tune's drawing laid on `el` again where the page has written over it, once a task: over what it wrote since, as the next one begins. */
  private drawAgain(el: Element): void {
    const held = this.held.get(el);
    if (!held || held.putThisTask || !writtenOver(el)) {
      return;
    }
    held.putThisTask = true;
    this.stand(el, held);
    setTimeout(() => {
      held.putThisTask = false;
      if (this.held.get(el) !== held) {
        return;
      }
      held.undone = writtenOver(el) ? held.undone + 1 : 0;
      if (held.undone > UNDONE_MOST) {
        this.undrawEach([el]);
        this.onLost(el);
      } else {
        this.drawAgain(el);
      }
    }, 0);
  }
}

/** Elements, each with the transitions that run on it. */
export type Eases = ReadonlyMap<Element, readonly CSSTransition[]>;

/** The transitions that run on `els` now, by their element; one none runs on is left out. Each root is asked once: an element asked alone goes through every animation of its document, so a page of cells easing in asked one by one stood still for 0.6 s at 4,800. */
export function easesOf(els: readonly Element[]): Eases {
  const asked = new Set(els);
  const out = new Map<Element, CSSTransition[]>();
  for (const root of new Set(els.map((el) => el.getRootNode()))) {
    // One off the page, whose root is an element or a fragment, runs none.
    const running = isDocumentOrShadow(root) ? root.getAnimations() : [];
    for (const one of running) {
      const effect = one.effect as KeyframeEffect | null;
      const el = effect?.pseudoElement === null ? effect.target : null;
      if (
        el &&
        asked.has(el) &&
        isA(one, "CSSTransition") &&
        one.playState === "running"
      ) {
        out.set(el, [...(out.get(el) ?? []), one]);
      }
    }
  }
  return out;
}

const isDocumentOrShadow = (root: Node): root is Document | ShadowRoot =>
  "getAnimations" in root && !isA(root, "Element");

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
