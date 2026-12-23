/**
 * The overlay's witness of the person's presses, and its one hold on the
 * doc's worker (core page-writes.ts): what makes a page's answers the
 * person's own, whatever the page's script does.
 *
 * It runs first of the overlay (overlay.ts imports it before anything),
 * before any script of the page's, and takes then all it will ever use:
 * the browser's own functions and getters it calls (so a page that patches
 * a prototype later changes nothing it reads), a setter on the window the
 * page's write key is handed to (core `WRITE_KEY_GLOBAL`), which no script
 * can replace, and its listeners on the window, in capture, ahead of every
 * listener of the page's. The key comes in the load's key script, right
 * after the overlay's tag (core page-writes.ts): its text no script reads,
 * and the setter hands what it sets to the worker alone, once.
 *
 * The doc's worker holds the key, the doc's socket and the Send
 * (doc-worker.ts). The witness starts it, tells it whether a key is coming
 * and the place it may take it (this page's origin, its artifact), hands it
 * the key as it comes, and talks to it on a
 * port of a channel of its own: every message of the overlay's goes there
 * wrapped as what the page says (`say`), and every press the witness saw
 * goes there as a press (`press`), which no other code can send. The
 * worker hears nothing else after its first message, so a page that gets
 * hold of the worker object reaches nothing. What it answers comes back on
 * the port, read through the browser's own getter.
 *
 * A press is a trusted event (a script dispatches none) on the page: a
 * pointer pressed or let go, a click, a key, typing, a change, a drop; or
 * the host's answer to its place picker. What it lets the page write is
 * credit.ts's: each key the pressed element stands in, by its choice
 * (`data-cawco-choice`), the values it keeps (`data-cawco-keeps`) and a
 * field's own key, through a popup a control there controls
 * (`aria-controls`); an option clicked, or named by its digit from its
 * choice's Other, bound to that option; a Send. Typing and a change a
 * script made are trusted too (`execCommand`, `checkbox.click()`): they are
 * the person's only where the browser itself made them, or a press of theirs
 * is still on its way through the page ({@link hears}).
 *
 * A decision page's cards are the house's own (core `CARDS_DATA`), in a root
 * of their own, and the rest of the page is a project's: a press lets the
 * page write only what stands in that root, and there no more than it says.
 * An option clicked is a pick as the overlay takes it for one
 * ({@link witness.picks}), and a note is the text the person typed in the
 * card's own field ({@link typedOf}).
 *
 * Ink the person rubs out (the pen's eraser, or the ink's own icon and menu,
 * {@link witness.erases}) goes to the worker as that (`rubs`).
 */

import { CARDS_HOST } from "@cawco/core/house-root";
import {
  CARDS_DATA,
  KEEPS_ATTRIBUTE,
  KEYED_DATA,
  SEND_ATTRIBUTE,
  WRITE_KEY_GLOBAL,
} from "@cawco/core/page-writes";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import {
  type Credits,
  credit,
  credited,
  noCredits,
  pressOf,
  SEND,
  sendPressed,
  type TypedField,
} from "./credit";
import type { FromWorker, ToWorker, Trust } from "./doc-wire";

/** The doc worker's bundle (doc-worker.ts), its text put in by the overlay's build (preview proxy.ts `bundleScript`). */
declare const __CAWCO_DOC_WORKER__: string;

/** What a write or a Send no press of the person's made is refused with, to the page's script alone. */
export const NOT_PRESSED = pageWritesWords.notPressed;

// ---- What it takes before any script of the page's -------------------------

const { apply } = Reflect;
const getterOf = (proto: object, name: string) =>
  Object.getOwnPropertyDescriptor(proto, name)?.get as
    ((...args: unknown[]) => unknown) | undefined;
const call = <T>(fn: unknown, self: unknown, ...args: unknown[]): T =>
  apply(fn as (...args: unknown[]) => unknown, self, args) as T;

