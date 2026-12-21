/**
 * Where a declaration a write gives counts on an element (core
 * `TuneWhen`). A class's CSS holds rules that never are the element's
 * where it stands at rest: one for its `::before`, one for a child, one
 * for a group's state the element isn't in, one under a width or a
 * container size the page isn't at. Each is judged on the element: its
 * selector, the class put as `:scope`, matched by the browser with every
 * pick state away; each `@media` and `@supports` round it as the element's
 * window takes it; each `@container` by Tune's one judge of container
 * conditions (tune-container.ts, which the cascade read and `appliesOn`
 * ask too). A declaration of a rule that doesn't hold is none of the
 * element's: it is neither measured, drawn, read at rest nor checked after
 * a keep. One under a container condition the judge leaves undecided is
 * none of them either, and the write it is of is not proven
 * ({@link Holds.undecided}): it is never taken to hold or not.
 */

import { viewOf } from "@cawco/core/realm";
import type { TuneGives, TuneWhen } from "@cawco/core/stage-tune";
import { atRest, safeMatch } from "./tune-cascade-selectors";
import { Containers } from "./tune-container";

/** A group rule's name and prelude, as a condition names it (`@media (width >= 900px)`). */
const GROUP = /^@([\w-]+)\s*(.*)$/su;

/** A condition's verdict on an element: it holds or not, or why it can't be told. */
type Held = boolean | { undecided: string };

/**
 * One pick's judge of where a write's declarations count. What a window
 * says of a media or a supports condition, and what a container condition
 * says of an element, is kept for the pick: WebKit makes a new list for
 * each `matchMedia`, and a pick of the rail's rows asked it 345 times
 * (4 to 15 ms, more each pick as the lists stood).
 */
export class Holds {
  private readonly containers = new Containers();
  private readonly told = new WeakMap<Window, Map<string, boolean>>();

  /** Of `gives`, the declarations that count on `el` where it stands, at rest: those of a rule that holds there, decided. */
  on(el: Element, gives: readonly TuneGives[]): [string, string][] {
    return gives.flatMap(([name, value, when]): [string, string][] =>
      when === undefined || this.holds(el, when) === true ? [[name, value]] : []
    );
  }

  /**
   * The state `gives` count in on `el`, where every one that counts there
   * now does by its rule's selector alone (a variant's `:where([aria-expanded="true"])`,
   * a group's open state): that selector at rest, which the element leaves
   * as the page moves on (its sub-menu closes), and with it what they give.
   * Null where one counts by no state (the rule is the class's own), or
   * none counts now.
   */
  stateOf(el: Element, gives: readonly TuneGives[]): string | null {
    let state: string | null = null;
    for (const [, , when] of gives) {
      const held = when === undefined ? true : this.holds(el, when);
      if (held !== true) {
        continue;
      }
      if (when === undefined || when.selector.trim() === ":scope") {
        return null;
      }
      const selector = atRest(when.selector);
      if (state !== null && state !== selector) {
        return null;
      }
      state = selector;
    }
    return state;
  }

  /** Why a declaration of `gives` can't be told to count on `el` or not: a container condition of a rule whose selector matches there that the judge leaves undecided; null where every one is decided. */
  undecided(el: Element, gives: readonly TuneGives[]): string | null {
    for (const [, , when] of gives) {
      const held = when === undefined ? true : this.holds(el, when);
      if (typeof held === "object") {
        return held.undecided;
      }
    }
    return null;
  }

  private holds(el: Element, { conditions, selector }: TuneWhen): Held {
    if (!safeMatch(el, atRest(selector))) {
      return false;
    }
    let doubt: { undecided: string } | null = null;
    for (const one of conditions) {
      const held = this.condition(el, one);
      if (held === false) {
        return false;
      }
      if (typeof held === "object") {
        doubt ??= held;
      }
    }
    return doubt ?? true;
  }

  /** Whether group rule `text` holds for `el`: a layer always; `@starting-style` never at rest, nor one the page can't be asked of. */
  private condition(el: Element, text: string): Held {
    const [, name = "", prelude = ""] = text.match(GROUP) ?? [];
    switch (name.toLowerCase()) {
      case "layer":
        return true;
      case "media":
      case "supports":
        return this.window(viewOf(el), text, name, prelude);
      case "container": {
        const verdict = this.containers.decide(el, prelude);
        return "holds" in verdict ? verdict.holds : verdict;
      }
      default:
        return false;
    }
  }

  /** What `view` says of a media or a supports condition, asked once a pick. */
  private window(
    view: Window & typeof globalThis,
    text: string,
    name: string,
    prelude: string
  ): boolean {
    let told = this.told.get(view);
    if (!told) {
      told = new Map();
      this.told.set(view, told);
    }
    let holds = told.get(text);
    if (holds === undefined) {
      holds =
        name.toLowerCase() === "media"
          ? view.matchMedia(prelude).matches
          : view.CSS.supports(prelude);
      told.set(text, holds);
    }
    return holds;
  }
}
