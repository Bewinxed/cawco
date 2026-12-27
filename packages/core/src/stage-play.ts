/**
 * What a story's `play` is handed on the canvas (CSF's play function,
 * storybook.js.org/docs/writing-stories/play-function): `update` changes the
 * live instance's props without a re-mount, so the component's own motion
 * plays; `userEvent` dispatches pointer and key events from script (a hover
 * also puts the rewrite's `.cawco-hover` on the element, since no script can
 * make the browser's own `:hover` match), and on a measuring page sends real
 * input instead (agent canvas real-input.ts); `canvas` finds elements in the
 * frame and the layers it opened by their words and roles, a small kin of
 * Testing Library's queries: a role and a name are the accessibility tree's,
 * as Testing Library reads them (dom-accessibility-api), so what an element
 * hides from readers (`aria-hidden`, a morph's letters) names nothing and a
 * reader's own words (a visually hidden span) do.
 *
 * A play's own `document` and `window` are the drawing's, as in Storybook's
 * frame: a width's document imports the states file itself (agent canvas
 * frame-doc.ts), so its plays, its `beforeEach` and every helper they import
 * are evaluated in that window, a story's own copies of them too (own.ts).
 */

import { quote } from "@cawco/providers/quote";
import {
  computeAccessibleName,
  getRole,
  isInaccessible,
  isSubtreeInaccessible,
} from "dom-accessibility-api";
import { isA, viewOf } from "./realm";

const settle = () =>
  new Promise<void>((done) => requestAnimationFrame(() => done()));

const POINTER = { bubbles: true, cancelable: true, composed: true } as const;