const { composedPath, stopImmediatePropagation } = Event.prototype;
const phaseOf = getterOf(Event.prototype, "eventPhase");
const typeOf = getterOf(Event.prototype, "type");
const keyOfEvent = getterOf(KeyboardEvent.prototype, "key");
const metaOf = getterOf(KeyboardEvent.prototype, "metaKey");
const ctrlOf = getterOf(KeyboardEvent.prototype, "ctrlKey");
const pointerTypeOf = getterOf(PointerEvent.prototype, "pointerType");
const buttonOf = getterOf(MouseEvent.prototype, "button");
const buttonsOf = getterOf(MouseEvent.prototype, "buttons");
const xOf = getterOf(MouseEvent.prototype, "clientX");
const yOf = getterOf(MouseEvent.prototype, "clientY");
const dataOf = getterOf(MessageEvent.prototype, "data");
const sourceOf = getterOf(MessageEvent.prototype, "source");
const originOf = getterOf(MessageEvent.prototype, "origin");
const parentOf = getterOf(Node.prototype, "parentElement");
const idOf = getterOf(Element.prototype, "id");
const inputValue = getterOf(HTMLInputElement.prototype, "value");
const inputType = getterOf(HTMLInputElement.prototype, "type");
const areaValue = getterOf(HTMLTextAreaElement.prototype, "value");
const editableOf = getterOf(HTMLElement.prototype, "isContentEditable");
const currentScriptOf = getterOf(Document.prototype, "currentScript");
const {
  closest,
  getAttribute,
  hasAttribute,
  matches,
  querySelector: queryIn,
} = Element.prototype;
const { contains } = Node.prototype;
const { elementsFromPoint, getElementById } = Document.prototype;
const { querySelector: queryRoot } = DocumentFragment.prototype;
const { querySelector: queryDoc } = Document.prototype;
const { elementsFromPoint: hitsInRoot } = ShadowRoot.prototype;
const { getRootNode } = Node.prototype;
const shadowOf = getterOf(Element.prototype, "shadowRoot");
const { addEventListener } = EventTarget.prototype;
const { postMessage: portPost, start: portStart } = MessagePort.prototype;
const { postMessage: workerPost } = Worker.prototype;
const { now: nowOf } = Performance.prototype;
const { some, find } = Array.prototype;
const perf = performance;
const { escape: cssEscape } = CSS;
const { hasOwnProperty: hasOwn } = Object.prototype;
const { isArray } = Array;
const { freeze, defineProperty } = Object;
const { queueMicrotask: soon } = window;
const WorkerCtor = Worker;
const ChannelCtor = MessageChannel;
const BlobCtor = Blob;
const { createObjectURL: objectUrl, revokeObjectURL: revokeUrl } = URL;
const doc = document;
const win = window;
const { parent } = window;
/** The dashboards that may host this page (core `scriptText` freezes them on the window ahead of the overlay). */
const parents: readonly string[] = freeze([
  ...((window as unknown as { __cawcoParents?: readonly string[] })
    .__cawcoParents ?? []),
]);
/** This page's own origin, as its unforgeable `location` says it now. */
const here = { protocol: location.protocol, host: location.host };
/**
 * The page stands in the iPhone or Mac app's web view: its host script
 * (PreviewController.swift `host`), run before any other, stands a plain
 * object in for `window.parent` on a top-level document and registers the
 * `cawco` message handler. Read here, before any script of the page's, so
 * none in a browser passes for it.
 */
const inApp =
  window.top === window &&
  parent !== win &&
  !!(
    window as unknown as {
      webkit?: { messageHandlers?: { cawco?: unknown } };
    }
  ).webkit?.messageHandlers?.cawco;

const now = (): number => call<number>(nowOf, perf);

/** `value` as an element the browser made, or null: a native getter throws on anything else. */
const asElement = (value: unknown): Element | null => {
  try {
    call(idOf, value);
    return value as Element;
  } catch {
    return null;
  }
};
const attr = (el: Element, name: string): string | null =>
  call<string | null>(getAttribute, el, name);
const near = (el: Element, selector: string): Element | null =>
  call<Element | null>(closest, el, selector);

