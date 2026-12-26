/**
 * Which elements of a framed document hold WebKit's listener-region debt,
 * kept from the overlay's first line so a pick never stalls paying it
 * (tune-cascade.ts `unmarkable`).
 *
 * WebKit builds with touch event regions (WPE and GTK always, iOS with site
 * isolation) keep in each element's inherited style the event listener
 * region types of its own listeners and its parent's
 * (StyleAdjuster.cpp `computeEventListenerRegionTypes`): a kind's type for
 * any listener of it, and its non-passive type for one that isn't passive.
 * A touch, pointer or gesture listener added to an element tells the
 * document (Node.cpp `tryAddEventListener`), and in a document with a
 * parent document `Document::didAddTouchEventHandler` returns before it
 * invalidates the element. So an element that gains a type after it was
 * styled keeps stale types, and its next restyle, for any reason, resolves
 * its whole subtree: 0.9 s for the dashboard's shell row at 400 rows, until
 * main declared its kinds on the document before styling (b8448def28). A
 * listener taken away invalidates the element there and then, which pays
 * what it held.
 *
 * So in WebKit, in a frame, every listener of those kinds is heard as it
 * comes: `addEventListener` and `removeEventListener`, the `on…` handler
 * properties and `setAttribute` and `toggleAttribute` of `on…`. An element
 * holds the debt when it gains a type that neither it, nor an ancestor of
 * its flat tree, nor the document or the window carries (nothing in its
 * style had it), once it has been styled: connected since a frame was drawn,
 * by when the document has an animation frame since the element (or the
 * ancestor last put in) came into the page, an observer of the page's
 * insertions counting them. An element put in and given its listeners in one
 * frame (a framework's mount) is styled with them, and holds nothing.
 *
 * Not seen, so a mark there could pay what it holds (a slow mark, never a
 * wrong read): a style the page asked for between putting an element in and
 * listening on it in one frame, a `once` listener after it fired, one an
 * aborted signal took away, an attribute set through an `Attr`. Counted as
 * a debt though none may be: an element under `display: none`, which WebKit
 * styles only once shown.
 */

import { MutationWatch } from "@cawco/core/realm";
import { engine } from "./engine";
import {
  finished,
  nextTask,
  type Steps,
  sliced,
  stepSpent,
} from "./tune-slices";

/** The kinds whose types a style carries, with whether a non-passive listener adds a second (`touchcancel`'s is the same type). */
const KINDS = new Map<string, boolean>([
  ["touchstart", true],
  ["touchmove", true],
  ["touchend", true],
  ["touchcancel", false],
  ["touchforcechange", true],
  ["pointerdown", true],
  ["pointerup", true],
  ["pointermove", true],
  ["pointerover", true],
  ["pointerout", true],
  ["pointerenter", true],
  ["pointerleave", true],
  ["gesturestart", true],
  ["gesturechange", true],
  ["gestureend", true],
]);

/** The kinds a listener on the window, the document, its root or its body is passive for unless it says otherwise (WHATWG DOM, "default passive value"). */
const PASSIVE_AT_ROOTS = new Set(["touchstart", "touchmove"]);

interface Heard {
  callback: unknown;
  capture: boolean;
  passive: boolean;
}

/** What a window answers Tune of its debts, under {@link DEBTS}. */
export interface Debts {
  /** Whether `el` gained a type after it was styled that nothing in its style had. */
  holds: (el: Element) => boolean;
  /** `el` restyled whole by a mark of Tune's (its subtree resolved): what it and every element under it held is paid. */
  paid: (el: Element) => void;
}

const DEBTS = Symbol.for("cawco.tune.debts");
type Watched = Window & typeof globalThis & { [DEBTS]?: Debts };

/** What `view` heard of its listeners; null where nothing of Tune's heard them (a frame the preview didn't serve). */
export const debtsOf = (view: Window): Debts | null =>
  (view as Watched)[DEBTS] ?? null;

const isElement = (target: unknown): target is Element =>
  typeof target === "object" &&
  target !== null &&
  (target as Node).nodeType === 1;

/** An element's parent along the flat tree, which its style inherits from. */
function styleParent(el: Element): Element | null {
  if (el.assignedSlot) {
    return el.assignedSlot;
  }
  if (el.parentElement) {
    return el.parentElement;
  }
  const up = el.parentNode as (Node & { host?: Element }) | null;
  return up?.host ?? null;
}

