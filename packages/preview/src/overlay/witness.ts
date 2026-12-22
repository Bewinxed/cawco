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
 * choice's Other, bound to that option; a Send.
 *
 * What the person does in the overlay's own comment tools goes to the
 * worker as an act (credit.ts `Act`): the words of a field the overlay
 * handed the witness itself ({@link witness.said}), as the person's typing
 * left them, once they send them; a control of theirs pressed
 * ({@link witness.acts}); ink rubbed out ({@link witness.erases}, the pen's
 * eraser). The tools stand in an open shadow root, whose nodes a script may
 * change: words it put in a field are no words the person typed, and are
 * credited to no one.
 */

import { CARDS_HOST } from "@cawco/core/house-root";
import {
  KEEPS_ATTRIBUTE,
  KEYED_DATA,
  SEND_ATTRIBUTE,
  vouchesNone,
  WRITE_KEY_GLOBAL,
} from "@cawco/core/page-writes";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import {
  type Act,
  type Acts,
  actOf,
  type Credits,
  credit,
  credited,
  heardAct,
  pressOf,
  SEND,
  sendPressed,
  spendAct,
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

const { composedPath } = Event.prototype;
const typeOf = getterOf(Event.prototype, "type");
const keyOfEvent = getterOf(KeyboardEvent.prototype, "key");
const metaOf = getterOf(KeyboardEvent.prototype, "metaKey");
const ctrlOf = getterOf(KeyboardEvent.prototype, "ctrlKey");
const shiftOf = getterOf(KeyboardEvent.prototype, "shiftKey");
const composingOf = getterOf(KeyboardEvent.prototype, "isComposing");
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
/** A plain http address, where any script of the page's may write the person's comments, so its key writes those alone (hub preview-server/serve.ts `personsLoad`). */
const plain = vouchesNone(`${here.protocol}//${here.host}`);
/** Where a tab on plain http keeps that key, for its own reloads: its port's own storage, which no other port reads. */
const KEPT_WORDS_KEY = `cawco:words-key:${keyedArtifact}`;
/** The key an earlier load of this page kept, on plain http with none on its way. */
const keptKey = ((): string | null => {
  if (!plain || keyScripted || keyedArtifact === null) {
    return null;
  }
  try {
    return win.localStorage.getItem(KEPT_WORDS_KEY);
  } catch {
    return null;
  }
})();
/** A key is coming: its script's, or the one kept. */
const keyComing = keyScripted || keptKey !== null;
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
    | { act: string }
    | { key: string | null }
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
  const keyed = keyComing && !stoodDown && !keyHanded;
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
const credits: Credits = new Map();
/** The overlay's own elements (its layer's host): a press there names what stands under it. */
const own: Element[] = [];

// The lists are read with the browser's own `some` and `find`, which index
// them as they stand: an iterator a page installs on arrays never runs.
const isOwn = (el: Element): boolean =>
  call<boolean>(some, own, (mine: Element) =>
    call<boolean>(contains, mine, el)
  );

/** What a pointer at the viewport's `x`, `y` lands on, under the overlay's own layer: in a decision page's cards, what stands there in their shadow root. */
const underPoint = (x: number, y: number): Element | null => {
  const under = (hits: unknown) =>
    asElement(
      call<unknown>(find, hits, (hit: unknown) => {
        const at = asElement(hit);
        return at !== null && !isOwn(at);
      })
    );
  const at = under(call(elementsFromPoint, doc, x, y));
  const cards =
    at && at === call(getElementById, doc, CARDS_HOST)
      ? call<unknown>(shadowOf, at)
      : null;
  return cards ? under(call(hitsInRoot, cards, x, y)) : at;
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

/** Each key of a `data-cawco-keeps` list, space-separated, as entries a press credits freely. */
const keptEntries = (list: string): string => {
  let out = "";
  let word = "";
  for (let i = 0; i <= list.length; i += 1) {
    const char = i < list.length ? list[i] : " ";
    if (char === " ") {
      if (word !== "") {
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
 * ancestors' ids.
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
    if (choice) {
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
    `{"kind":"option","option":${call<string>(stringify, JSON, value)},"multiple":${multiple ? "true" : "false"}}`
  );
};

/**
 * A digit pressed on a choice's own Other, an option of the person's words
 * and none of its `data-option`s: the option of that choice wearing the
 * digit (the kit's option group, `data-digit`), credited as a press on it
 * is, that option alone; "" for any other key or place.
 */
const digitEntry = (el: Element, key: string): string => {
  if (!(key.length === 1 && key >= "1" && key <= "9")) {
    return "";
  }
  const other = near(el, "[data-digit]:not([data-option])");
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

/** A field's own key (fields.ts `keyOf`) and what a press on it lets: its text as typed, or which options it holds. */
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
 * host, which stands in no choice and no option. A press on the overlay's
 * own layer, whose shadow root is open too, names the layer's host, as its
 * `target` did, so what stands under the point is read in its place.
 */
const pressedOn = (event: Event): unknown => {
  const path = call<unknown[]>(composedPath, event);
  const mine = call<unknown>(find, path, (node: unknown) => {
    const at = asElement(node);
    return (
      at !== null && call<boolean>(some, own, (one: Element) => one === at)
    );
  });
  return mine ?? path[0] ?? null;
};

const isPointer = (type: string): boolean =>
  type === "pointerdown" ||
  type === "pointerup" ||
  type === "click" ||
  type === "drop";

/** What one trusted event lets the page write, as a press's JSON entries: each key it stands in, freely; an option clicked, or a key on one; a field's own; a Send. */
const entriesOf = (event: Event): string => {
  const type = call<string>(typeOf, event);
  const pointed = isPointer(type);
  let at = asElement(pressedOn(event));
  if (at && pointed && isOwn(at)) {
    at = underPoint(call<number>(xOf, event), call<number>(yOf, event));
  }
  if (!at) {
    return "";
  }
  let out = keysOf(at, 0);
  if (pointed || type === "keydown") {
    out = and(out, optionEntry(at, pointed));
  }
  if (type === "keydown") {
    out = and(out, digitEntry(at, call<string>(keyOfEvent, event)));
  }
  if (type === "input" || type === "change") {
    out = and(out, fieldEntry(at));
  }
  const sends =
    (type === "click" && near(at, `[${SEND_ATTRIBUTE}]`) !== null) ||
    (type === "keydown" &&
      call<string>(keyOfEvent, event) === "Enter" &&
      (call<boolean>(metaOf, event) || call<boolean>(ctrlOf, event)));
  if (sends) {
    out = and(out, entry(SEND, FREE));
  }
  return out;
};

/** One press heard, its entries' JSON: told the worker on the witness's own port first, then kept here. */
const heardPress = (entries: string) => {
  if (entries === "") {
    return;
  }
  const press = `[${entries}]`;
  toWorker({ press });
  credit(credits, pressOf(call<unknown>(parse, JSON, press)), now());
};

const PRESSES = [
  "pointerdown",
  "pointerup",
  "click",
  "keydown",
  "input",
  "change",
  "drop",
];
for (const type of PRESSES) {
  call(
    addEventListener,
    win,
    type,
    (event: Event) => {
      if (event.isTrusted) {
        heardPress(entriesOf(event));
      }
    },
    true
  );
}

// ---- The comment tools ------------------------------------------------------

/** A field of the overlay's comment tools, and its send. */
interface Said {
  /** What its words are sent as now: a new comment, or a reply to a pin; null for nothing open. */
  about: () => { pin: string } | "comment" | null;
  area: HTMLTextAreaElement;
  /** A script changed its words since: what is typed onto them is not the person's alone, until it is emptied. */
  changed: boolean;
  send: Element;
  /** Its words as the person's last typing left them. */
  typed: string;
}
const fields: Said[] = [];
/** The ink's own icon and menu as they stand now: a press on them may rub ink out. */
let rubs: readonly Element[] = [];
/** The tools' controls, and the act a press on each is. */
const controls: { act: () => Act | null; el: Element }[] = [];

/** The person's acts not yet written, as the worker keeps them too: what the overlay may write before it asks. */
const acts: Acts = [];

/** One act of the person's, its JSON: told the worker on the witness's own port first, then kept here. */
const heardActed = (json: string) => {
  toWorker({ act: json });
  const act = actOf(call<unknown>(parse, JSON, json));
  if (act) {
    heardAct(acts, act, now());
  }
};
const text = (value: string): string => call<string>(stringify, JSON, value);
const wordsNow = (field: Said): string => call<string>(areaValue, field.area);

/** Whether `event` sends `field`'s words: ↩ in it (⇧↩ breaks the line, one that ends a composition is the keyboard's), or a click on its send. */
const sendsField = (
  event: Event,
  type: string,
  field: Said,
  path: unknown[]
) =>
  type === "keydown"
    ? path[0] === field.area &&
      call<string>(keyOfEvent, event) === "Enter" &&
      !call<boolean>(shiftOf, event) &&
      !call<boolean>(composingOf, event)
    : type === "click" &&
      call<boolean>(some, path, (node: unknown) => node === field.send);

/** What the person typed in the tools' fields, and sent: credited only while the field holds just what their typing left. */
const hearFields = (event: Event, type: string, path: unknown[]) => {
  const field = call<Said | undefined>(find, fields, (one: Said) =>
    call<boolean>(
      some,
      path,
      (node: unknown) => node === one.area || node === one.send
    )
  );
  if (!field) {
    return;
  }
  const words = wordsNow(field);
  // Emptied, by the tools or by hand, it starts again.
  const theirs = words === "" || words === field.typed;
  if (type === "beforeinput") {
    field.typed = theirs ? words : "";
    field.changed = !theirs;
    return;
  }
  if (type === "input") {
    field.typed = field.changed ? "" : words;
    return;
  }
  if (!(theirs && words !== "" && sendsField(event, type, field, path))) {
    return;
  }
  const about = field.about();
  if (about === "comment") {
    heardActed(`{"kind":"comment","text":${text(words)}}`);
  } else if (about) {
    heardActed(
      `{"kind":"reply","pin":${text(about.pin)},"text":${text(words)}}`
    );
  }
};

/** The pen's eraser (Pointer Events: button 5, buttons bit 32). */
const ERASER = 5;
const ERASERS = 32;

/** What the person pressed of the tools, or rubbed out. */
const hearControls = (event: Event, type: string, path: unknown[]) => {
  const eraser =
    (type === "pointerdown" || type === "pointerup") &&
    call<string>(pointerTypeOf, event) === "pen" &&
    (call<number>(buttonOf, event) === ERASER ||
      call<number>(buttonsOf, event) === ERASERS);
  if (
    eraser ||
    call<boolean>(some, rubs, (el: Element) =>
      call<boolean>(some, path, (node: unknown) => node === el)
    )
  ) {
    heardActed('{"kind":"erase"}');
  }
  const control = call<(typeof controls)[number] | undefined>(
    find,
    controls,
    (one: (typeof controls)[number]) =>
      call<boolean>(some, path, (node: unknown) => node === one.el)
  );
  if (!control || type !== "click") {
    return;
  }
  const act = control.act();
  if (act?.kind === "delete") {
    heardActed(`{"kind":"delete","pin":${text(act.pin)}}`);
  } else if (act?.kind === "resolve") {
    heardActed(
      `{"kind":"resolve","pin":${text(act.pin)},"resolved":${act.resolved ? "true" : "false"}}`
    );
  }
};

for (const type of [
  "pointerdown",
  "pointerup",
  "click",
  "keydown",
  "beforeinput",
  "input",
]) {
  call(
    addEventListener,
    win,
    type,
    (event: Event) => {
      if (event.isTrusted) {
        const path = call<unknown[]>(composedPath, event);
        hearFields(event, type, path);
        hearControls(event, type, path);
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
  if (worker && keyComing && !stoodDown) {
    toWorker({ key });
    keyHeld = key !== null;
    if (plain && key !== null) {
      try {
        win.localStorage.setItem(KEPT_WORDS_KEY, key);
      } catch {
        // No storage: a reload asks to be opened from CawCo again.
      }
    }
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
    if (keyComing) {
      startWorker();
    }
    if (keptKey !== null) {
      handKey(keptKey);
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
  /** One of the overlay's own elements: a press on it names what stands under it. */
  own: (el: Element): void => {
    own.push(el);
  },
  /** The Apple app hosts this page. */
  app: inApp,
  /** Whether the hub keeps the person's words from this page (core page-writes.ts). */
  vouches: (): boolean => inApp || keyHeld || plain,
  /** `area`, a field of the overlay's comment tools with its `send`: what the person types and sends there is their word `about` it. */
  said: (
    area: HTMLTextAreaElement,
    send: Element,
    about: Said["about"]
  ): void => {
    fields.push({ about, area, changed: false, send, typed: "" });
  },
  /** `el`, a control of the overlay's comment tools: a press on it is `act`. */
  acts: (el: Element, act: () => Act | null): void => {
    controls.push({ act, el });
  },
  /** `els`, the ink's own icon and menu, in place of the last ones: a press on them may rub ink out. */
  erases: (els: readonly Element[]): void => {
    rubs = els;
  },
  /** Whether the person did `act` and it is not written yet; spent as it is read. */
  did: (act: Act): boolean => inApp || spendAct(acts, act, now()),
  /** Whether a press of the person's lets the page write `after` over `before` at `key` now (credit.ts). */
  lets: (
    key: string,
    before: Parameters<typeof credited>[2],
    after: Parameters<typeof credited>[3]
  ): boolean => credited(credits, key, before, after, now()),
  /** Whether a press on a Send stands now; spent as it is read. */
  sends: (): boolean => sendPressed(credits, now()),
};