const tag = asElement(call(currentScriptOf, doc));
/** The artifact the page's key is for, as the hub named it on the tag. */
const keyedArtifact = tag ? attr(tag, "data-artifact") : null;
/** The load's key script follows the tag (core `injectOverlay`, `data-keyed`). */
const keyScripted =
  keyedArtifact !== null &&
  !!tag &&
  call<boolean>(hasAttribute, tag, `data-${KEYED_DATA}`);
/** The page's controls are the house's cards (core `CARDS_DATA`), and the rest of it a project's. */
const carded = !!tag && call<boolean>(hasAttribute, tag, `data-${CARDS_DATA}`);
/** The overlay stands down in this document (overlay.ts): a key that comes is let go. */
let stoodDown = false;
/** The key, or word that none came, went to the worker: nothing more is handed. */
let keyHanded = false;
/** The worker holds the page's key. */
let keyHeld = false;

// ---- The worker and its port -----------------------------------------------

const channel = new ChannelCtor();
const { port1: port, port2: workerPort } = channel;
let worker: Worker | null = null;
/** The page may start no worker here (its policy refused one): it keeps no doc. */
let workerless = false;
let heard: (message: FromWorker) => void = () => undefined;

call(addEventListener, port, "message", (event: MessageEvent) => {
  heard(call<FromWorker>(dataOf, event));
});
call(portStart, port);

/** One message to the worker, on the port alone. */
const toWorker = (
  message:
    | { key: string | null }
    | { rubs: true }
    | { press: string }
    | { say: ToWorker }
) => call(portPost, port, message);

/**
 * The doc's worker, started once: from the overlay's own text of it, as a
 * blob of the page's origin, so its IndexedDB is the page's; told at once
 * the key and where it may take it, with the witness's port. Null where
 * the page's policy refuses a worker: the page keeps no doc. A page served
 * a key starts it as the overlay loads ({@link witness.begin}), before any
 * script of the page's could stand between.
 */
const startWorker = (): Worker | null => {
  if (worker || workerless) {
    return worker;
  }
  try {
    const url = call<string>(
      objectUrl,
      URL,
      new BlobCtor([__CAWCO_DOC_WORKER__], { type: "text/javascript" })
    );
    worker = new WorkerCtor(url, { name: "cawco-doc" });
    call(revokeUrl, URL, url);
  } catch {
    workerless = true;
    return null;
  }
  const keyed = keyScripted && !stoodDown && !keyHanded;
  const trust: Trust = {
    type: "trust",
    app: inApp,
    keyed,
    artifact: keyed ? keyedArtifact : null,
    protocol: here.protocol,
    host: here.host,
  };
  call(workerPost, worker, trust, [workerPort]);
  return worker;
};

// ---- Presses ---------------------------------------------------------------
//
// A press is built as JSON text from strings alone, through the browser's
// own functions taken above: no array or string method a page may patch is
// called on the way, so no script of the page's adds a key to what the
// witness tells the worker. The witness keeps its own reading of it too,
// what lets the overlay refuse a write before it asks (`lets`): the worker
// keeps none the witness did not tell it of, whatever that reading says.

const { stringify, parse } = JSON;

/** The presses standing now, as the worker keeps them too: what the page may write before it asks. */
const credits: Credits = noCredits();
/** The overlay's own elements (its layer's host): a press there is on CawCo's own control, and lets the page write nothing. */
const own: Element[] = [];
/** The one thing in them a press goes through, to what stands under it: the layer that covers the page, while `when` names it. */
let cover: { el: Element; when: string } | null = null;
/** The root every layer of the overlay's stands in (top-layer.ts), which the document's hits name by its host. */
let layers: ShadowRoot | null = null;

// The lists are read with the browser's own `some` and `find`, which index
// them as they stand: an iterator a page installs on arrays never runs.
const isOwn = (el: Element): boolean =>
  call<boolean>(some, own, (mine: Element) =>
    call<boolean>(contains, mine, el)
  );

/** The shadow root the page's cards stand in; null before they are drawn, and on any other page. */
const cardsRoot = (): unknown => {
  const at = asElement(call(getElementById, doc, CARDS_HOST));
  return at && call<unknown>(shadowOf, at);
};

/** Whether `el` is of the house's own cards, not of the project's components slotted into them. */
const inCards = (el: Element): boolean =>
  carded && call(getRootNode, el) === cardsRoot();