/** Hears `view`'s listeners of the kinds a style carries, where WebKit leaves an element's types stale: in a frame. */
export function watchDebts(view: Window): void {
  const win = view as Watched;
  if (engine !== "webkit" || win === win.top || win[DEBTS]) {
    return;
  }
  const doc = win.document;
  const own = new WeakMap<EventTarget, Map<string, Heard[]>>();
  const handlers = new WeakMap<EventTarget, Set<string>>();
  const holding = new WeakSet<Element>();

  // The frames drawn since the overlay began, counted where the page puts something in: what stood before the first is unstyled.
  const frame = win.requestAnimationFrame.bind(win);
  let drawn = 0;
  let asked = false;
  const insertedAt = new WeakMap<Node, number>();
  /** Insertions heard and not yet taken into {@link insertedAt}, each batch with the frames drawn as it came. */
  const due: { at: number; records: MutationRecord[] }[] = [];
  let taking = false;
  const counted = () => {
    if (!asked) {
      asked = true;
      frame(() => {
        drawn += 1;
        asked = false;
      });
    }
  };
  /** Every batch due taken in, a record or more a step. One taken in whole while a slicer is within it (below) is met twice: the later frame stands. */
  const takeSteps = function* (): Steps<void> {
    for (let [batch] = due; batch; [batch] = due) {
      for (const { addedNodes } of batch.records) {
        for (const node of addedNodes) {
          insertedAt.set(node, Math.max(insertedAt.get(node) ?? 0, batch.at));
        }
        if (stepSpent()) {
          yield;
        }
      }
      if (due[0] === batch) {
        due.shift();
      }
    }
  };
  /** A page's hydration or a list drawn brings thousands of records at once: 13 to 15 ms in one task of WebKit's as the dashboard loaded in dev with 100 and 400 rows more, so they are taken in slices, or as an element is asked of ({@link styled}). */
  const inserted = (records: MutationRecord[]) => {
    if (records.length === 0) {
      return;
    }
    due.push({ at: drawn, records });
    counted();
    if (!taking) {
      taking = true;
      nextTask()
        .then(() => sliced(takeSteps()))
        .finally(() => {
          taking = false;
        });
    }
  };
  const insertions = new MutationWatch(inserted);
  insertions.observe(doc, { childList: true, subtree: true });
  counted();

  /** Whether `el` has been styled: a frame drawn since it, or the ancestor last put in, came into the page. */
  const styled = (el: Element): boolean => {
    inserted(insertions.takeRecords());
    finished(takeSteps());
    let since = 0;
    for (let at: Node | null = el; at; at = at.parentNode) {
      since = Math.max(since, insertedAt.get(at) ?? 0);
    }
    return drawn > since;
  };

  const passiveByDefault = (target: EventTarget, kind: string): boolean =>
    PASSIVE_AT_ROOTS.has(kind) &&
    (target === win ||
      target === doc ||
      target === doc.documentElement ||
      target === doc.body);

  /** Whether `node` carries `kind` (its non-passive type, where `active`) by a listener, a handler property or a handler attribute. */
  const carries = (
    node: EventTarget,
    kind: string,
    active: boolean
  ): boolean => {
    if (
      own
        .get(node)
        ?.get(kind)
        ?.some((one) => !(active && one.passive))
    ) {
      return true;
    }
    const handler =
      handlers.get(node)?.has(kind) ||
      (isElement(node) && node.hasAttribute(`on${kind}`));
    return Boolean(handler) && !(active && passiveByDefault(node, kind));
  };

  /** `target` gains a listener of `kind`: where it is a styled element and nothing in its style carried the type, it holds the debt. */
  const gains = (target: EventTarget, kind: string, passive: boolean): void => {
    if (
      !(isElement(target) && target.isConnected) ||
      holding.has(target) ||
      !styled(target)
    ) {
      return;
    }
    const nodes: EventTarget[] = [];
    for (let at: Element | null = target; at; at = styleParent(at)) {
      nodes.push(at);
    }
    nodes.push(doc, win);
    const newType = !nodes.some((node) => carries(node, kind, false));
    const newActive =
      !passive &&
      KINDS.get(kind) === true &&
      !nodes.some((node) => carries(node, kind, true));
    if (newType || newActive) {
      holding.add(target);
    }
  };

  /** `target` lost a listener of a kind: WebKit invalidates it, which pays what it held. */
  const loses = (target: EventTarget): void => {
    if (isElement(target)) {
      holding.delete(target);
    }
  };

  const optionsOf = (
    target: EventTarget,
    kind: string,
    options: unknown
  ): { capture: boolean; passive: boolean } => {
    if (typeof options === "boolean") {
      return { capture: options, passive: passiveByDefault(target, kind) };
    }
    const said = (options ?? {}) as { capture?: unknown; passive?: unknown };
    return {
      capture: Boolean(said.capture),
      passive:
        said.passive === undefined
          ? passiveByDefault(target, kind)
          : Boolean(said.passive),
    };
  };

  const proto = win.EventTarget.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  proto.addEventListener = function (
    this: EventTarget,
    type: string,
    callback: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions | boolean
  ) {
    if (callback && KINDS.has(type)) {
      const { capture, passive } = optionsOf(this, type, options);
      let kinds = own.get(this);
      if (!kinds) {
        kinds = new Map();
        own.set(this, kinds);
      }
      const list = kinds.get(type) ?? [];
      if (
        !list.some(
          (one) => one.callback === callback && one.capture === capture
        )
      ) {
        gains(this, type, passive);
        list.push({ callback, capture, passive });
        kinds.set(type, list);
      }
    }
    return add.call(this, type, callback, options);
  };
  proto.removeEventListener = function (
    this: EventTarget,
    type: string,
    callback: EventListenerOrEventListenerObject | null,
    options?: EventListenerOptions | boolean
  ) {
    const list = KINDS.has(type) ? own.get(this)?.get(type) : undefined;
    if (list) {
      const capture =
        typeof options === "boolean" ? options : Boolean(options?.capture);
      const at = list.findIndex(
        (one) => one.callback === callback && one.capture === capture
      );
      if (at >= 0) {
        list.splice(at, 1);
        loses(this);
      }
    }
    return remove.call(this, type, callback, options);
  };

  /** A handler property set or cleared: a listener gained or lost. */
  const handled = (target: EventTarget, kind: string, on: boolean): void => {
    let set = handlers.get(target);
    if (!set) {
      set = new Set();
      handlers.set(target, set);
    }
    if (on && !set.has(kind)) {
      gains(target, kind, passiveByDefault(target, kind));
      set.add(kind);
    } else if (!on && set.delete(kind)) {
      loses(target);
    }
  };
  // The window's own handlers stand on it (WebIDL `[Global]`), every other's on its prototype.
  for (const holder of [
    win.HTMLElement?.prototype,
    win.SVGElement?.prototype,
    win.Document?.prototype,
    win,
  ] as (object | undefined)[]) {
    for (const kind of KINDS.keys()) {
      const name = `on${kind}`;
      const described = holder
        ? Object.getOwnPropertyDescriptor(holder, name)
        : undefined;
      const { get, set } = described ?? {};
      if (!(holder && described?.configurable && get && set)) {
        continue;
      }
      Object.defineProperty(holder, name, {
        ...described,
        set(this: EventTarget, value: unknown) {
          handled(
            this,
            kind,
            typeof value === "function" ||
              (typeof value === "object" && value !== null)
          );
          set.call(this, value);
        },
      });
    }
  }

  const element = win.Element.prototype;
  const { removeAttribute, setAttribute, toggleAttribute } = element;
  const kindOf = (name: string): string | null => {
    const lower = String(name).toLowerCase();
    return lower.startsWith("on") && KINDS.has(lower.slice(2))
      ? lower.slice(2)
      : null;
  };
  element.setAttribute = function (this: Element, name: string, value: string) {
    const kind = kindOf(name);
    if (kind && !this.hasAttribute(name)) {
      gains(this, kind, passiveByDefault(this, kind));
    }
    setAttribute.call(this, name, value);
  };
  element.toggleAttribute = function (
    this: Element,
    name: string,
    force?: boolean
  ) {
    const kind = kindOf(name);
    const had = this.hasAttribute(name);
    if (kind && !had && force !== false) {
      gains(this, kind, passiveByDefault(this, kind));
    }
    const now = toggleAttribute.call(this, name, force);
    if (kind && had && !now) {
      loses(this);
    }
    return now;
  };
  element.removeAttribute = function (this: Element, name: string) {
    const kind = kindOf(name);
    if (kind && this.hasAttribute(name)) {
      loses(this);
    }
    removeAttribute.call(this, name);
  };

  win[DEBTS] = {
    holds: (el) => holding.has(el),
    paid: (el) => {
      // Its flat tree's whole, its shadow trees' too, as the restyle resolved it.
      const work: Element[] = [el];
      for (let at = work.pop(); at; at = work.pop()) {
        holding.delete(at);
        work.push(...at.children, ...(at.shadowRoot?.children ?? []));
      }
    },
  };
}
