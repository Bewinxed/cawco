/**
 * Where a declaration a write gives counts on an element (core
 * `TuneWhen`). A class's CSS holds rules that never are the element's
 * where it stands at rest: one for its `::before`, one for a child, one
 * for a group's state the element isn't in, one under a width or a
 * container size the page isn't at. The browser judges each on the element:
 * its selector, the class put as `:scope`, matched with every pick state
 * away; each `@media` and `@supports` round it as the element's window
 * takes it; each `@container` against the containers round the element
 * as the page has them, a style query's included. A declaration of a rule
 * that doesn't hold is none of the element's: it is neither measured,
 * drawn, read at rest nor checked after a keep.
 */

import { viewOf } from "@cawco/core/realm";
import type { TuneGives, TuneWhen } from "@cawco/core/stage-tune";
import { atRest, safeMatch } from "./tune-cascade-selectors";
import { containerHolds } from "./tune-outside";

/** A group rule's name and prelude, as a condition names it (`@media (width >= 900px)`). */
const GROUP = /^@([\w-]+)\s*(.*)$/su;

/**
 * One pick's judge of where a write's declarations count. What a window
 * says of a media or a supports condition, and what a container query
 * says of an element, is kept for the pick: WebKit makes a new list for
 * each `matchMedia`, and a pick of the rail's rows asked it 345 times
 * (4 to 15 ms, more each pick as the lists stood).
 */
export class Holds {
  private readonly outside: (doc: Document) => ShadowRoot;
  private readonly queried = new WeakMap<Element, Map<string, boolean>>();
  private readonly told = new WeakMap<Window, Map<string, boolean>>();

  /** `outside`: Tune's own root in a document, where a container is stood up to be asked. */
  constructor(outside: (doc: Document) => ShadowRoot) {
    this.outside = outside;
  }

  /** Of `gives`, the declarations that count on `el` where it stands, at rest. */
  on(el: Element, gives: readonly TuneGives[]): [string, string][] {
    return gives.flatMap(([name, value, when]): [string, string][] =>
      when === undefined || this.holds(el, when) ? [[name, value]] : []
    );
  }

  private holds(el: Element, { conditions, selector }: TuneWhen): boolean {
    return (
      safeMatch(el, atRest(selector)) &&
      conditions.every((one) => this.condition(el, one))
    );
  }

  /** Whether group rule `text` holds for `el`: a layer always; `@starting-style` never at rest, nor one the page can't be asked of. */
  private condition(el: Element, text: string): boolean {
    const [, name = "", prelude = ""] = text.match(GROUP) ?? [];
    switch (name.toLowerCase()) {
      case "layer":
        return true;
      case "media":
      case "supports":
        return this.window(viewOf(el), text, name, prelude);
      case "container":
        return this.container(el, prelude);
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

  private container(el: Element, query: string): boolean {
    let verdicts = this.queried.get(el);
    if (!verdicts) {
      verdicts = new Map();
      this.queried.set(el, verdicts);
    }
    let holds = verdicts.get(query);
    if (holds === undefined) {
      holds = containerHolds(el, this.outside(el.ownerDocument), query);
      verdicts.set(query, holds);
    }
    return holds;
  }
}