/**
 * What a pointer at the viewport's `x`, `y` lands on, under the overlay's own
 * layer: another layer's there (a pin's disc), else the page's; in a decision
 * page's cards, what stands there in their shadow root.
 */
const underPoint = (x: number, y: number): Element | null => {
  // A root's hits may name what stands outside it too.
  const inRoot = (root: unknown) =>
    asElement(
      call<unknown>(find, call(hitsInRoot, root, x, y), (hit: unknown) => {
        const at = asElement(hit);
        return at !== null && call<boolean>(contains, root, at) && !isOwn(at);
      })
    );
  const layered = layers && inRoot(layers);
  if (layered) {
    return layered;
  }
  const at = asElement(
    call<unknown>(find, call(elementsFromPoint, doc, x, y), (hit: unknown) => {
      const under = asElement(hit);
      return under !== null && under !== layers?.host;
    })
  );
  const cards =
    at && at === call(getElementById, doc, CARDS_HOST)
      ? call<unknown>(shadowOf, at)
      : null;
  return cards ? inRoot(cards) : at;
};

/** The first element of `el`'s own tree that `selector` names. */
const inTreeOf = (el: Element, selector: string): Element | null => {
  const root = call<Node>(getRootNode, el);
  return asElement(call(root === doc ? queryDoc : queryRoot, root, selector));
};

/** One entry of a press's JSON: `key`, and its credit's JSON (credit.ts `Credit`). */
const entry = (key: string, creditJson: string): string =>
  `{"key":${call<string>(stringify, JSON, key)},"credit":${creditJson}}`;
const FREE = '{"kind":"free"}';
const OPTIONS = '{"kind":"options"}';
const valueCredit = (valueJson: string) =>
  `{"kind":"value","value":${valueJson}}`;
/** `a` and `b`, entries of a press's JSON, as one list's. */
const and = (a: string, b: string): string => {
  if (a === "") {
    return b;
  }
  return b === "" ? a : `${a},${b}`;
};

const CHOICE = "data-cawco-choice";
const KEEPS = KEEPS_ATTRIBUTE;
const NAMES_KEYS = `[${CHOICE}],[${KEEPS}]`;
/** How many popups a press may stand in, one controlled by a control in the next. Our call: a menu's submenu. */
const HOPS_MOST = 4;

/** The keys a decision page's own controls keep beside its cards: its dials' values, and a setup's (decisions host Dials.svelte, Setup.svelte, SetupTitle.svelte). */
const keepsHere = (key: string): boolean =>
  !carded ||
  key === "dials" ||
  key === "aim" ||
  key === "stages" ||
  key === "name";

/** Each key of a `data-cawco-keeps` list, space-separated, as entries a press credits freely. */
const keptEntries = (list: string): string => {
  let out = "";
  let word = "";
  for (let i = 0; i <= list.length; i += 1) {
    const char = i < list.length ? list[i] : " ";
    if (char === " ") {
      if (word !== "" && keepsHere(word)) {
        out = and(out, entry(word, FREE));
      }
      word = "";
    } else {
      word += char;
    }
  }
  return out;
};

/**
 * Every state key `from` stands in, as entries a press credits freely: each
 * choice and kept value of its ancestors, and of the control a popup it
 * stands in hangs from, by the control's `aria-controls` naming one of its
 * ancestors' ids. A card of the house's gives none.
 */
const keysOf = (from: Element, hops: number): string => {
  let out = "";
  let el: Element | null = from;
  while (el) {
    const names = near(el, NAMES_KEYS);
    for (let at: Element | null = el; at && at !== names;) {
      const id = call<string>(idOf, at);
      if (id && hops < HOPS_MOST) {
        const control = inTreeOf(
          at,
          `[aria-controls~="${call<string>(cssEscape, CSS, id)}"]`
        );
        if (control && control !== at) {
          out = and(out, keysOf(control, hops + 1));
        }
      }
      at = asElement(call(parentOf, at));
    }
    if (!names) {
      break;
    }
    const choice = attr(names, CHOICE);
    if (choice && !carded) {
      out = and(out, entry(choice, FREE));
    }
    const kept = attr(names, KEEPS);
    if (kept) {
      out = and(out, keptEntries(kept));
    }
    el = asElement(call(parentOf, names));
  }
  return out;
};