/** Where a pointer on `el` stands: its middle, in its own window. */
const middleOf = (el: Element) => {
  const box = el.getBoundingClientRect();
  return { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
};

/**
 * What stands where `el` stood, at `at`: `el` itself while it is in the
 * page, else the control drawn in its place. A control may draw itself again
 * as the pointer enters it (one that builds its tooltip then), and a hand
 * presses what is under it: pressed on, the one taken out heard nothing.
 */
function standing(
  el: Element,
  { clientX, clientY }: ReturnType<typeof middleOf>,
  roots: readonly HTMLElement[]
): Element {
  if (el.isConnected) {
    return el;
  }
  const hit = el.ownerDocument.elementFromPoint(clientX, clientY);
  // Never what stands under a drawing no press reaches yet: a page mounts one inert until it stands, over parts of its own.
  if (hit && roots.some((root) => root.contains(hit))) {
    return hit.closest(el.localName) ?? hit;
  }
  const under = roots
    .flatMap((root) => [...root.querySelectorAll(el.localName)])
    .filter((one) => {
      const { bottom, left, right, top } = one.getBoundingClientRect();
      return (
        clientX >= left &&
        clientX <= right &&
        clientY >= top &&
        clientY <= bottom
      );
    });
  return under.at(-1) ?? el;
}

/**
 * Every event here is made by its element's own window (realm.ts
 * `viewOf`): one the page made is no `PointerEvent`, nor an `Event`, to the
 * story's code, which then takes a scripted press for none of a mouse's.
 */
function pointer(el: Element, type: string): void {
  const view = viewOf(el);
  const at = middleOf(el);
  if (type.startsWith("pointer")) {
    el.dispatchEvent(
      new view.PointerEvent(type, {
        ...POINTER,
        ...at,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        bubbles: !(type === "pointerenter" || type === "pointerleave"),
      })
    );
  } else {
    el.dispatchEvent(
      new view.MouseEvent(type, {
        ...POINTER,
        ...at,
        bubbles: !(type === "mouseenter" || type === "mouseleave"),
      })
    );
  }
}

/**
 * `char` typed in `el` as the browser enters it: a field's value and its
 * `input`; in an editable element, its document's own editing at the end of
 * its words, which says the `beforeinput` and `input` a real key does.
 */
function enter(el: Element, char: string): void {
  if (isA(el, "HTMLInputElement") || isA(el, "HTMLTextAreaElement")) {
    const view = viewOf(el);
    el.value += char;
    el.dispatchEvent(
      new view.InputEvent("input", {
        ...POINTER,
        data: char,
        inputType: "insertText",
      })
    );
  } else if (isA(el, "HTMLElement") && el.isContentEditable) {
    const doc = el.ownerDocument;
    const selection = doc.getSelection();
    if (!el.contains(selection?.focusNode ?? null)) {
      selection?.selectAllChildren(el);
      selection?.collapseToEnd();
    }
    doc.execCommand("insertText", false, char);
  }
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"]),[contenteditable="true"]';

export interface UserEvent {
  click: (el: Element) => Promise<void>;
  hover: (el: Element) => Promise<void>;
  keyboard: (key: string) => Promise<void>;
  tab: () => Promise<void>;
  type: (el: Element, text: string) => Promise<void>;
  unhover: (el: Element) => Promise<void>;
  wait: (ms: number) => Promise<void>;
}

/** Events made in script into a frame and the layers it opened, its focus kept inside it: the person's browser's plays, which no DevTools Protocol reaches. */
export function userEventIn(
  frame: HTMLElement,
  layers: () => readonly HTMLElement[] = () => []
): UserEvent {
  const roots = () => [frame, ...layers()];
  const key = async (target: Element, name: string) => {
    const view = viewOf(target);
    for (const type of ["keydown", "keypress", "keyup"]) {
      target.dispatchEvent(
        new view.KeyboardEvent(type, { ...POINTER, key: name })
      );
    }
    await settle();
  };
  return {
    async hover(el) {
      for (const type of [
        "pointerover",
        "pointerenter",
        "mouseover",
        "mouseenter",
        "pointermove",
        "mousemove",
      ]) {
        pointer(el, type);
      }
      const at = middleOf(el);
      el.classList.add("cawco-hover");
      await settle();
      standing(el, at, roots()).classList.add("cawco-hover");
    },
    async unhover(el) {
      el.classList.remove("cawco-hover", "cawco-active");
      for (const type of [
        "pointerout",
        "pointerleave",
        "mouseout",
        "mouseleave",
      ]) {
        pointer(el, type);
      }
      await settle();
    },
    async click(aimed) {
      const at = middleOf(aimed);
      await this.hover(aimed);
      const el = standing(aimed, at, roots());
      refuseDisabled(el);
      pointer(el, "pointerdown");
      pointer(el, "mousedown");
      el.classList.add("cawco-active");
      if (isA(el, "HTMLElement")) {
        el.focus();
      }
      pointer(el, "pointerup");
      pointer(el, "mouseup");
      el.classList.remove("cawco-active");
      if (isA(el, "HTMLElement")) {
        el.click();
      }
      await settle();
    },
    async type(el, text) {
      if (isA(el, "HTMLElement")) {
        el.focus();
      }
      const view = viewOf(el);
      for (const char of text) {
        el.dispatchEvent(
          new view.KeyboardEvent("keydown", { ...POINTER, key: char })
        );
        enter(el, char);
        el.dispatchEvent(
          new view.KeyboardEvent("keyup", { ...POINTER, key: char })
        );
      }
      el.dispatchEvent(new view.Event("change", { bubbles: true }));
      await settle();
    },
    keyboard: (name) => {
      const active = frame.ownerDocument.activeElement;
      return key(active && frame.contains(active) ? active : frame, name);
    },
    async tab() {
      const all = [...frame.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const active = frame.ownerDocument.activeElement;
      const at = isA(active, "HTMLElement") ? all.indexOf(active) : -1;
      all[(at + 1) % Math.max(1, all.length)]?.focus();
      await settle();
    },
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
}

/** A control the browser takes no press on while it is `disabled`. */
const CONTROL = "button, input, select, textarea, option, optgroup";

/**
 * Refuses a play's press on `el` where it stands in a control that is
 * disabled: the browser gives a person's press there to nothing, and a play
 * that went on drew the state before the press under its story's name.
 */
export function refuseDisabled(el: Element): void {
  const control = el.closest(CONTROL);
  if (control?.matches(":disabled")) {
    throw new Error(
      `The play pressed ${elementSaid(control)}, which is disabled, so the press does nothing.`
    );
  }
}

/** An element's rendered text (`innerText`), when it is an HTML element; else undefined. */
const renderedText = (el: Element): string | undefined =>
  "innerText" in el && typeof el.innerText === "string"
    ? el.innerText
    : undefined;

const matches = (text: string, want: string | RegExp): boolean =>
  typeof want === "string" ? text.trim() === want.trim() : want.test(text);

const WHITESPACE = /\s+/gu;

/** An element as a refusal lists it: its role, else its tag, and its name. */
export const elementSaid = (el: Element): string => {
  const name = computeAccessibleName(el).replace(WHITESPACE, " ");
  return `${getRole(el) ?? el.localName}${name ? ` “${quote(name)}”` : ""}`;
};

export interface CanvasQueries {
  getByRole: (role: string, options?: { name?: string | RegExp }) => Element;
  getByTestId: (id: string) => Element;
  getByText: (text: string | RegExp) => Element;
  queryAllByRole: (
    role: string,
    options?: { name?: string | RegExp }
  ) => Element[];
  queryAllByTestId: (id: string) => Element[];
  queryAllByText: (text: string | RegExp) => Element[];
  queryByRole: (
    role: string,
    options?: { name?: string | RegExp }
  ) => Element | null;
  queryByText: (text: string | RegExp) => Element | null;
  querySelector: (selector: string) => Element | null;
  querySelectorAll: (selector: string) => Element[];
}

/**
 * Whether `el`, in the frame or layer `root`, is in the accessibility tree
 * as the drawing holds it: not inside an inert or `aria-hidden` subtree of
 * `root`, and rendered and visible. A role query skips the rest, as Testing
 * Library's `*ByRole` does by default: a layer built ahead and kept shut
 * (bits-ui's `forceMount`) holds options no one can reach. What holds
 * `root` is the stage's, not the drawing's: the rig a move is played in
 * off screen is `aria-hidden` (agent canvas rig.ts), and read past `root`
 * it hid every element of every move's frame.
 */
const accessible = (el: Element, root: Element): boolean => {
  const hidden = el.closest('[inert], [aria-hidden="true"]');
  return (
    (hidden === null || !root.contains(hidden)) &&
    !isInaccessible(el, {
      isSubtreeInaccessible: (node) =>
        root.contains(node) && isSubtreeInaccessible(node),
    }) &&
    el.checkVisibility({ visibilityProperty: true })
  );
};

const ARTICLED = /^[aeiou]/u;

/** Runs one query: as it stands, or marked as the stage's own work on a measuring page (agent canvas harness.ts). */
type QueryRun = <T>(query: () => T) => T;

/**
 * The frame's elements by their words, roles and test ids, with those of
 * the `layers` it opened outside itself (a popover's content portalled to
 * the body), searched after it: what a person sees of the drawing. A
 * `getBy` that finds none throws, as Testing Library's does, and takes the
 * first of several. Each query runs through `run`.
 */
export function queriesIn(
  frame: HTMLElement,
  layers: () => readonly HTMLElement[] = () => [],
  run: QueryRun = (query) => query()
): CanvasQueries {
  const roots = () => [frame, ...layers()];
  const all = () => roots().flatMap((root) => [...root.querySelectorAll("*")]);
  const allByText = (want: string | RegExp) =>
    all().filter(
      (el) =>
        [...el.childNodes].some(
          (node) =>
            node.nodeType === Node.TEXT_NODE &&
            matches(node.textContent ?? "", want)
        ) ||
        (matches(renderedText(el) ?? "", want) && el.childElementCount === 0)
    );
  const allByRole = (role: string, options?: { name?: string | RegExp }) =>
    roots().flatMap((root) =>
      [...root.querySelectorAll("*")].filter(
        (el) =>
          getRole(el) === role &&
          accessible(el, root) &&
          (options?.name === undefined ||
            matches(computeAccessibleName(el), options.name))
      )
    );
  const allByTestId = (id: string) =>
    roots().flatMap((root) => [
      ...root.querySelectorAll(`[data-testid="${CSS.escape(id)}"]`),
    ]);
  const byText = (want: string | RegExp) => allByText(want)[0] ?? null;
  const byRole = (role: string, options?: { name?: string | RegExp }) =>
    allByRole(role, options)[0] ?? null;
  const found = <T>(value: T | null, what: string): T => {
    if (value === null) {
      throw new Error(
        `Nothing in the frame or the layers it opened is ${what}.`
      );
    }
    return value;
  };
  return {
    queryAllByText: (text) => run(() => allByText(text)),
    queryAllByRole: (role, options) => run(() => allByRole(role, options)),
    queryAllByTestId: (id) => run(() => allByTestId(id)),
    queryByText: (text) => run(() => byText(text)),
    getByText: (text) =>
      found(
        run(() => byText(text)),
        `the text ${String(text)}`
      ),
    queryByRole: (role, options) => run(() => byRole(role, options)),
    getByRole: (role, options) =>
      found(
        run(() => byRole(role, options)),
        `${ARTICLED.test(role) ? "an" : "a"} ${role}${options?.name ? ` named ${String(options.name)}` : ""}`
      ),
    getByTestId: (id) =>
      found(
        run(() => allByTestId(id)[0] ?? null),
        `test id ${id}`
      ),
    querySelector: (selector) =>
      run(
        () =>
          roots()
            .map((root) => root.querySelector(selector))
            .find((one) => one !== null) ?? null
      ),
    querySelectorAll: (selector) =>
      run(() =>
        roots().flatMap((root) => [...root.querySelectorAll(selector)])
      ),
  };
}