/** The option `el` stands in, as an entry crediting that option of its choice; or a key on it, crediting the choice's options; "" outside one. */
const optionEntry = (el: Element, pointed: boolean): string => {
  const option = near(el, "[data-option]");
  const holder = option && near(option, `[${CHOICE}]`);
  const choice = holder && attr(holder, CHOICE);
  const value = option && attr(option, "data-option");
  if (!(holder && choice && value)) {
    return "";
  }
  if (!pointed) {
    return entry(choice, OPTIONS);
  }
  const multiple = call<boolean>(hasAttribute, holder, "data-cawco-multiple");
  return entry(
    choice,
    `{"kind":"${carded ? "press" : "option"}","option":${call<string>(stringify, JSON, value)},"multiple":${multiple ? "true" : "false"}}`
  );
};

/**
 * A digit pressed on a choice's own Other, an option of the person's words
 * and none of its `data-option`s, or on any option of a card's: the option
 * of that choice wearing the digit (the kit's option group, `data-digit`),
 * credited as a press on it is, that option alone; "" for any other key or
 * place.
 */
const digitEntry = (el: Element, key: string): string => {
  if (!(key.length === 1 && key >= "1" && key <= "9")) {
    return "";
  }
  const other = near(
    el,
    carded ? "[data-digit]" : "[data-digit]:not([data-option])"
  );
  const holder = other && near(other, `[${CHOICE}]`);
  const option =
    holder &&
    asElement(
      call(queryIn, holder, `[data-option][data-digit="${key}"]:enabled`)
    );
  return option && near(option, `[${CHOICE}]`) === holder
    ? optionEntry(option, true)
    : "";
};

const FIELDS = "input, select, textarea, [contenteditable]";
const localNameOf = getterOf(Element.prototype, "localName");

/** An input's type the overlay keeps no answer of (fields.ts `UNKEPT`). */
const unkeptType = (type: string): boolean =>
  type === "button" ||
  type === "file" ||
  type === "hidden" ||
  type === "image" ||
  type === "password" ||
  type === "reset" ||
  type === "submit";

/** A field's name (fields.ts `nameOf`), which its own key stands under (credit.ts `credited`), and what a press on it lets: its text as typed, or which options it holds. */
const fieldEntry = (el: Element): string => {
  if (!call<boolean>(matches, el, FIELDS)) {
    return "";
  }
  const key = attr(el, "name") || call<string>(idOf, el);
  if (!key || call<boolean>(hasAttribute, el, "data-cawco-unkept")) {
    return "";
  }
  const name = call<string>(localNameOf, el);
  if (name === "select") {
    return entry(key, OPTIONS);
  }
  if (name === "input") {
    const type = call<string>(inputType, el);
    if (unkeptType(type)) {
      return "";
    }
    if (type === "radio" || type === "checkbox") {
      return entry(key, OPTIONS);
    }
    return entry(
      key,
      valueCredit(call<string>(stringify, JSON, call<string>(inputValue, el)))
    );
  }
  if (name === "textarea") {
    return entry(
      key,
      valueCredit(call<string>(stringify, JSON, call<string>(areaValue, el)))
    );
  }
  return call<boolean>(editableOf, el) ? entry(key, FREE) : "";
};

/**
 * The node a press began on: its composed path's first. Inside an open
 * shadow root (a decision page's cards drawn as a custom element, beside the
 * project's own components in one page) the window's `target` is the root's
 * host, which stands in no choice and no option.
 *
 * One on the overlay is on nothing of the page's (null): the person pressed
 * a control of CawCo's (a grip, a popover, a menu), whatever of the page
 * stands under it, and no hit test runs. The layer that covers the page is
 * no control: a `pointed` press on it, in Comment mode, is on what stands
 * under the point.
 */
const pressedOn = (event: Event, pointed: boolean): Element | null => {
  const path = call<unknown[]>(composedPath, event);
  const first = asElement(path[0]);
  const mine = call<boolean>(some, path, (node: unknown) =>
    call<boolean>(some, own, (one: Element) => one === node)
  );
  if (!mine) {
    return first;
  }
  return pointed &&
    cover !== null &&
    first === cover.el &&
    call<boolean>(matches, first, cover.when)
    ? underPoint(call<number>(xOf, event), call<number>(yOf, event))
    : null;
};

// ---- A card's own fields ----------------------------------------------------

/** A card's field `el` is, the house's own: its note, or Other's line (decisions host Decision.svelte). */
const cardField = (el: Element): { field: TypedField; key: string } | null => {
  const holder = near(el, `[${CHOICE}]`);
  const key = holder && attr(holder, CHOICE);
  if (!key) {
    return null;
  }
  const name = call<string>(localNameOf, el);
  if (
    name === "textarea" &&
    call<string>(idOf, el) === `decision-${key}-note`
  ) {
    return { key, field: "note" };
  }
  return name === "input" && call<boolean>(hasAttribute, el, "data-other")
    ? { key, field: "words" }
    : null;
};
const textIn = (el: Element, field: TypedField): string =>
  call<string>(field === "note" ? areaValue : inputValue, el);

/** The card's field the person is about to type in, and the text in it: read as the browser says so (`beforeinput`), after which no script runs until it is typed. */
let typingOver: { el: Element; text: string } | null = null;

/** What the person typed in `el`, a card's field, over the text it held, as a press's JSON; "" in any other field. The witness keeps its own over none: the worker alone knows what the page keeps. */
const typedOf = (el: Element, over: string): string => {
  const at = cardField(el);
  return at
    ? entry(
        at.key,
        `{"kind":"typed","field":"${at.field}","over":${call<string>(stringify, JSON, over)},"text":${call<string>(stringify, JSON, textIn(el, at.field))}}`
      )
    : "";
};

const isPointer = (type: string): boolean =>
  type === "pointerdown" ||
  type === "pointerup" ||
  type === "click" ||
  type === "drop";

/** Whether a press of `type` at `at` sends: on a Send, which a decision page's own footer holds, or ⌘/Ctrl+Enter. */
const sendsAt = (event: Event, type: string, at: Element): boolean =>
  type === "click"
    ? near(at, `[${SEND_ATTRIBUTE}]`) !== null && (!carded || inCards(at))
    : type === "keydown" &&
      call<string>(keyOfEvent, event) === "Enter" &&
      (call<boolean>(metaOf, event) || call<boolean>(ctrlOf, event));

/** The pick the person's last press on a card's option makes, once the overlay takes it for one ({@link witness.picks}); "" when it was on none. */
let offered = "";

/** What one press of the person's at `at` lets the page write, as JSON entries: each key it stands in, freely; an option clicked, or a key on one; a field's own. */
const givenBy = (event: Event, type: string, at: Element): string => {
  const pointed = isPointer(type);
  const digit =
    type === "keydown" ? digitEntry(at, call<string>(keyOfEvent, event)) : "";
  if (carded) {
    // A project's element carries what attributes its script likes.
    const house = inCards(at);
    if (pointed || type === "keydown") {
      offered = house ? and(pointed ? optionEntry(at, true) : "", digit) : "";
    }
    return house ? keysOf(at, 0) : "";
  }
  let out = keysOf(at, 0);
  if (pointed || type === "keydown") {
    out = and(out, optionEntry(at, pointed));
  }
  return and(
    and(out, digit),
    type === "input" || type === "change" ? fieldEntry(at) : ""
  );
};

/** One press heard, its entries' JSON: told the worker on the witness's own port first, then kept here, as `mine`. */
const heardPress = (entries: string, mine = entries) => {
  if (entries === "") {
    return;
  }
  toWorker({ press: `[${entries}]` });
  credit(credits, pressOf(call<unknown>(parse, JSON, `[${mine}]`)), now());
};

/** The press of the person's heard last: on its way through the page until its dispatch is over (DOM `Event.eventPhase`). */
let pressing: Event | null = null;

/** The person types in `el`, a card's `field`: `type` is `input` once the text is in it, and before it what the browser says first. */
const heardTyping = (
  event: Event,
  type: string,
  native: boolean,
  el: Element,
  field: TypedField
) => {
  if (!native) {
    typingOver = null;
    return;
  }
  if (type !== "input") {
    typingOver = { el, text: textIn(el, field) };
    // No script of the page's hears it, to write in the field first.
    call(stopImmediatePropagation, event);
    return;
  }
  // A browser that typed without saying so first is believed: no script can make it.
  const over = typingOver?.el === el ? typingOver.text : "";
  typingOver = null;
  heardPress(typedOf(el, over), typedOf(el, ""));
};

/** One event of the person's heard, `native` where the browser itself made it ({@link hears}). */
const heardEvent = (event: Event, native: boolean) => {
  const type = call<string>(typeOf, event);
  const before = type === "beforeinput" || type === "textInput";
  const typed = type === "input" || type === "change";
  const at = pressedOn(event, isPointer(type));
  const field =
    at && (before || type === "input") && inCards(at) ? cardField(at) : null;
  if (at && field) {
    heardTyping(event, type, native, at, field.field);
    return;
  }
  if (before) {
    return;
  }
  if (!typed) {
    pressing = event;
  } else if (!(native || (pressing && call<number>(phaseOf, pressing) !== 0))) {
    return;
  }
  if (at) {
    heardPress(
      and(
        givenBy(event, type, at),
        sendsAt(event, type, at) ? entry(SEND, FREE) : ""
      )
    );
  }
};

const PRESSES = [
  "pointerdown",
  "pointerup",
  "click",
  "keydown",
  "beforeinput",
  "textInput",
  "input",
  "change",
  "drop",
];
/** The event a microtask ran for between its two listeners below. */
let rested: Event | null = null;
/**
 * Each trusted event is heard by two listeners, one right after the other,
 * and a microtask the first asks for: the browser runs it between them only
 * where no script stands on the stack (HTML "clean up after running
 * script"), so where it didn't, a script's own call made the event.
 */
const hears = (type: string) => {
  call(
    addEventListener,
    win,
    type,
    (event: Event) => {
      call(soon, win, () => {
        rested = event;
      });
    },
    true
  );
  call(
    addEventListener,
    win,
    type,
    (event: Event) => {
      const native = rested === event;
      rested = null;
      if (event.isTrusted) {
        heardEvent(event, native);
      }
    },
    true
  );
};
for (const type of PRESSES) {
  hears(type);
}

// ---- Ink rubbed out ---------------------------------------------------------

/** The ink's own icon and menu as they stand now: a press on them may rub ink out. */
let rubs: readonly Element[] = [];

/** The pen's eraser (Pointer Events: button 5, buttons bit 32). */
const ERASER = 5;
const ERASERS = 32;

for (const type of ["pointerdown", "pointerup", "click", "keydown"]) {
  call(
    addEventListener,
    win,
    type,
    (event: Event) => {
      if (!event.isTrusted) {
        return;
      }
      const eraser =
        (type === "pointerdown" || type === "pointerup") &&
        call<string>(pointerTypeOf, event) === "pen" &&
        (call<number>(buttonOf, event) === ERASER ||
          call<number>(buttonsOf, event) === ERASERS);
      const path = call<unknown[]>(composedPath, event);
      if (
        eraser ||
        call<boolean>(some, rubs, (el: Element) =>
          call<boolean>(some, path, (node: unknown) => node === el)
        )
      ) {
        toWorker({ rubs: true });
      }
    },
    true
  );
}

/** Whether `origin` is a dashboard's that may host this page. */
const hostsHere = (origin: string): boolean =>
  call<boolean>(some, parents, (one: string) => one === origin);

/** `from`'s own string at `key`, or null. */
const ownString = (from: object, key: string): string | null => {
  if (!call<boolean>(hasOwn, from, key)) {
    return null;
  }
  const value = (from as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
};

/**
 * The host's answer to its place picker (`cawco.pickPlace`): a JSON-RPC
 * result from the window above, on a dashboard's origin, which only the
 * host's own picker gives. It lets the page keep that place under `place`.
 */
call(
  addEventListener,
  win,
  "message",
  (event: MessageEvent) => {
    if (!(
      event.isTrusted &&
      parent !== win &&
      call(sourceOf, event) === parent &&
      hostsHere(call<string>(originOf, event))
    )) {
      return;
    }
    const data = call<unknown>(dataOf, event);
    if (typeof data !== "object" || data === null || isArray(data)) {
      return;
    }
    const result = call<boolean>(hasOwn, data, "result")
      ? (data as { result: unknown }).result
      : null;
    if (typeof result !== "object" || result === null) {
      return;
    }
    const machineId = ownString(result, "machineId");
    const label = ownString(result, "label");
    const path = ownString(result, "path");
    if (ownString(data, "jsonrpc") === "2.0" && machineId && label && path) {
      heardPress(
        entry(
          "place",
          valueCredit(
            `{"label":${call<string>(stringify, JSON, label)},"machineId":${call<string>(stringify, JSON, machineId)},"path":${call<string>(stringify, JSON, path)}}`
          )
        )
      );
    }
  },
  true
);

/**
 * The page's write key, handed by the load's key script (core
 * `WRITE_KEY_GLOBAL`), to the worker on the witness's port and nowhere
 * else, once: a setter no script can replace or read back. A key that comes
 * where the overlay stands down, or after one already came, is let go; by
 * the time the document is parsed the key script has run, and a key that
 * never came is said as none.
 */
const handKey = (key: string | null) => {
  if (keyHanded) {
    return;
  }
  keyHanded = true;
  if (worker && keyScripted && !stoodDown) {
    toWorker({ key });
    keyHeld = key !== null;
  }
};
defineProperty(win, WRITE_KEY_GLOBAL, {
  configurable: false,
  enumerable: false,
  get: () => undefined,
  set: (key: unknown) => handKey(typeof key === "string" ? key : null),
});
call(addEventListener, doc, "DOMContentLoaded", () => handKey(null));

// ---- What the rest of the overlay reads ------------------------------------

export const witness = {
  /** The overlay runs in this document: a page whose key is coming starts its worker now, so the key has where to go. */
  begin: (): void => {
    if (keyScripted) {
      startWorker();
    }
  },
  /** The overlay stands down here (overlay.ts): a key that comes is let go. */
  standDown: (): void => {
    stoodDown = true;
  },
  /** The doc's worker, started now if it wasn't; null where the page may start none. */
  worker: (): Worker | null => startWorker(),
  /** Says `message` to the worker, as what the page says. */
  say: (message: ToWorker): void => {
    toWorker({ say: message });
  },
  /** Who hears what the worker says. */
  hear: (listener: (message: FromWorker) => void): void => {
    heard = listener;
  },
  /** One of the overlay's own elements, a press on which is on nothing of the page's; but one on `layer`, which covers the page, goes through to it while `when` names the layer. */
  own: (el: Element, layer: Element, when: string): void => {
    own.push(el);
    cover = { el: layer, when };
    const root = call<Node>(getRootNode, el);
    layers = root === doc ? null : (root as ShadowRoot);
  },
  /** The Apple app hosts this page. */
  app: inApp,
  /** Whether the hub keeps the person's words from this page (core page-writes.ts). */
  vouches: (): boolean => inApp || keyHeld,
  /** `els`, the ink's own icon and menu, in place of the last ones: a press on them may rub ink out. */
  erases: (els: readonly Element[]): void => {
    rubs = els;
  },
  /** Whether a press of the person's lets the page write `after` over `before` at `key` now (credit.ts). */
  lets: (
    key: string,
    before: Parameters<typeof credited>[2],
    after: Parameters<typeof credited>[3]
  ): boolean => credited(credits, key, before, after, now()),
  /** The overlay takes the press just heard on a card's option for a pick (pick.ts): the worker lets that one through. A press it reads as another act, words selected or a comment, is never told. */
  picks: (): void => {
    heardPress(offered);
    offered = "";
  },
  /** Whether a press on a Send stands now; spent as it is read. */
  sends: (): boolean => sendPressed(credits, now()),
};
