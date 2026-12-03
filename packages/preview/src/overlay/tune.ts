/**
 * Tune in the page (core stage-tune.ts): on a design graph's stage and on
 * a preview of a running app alike, the element the person clicks read
 * whole (each of its six values, by the browser's own cascade, tune-
 * cascade.ts), traced by the stage host through the hub on this page's
 * origin, and answered to the panel with its steps resolved where the
 * element resolves them, each scope's reach counted, and each scope proven
 * to move the element before it is offered. A step is drawn live by a rule
 * the page owns, put where the written change will stand and selecting the
 * reach by `data-cawco-tune`; a drag changes only that rule. A rule lost to
 * a Vite CSS update is put back as the update lands (condition 4).
 */

import {
  emptyGripStates,
  isColorProperty,
  longhandOf,
  manualValueOf,
  stampKey,
  TUNE_CHECKED,
  TUNE_FIELDS,
  TUNE_GRIP,
  TUNE_PREVIEWED,
  TUNE_PROPERTIES,
  TUNE_READING,
  TUNE_SELECTED,
  type TuneAsk,
  type TuneChange,
  type TuneChecked,
  type TuneGripped,
  type TuneHeld,
  type TuneHolder,
  type TuneLink,
  type TuneMark,
  type TunePart,
  type TunePreviewed,
  type TuneProperty,
  type TuneReach,
  type TuneReached,
  type TuneRead,
  type TuneRefusal,
  type TuneScope,
  type TuneSelect,
  type TuneSelected,
  type TuneSelection,
  type TuneSide,
  type TuneSource,
  type TuneStamp,
  type TuneStep,
  type TuneTraced,
  type TuneTracedWinner,
  type TuneWinner,
  tuneChangeOf,
  validManualValue,
} from "@cawco/core/stage-tune";
import { tuneWords as words } from "@cawco/core/words/tune";
import { artifact } from "./artifact";
import { frameWidth } from "./made-view";
import {
  type Candidate,
  candidatesOf,
  type Declaring,
  declaredOf,
  namesOf,
  type RuleList,
  widthCondition,
  winnerOf,
} from "./tune-cascade";
import { callsOf, ladderOf, meantRung, nameOf, stampOf } from "./tune-choose";
import { tuneMarks } from "./tune-marks";

/** What the tuner reaches of the overlay: its word to the panel, whether a node is the overlay's own, and the shadow root its marks are drawn in. */
export interface TuneDeps {
  own: (node: Node) => boolean;
  post: (type: string, payload: object) => void;
  shadow: ShadowRoot;
}

/** The attribute the reach of a drawn change carries, a token per change. */
const MARKER = "data-cawco-tune";
/** The tuner's own sheet: a change drawn as a style on the element (`inline`) stands here, over every rule. */
const OWN_SHEET = "cawcoTuneSheet";
const GLIDE_ATTR = "data-cawco-tune-glide";
const GLIDE_MS = 380;
const GLIDE_PROPS = [
  "padding",
  "margin",
  "gap",
  "border-radius",
  "font-size",
  "line-height",
  "color",
  "background-color",
  "border-width",
  "border-color",
  "outline-width",
  "outline-color",
  "box-shadow",
];
const GLIDE_CSS = `[${GLIDE_ATTR}]{transition:${GLIDE_PROPS.map((prop) => `${prop} var(--duration-slow,320ms) var(--ease-out,cubic-bezier(0.23,1,0.32,1))`).join(",")}!important}@media (prefers-reduced-motion:reduce){[${GLIDE_ATTR}]{transition:none!important}}`;
/** How long the page waits for a kept change's files to reach it before it answers unseen. Ours: a Vite update lands in well under a second. */
const KEPT_WAIT_MS = 8000;
/** How long after the first update a kept change's elements are read again until each carries the step. Ours: a component's hot update lands within a few frames of its stylesheet's. */
const KEPT_SETTLE_MS = 3000;
/** How often they are read meanwhile. Ours: a few frames. */
const KEPT_READ_MS = 100;
/** How long after a reloaded page's load its saved check reads the elements. Ours: past the stage's first draw. */
const KEPT_RELOAD_MS = 500;
/** Where a kept change's check waits out a full reload of the page. */
const KEPT_KEY = "cawco-tune-kept";
/** How far a value is followed from variable to variable. Ours: past any theme's chain of aliases. */
const HOPS = 4;

const KEBAB = /-([a-z])/gu;
const LEADING_SLASHES = /^\/+/u;
/** The first class selector in a class's CSS: the class a preview gives the reach's marker. */
const CLASS_SELECTOR = /\.((?:\\.|[^\s{}:.,>+~[\]()\\])+)/u;
const VAR_ONLY = /^var\(\s*(--[\w-]+)\s*(?:,[\s\S]*)?\)$/u;
/** An element as a holder of a value it hands down (core stage-tune `TuneHolder`); null where it carries no stamp. */
const holderOf = (el: Element): TuneHolder | null => {
  const stamp = stampOf(el);
  return stamp
    ? {
        stamp,
        calls: callsOf(el),
        classes: [...el.classList],
        name: nameOf(el),
      }
    : null;
};

/** The page is a design graph's stage: its frames answer a width condition as containers. */
const onStage = (): boolean =>
  document.querySelector("[data-cawco-story]") !== null;

/** The frame an element is drawn in on a stage, else the document. */
const frameOf = (el: Element): Element =>
  el.closest("[data-cawco-story]") ?? document.documentElement;

/** The width an element is drawn at: its frame's on a stage, the window's in a preview. */
const widthOf = (el: Element): number => {
  const frame = el.closest<HTMLElement>("[data-cawco-story]");
  return (frame ? frameWidth(frame) : null) ?? window.innerWidth;
};

const varOf = (text: string): string | null =>
  text.trim().match(VAR_ONLY)?.[1] ?? null;

/** A refusal the page itself makes. */
const refusalOf = (code: string, said: string): TuneRefusal => ({
  code,
  words: said,
  offers: ["pin"],
  pin: "",
});

/* --- Reading an element's values --------------------------------------- */

/** One side's winner as the cascade gave it, with where its value inherits from. */
interface SideWon {
  /** The element the winning declaration stands on. */
  at: Element;
  names: string[];
  /** The sheets whose rules couldn't be read (another origin's): one of them may hold the winner. */
  unread: string[];
  widths: boolean;
  winner: Candidate | "inline" | null;
}

/** Whether a property's value passes from parent to child: an unset one inherits from the nearest ancestor that sets it. */
const inherits = (property: string): boolean =>
  property === "font-size" || property === "color" || property.startsWith("--");

/** The declaration that gives `el` longhand `longhand`, following inheritance up where nothing on it sets an inherited property. */
function wonFor(el: Element, longhand: string): SideWon {
  let widths = false;
  const unread = new Set<string>();
  for (let at: Element | null = el; at; at = at.parentElement) {
    const names = namesOf(at, longhand);
    const found = candidatesOf(at, names);
    for (const one of found.unread) {
      unread.add(one);
    }
    widths ||= found.candidates.some((one) =>
      one.conditions.some(widthCondition)
    );
    const won = winnerOf(at, names, found.candidates);
    const keyword =
      won.winner && won.winner !== "inline" ? won.winner.value.trim() : "";
    const handed =
      keyword === "inherit" || (keyword === "unset" && inherits(longhand));
    if ((won.winner && !handed) || !inherits(longhand)) {
      return {
        at,
        names,
        unread: [...unread],
        winner: handed ? null : won.winner,
        widths,
      };
    }
  }
  return {
    at: el,
    names: namesOf(el, longhand),
    unread: [...unread],
    winner: null,
    widths,
  };
}

/**
 * Whether an animation or a transition holds `longhand` on `el` now: its
 * value is the animation's, not the declaration's, until it ends.
 */
function animated(el: Element, longhand: string): boolean {
  const camel = longhand.replace(KEBAB, (_, c: string) => c.toUpperCase());
  return el.getAnimations().some((one) => {
    if (one.playState !== "running") {
      return false;
    }
    if (typeof CSSTransition !== "undefined" && one instanceof CSSTransition) {
      return (
        one.transitionProperty === longhand ||
        longhand.startsWith(`${one.transitionProperty}-`)
      );
    }
    const effect = one.effect as KeyframeEffect | null;
    return (effect?.getKeyframes() ?? []).some(
      (frame) => camel in frame || longhand in frame
    );
  });
}

/** A side's winner as one chain link, its variables followed: the winning declaration, then each variable's own. */
function chainOf(
  el: Element,
  first: SideWon
): { chain: TuneLink[]; won: SideWon[] } {
  const chain: TuneLink[] = [];
  const won: SideWon[] = [];
  let side: SideWon = first;
  let variable: string | null = null;
  for (let hop = 0; hop <= HOPS; hop += 1) {
    const set = declaredOf(side.at, side.names, side.winner);
    const text = set.kind === "default" ? "" : set.text;
    const token = varOf(text);
    chain.push({
      variable,
      set,
      token,
      holder: side.at === el ? null : holderOf(side.at),
    });
    won.push(side);
    if (!token) {
      break;
    }
    const next = wonFor(el, token);
    if (!next.winner) {
      break;
    }
    variable = token;
    side = next;
  }
  return { chain, won };
}

/** A part's identity: the declaration that sets it (one rule's one name, the inline style, or nothing), on the element it stands on. */
const identities = new WeakMap<object, number>();
let identity = 0;
const idOf = (one: object): number => {
  let id = identities.get(one);
  if (id === undefined) {
    identity += 1;
    id = identity;
    identities.set(one, id);
  }
  return id;
};
/** What sets a side, as one key: the rule's one name, the inline style, or nothing. */
const setKey = (winner: SideWon["winner"]): string => {
  if (winner === null) {
    return "none";
  }
  return winner === "inline"
    ? "inline"
    : `${idOf(winner.rule)}#${winner.declared}`;
};
const sameSet = (side: SideWon): string =>
  `${idOf(side.at)}:${setKey(side.winner)}`;

/** One part read: the host's winner, the field it is of, and each link's rule as the page holds it. */
interface ReadPart {
  field: string;
  /** Each link's winning side as the cascade gave it, by its place in the chain. */
  links: SideWon[];
  winner: TuneWinner;
}

/** Every part of an element's six values: each field's sides grouped by the declaration that sets them. */
function readParts(el: Element): ReadPart[] {
  const parts: ReadPart[] = [];
  const computed = getComputedStyle(el);
  for (const property of TUNE_PROPERTIES) {
    for (const { field, sides } of TUNE_FIELDS[property]) {
      const groups = new Map<string, { first: SideWon; sides: TuneSide[] }>();
      for (const side of sides as readonly TuneSide[]) {
        const won = wonFor(el, longhandOf(property, side));
        const key = sameSet(won);
        const had = groups.get(key);
        if (had) {
          had.sides.push(side);
        } else {
          groups.set(key, { first: won, sides: [side] });
        }
      }
      for (const { first, sides: grouped } of groups.values()) {
        const { chain, won } = chainOf(el, first);
        parts.push({
          field,
          links: won,
          winner: {
            property,
            sides: grouped,
            value: computed.getPropertyValue(
              longhandOf(property, grouped[0] ?? "all")
            ),
            chain,
            widths: first.widths,
          },
        });
      }
    }
  }
  return parts;
}

/** The custom properties one block declares. */
const customIn = (style: CSSStyleDeclaration, into: Set<string>): void => {
  for (let at = 0; at < style.length; at += 1) {
    const name = style.item(at);
    if (name.startsWith("--")) {
      into.add(name);
    }
  }
};

/** The custom properties a list of rules declares, its nested rules' too; a keyframe's are an animation's, never an element's. */
function customsIn(rules: CSSRuleList, into: Set<string>): void {
  for (const rule of rules) {
    if ("style" in rule && !(rule instanceof CSSKeyframeRule)) {
      customIn(rule.style as CSSStyleDeclaration, into);
    }
    if (rule instanceof CSSGroupingRule || rule instanceof CSSStyleRule) {
      customsIn(rule.cssRules, into);
    }
  }
}

/** The custom properties the page's sheets declare, read once per sheets' change. */
let declaredKept: string[] | null = null;
function declaredNames(): string[] {
  if (declaredKept) {
    return declaredKept;
  }
  const names = new Set<string>();
  for (const sheet of document.styleSheets) {
    try {
      customsIn(sheet.cssRules, names);
    } catch {
      // Another origin's: not read.
    }
  }
  declaredKept = [...names];
  return declaredKept;
}

/** The page's utilities: the sheet and the `@layer utilities` block Tailwind writes its classes in; null where none stands. */
function utilitiesBlock(): {
  block: CSSLayerBlockRule;
  sheet: CSSStyleSheet;
} | null {
  let found: { block: CSSLayerBlockRule; sheet: CSSStyleSheet } | null = null;
  const visit = (rules: CSSRuleList, sheet: CSSStyleSheet) => {
    for (const rule of rules) {
      if (rule instanceof CSSLayerBlockRule && rule.name === "utilities") {
        found = { block: rule, sheet };
      } else if (
        rule instanceof CSSGroupingRule &&
        !(rule instanceof CSSStyleRule)
      ) {
        visit(rule.cssRules, sheet);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      visit(sheet.cssRules, sheet);
    } catch {
      // Another origin's: not read.
    }
  }
  return found;
}

const sheetFile = (sheet: CSSStyleSheet): string | null => {
  const node = sheet.ownerNode;
  return node instanceof HTMLElement
    ? (node.dataset.viteDevId ?? sheet.href)
    : sheet.href;
};

/* --- Steps where the element resolves them ---------------------------- */

/** The longhand a step of a property is measured on. */
const MEASURED: Partial<Record<TuneProperty, string>> = {
  radius: "border-top-left-radius",
  gap: "column-gap",
  "background-color": "background-color",
  "border-width": "border-top-width",
  "border-color": "border-top-color",
  "outline-width": "outline-width",
  "outline-color": "outline-color",
  "box-shadow": "box-shadow",
};

/** A sentinel no token's value is: a child that computes it read the token as invalid. */
const SENTINEL = { "font-size": "1.234px", color: "rgb(1, 2, 3)" } as const;

/**
 * Each step's value where `el` resolves it: a measuring child of `el`
 * (custom properties inherit to it as to `el`'s own children) with the step
 * set, read, and taken away. A card on the 4px grid gives space-3 as 12px
 * where the theme declares it 11px.
 */
function resolved(
  el: Element,
  property: TuneProperty,
  steps: { name: string; token: string }[]
): TuneStep[] {
  const wrap = document.createElement("cawco-tune-measure");
  const child = document.createElement("cawco-tune-measure");
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.cssText =
    "position:absolute!important;inset-block-start:0!important;inset-inline-start:0!important;inline-size:0!important;block-size:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important;contain:strict!important;transition:none!important;animation:none!important";
  child.style.cssText =
    "display:block!important;transition:none!important;animation:none!important";
  wrap.append(child);
  el.append(wrap);
  const out: TuneStep[] = [];
  try {
    for (const step of steps) {
      out.push({
        ...step,
        value: stepValue(wrap, child, property, step.token),
      });
    }
  } finally {
    wrap.remove();
  }
  const numeric = !isColorProperty(property) && property !== "box-shadow";
  return numeric
    ? [...out].sort(
        (a, b) =>
          (Number.parseFloat(a.value) || Number.POSITIVE_INFINITY) -
          (Number.parseFloat(b.value) || Number.POSITIVE_INFINITY)
      )
    : out;
}

/** Resolves a manual CSS value (e.g. `13px`, `1rem`, `#2b2926`, `none`) on a probe inside `el` to compare after a keep. */
function measureRaw(
  el: Element,
  property: TuneProperty,
  value: string
): string {
  const probe = document.createElement("cawco-tune-measure");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:absolute!important;inset-block-start:0!important;inset-inline-start:0!important;inline-size:0!important;block-size:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important;transition:none!important;animation:none!important";
  const longhand = MEASURED[property] ?? longhandOf(property, "top");
  const name =
    property === "font-size" || property === "color" ? property : longhand;
  if (property === "border-width") {
    probe.style.setProperty("border-top-style", "solid");
  } else if (property === "outline-width") {
    probe.style.setProperty("outline-style", "solid");
  }
  probe.style.setProperty(name, value);
  el.append(probe);
  try {
    return getComputedStyle(probe).getPropertyValue(name);
  } finally {
    probe.remove();
  }
}

/** One step's value in a measuring child: the property set from the token, read; "" where the token is no value of it. */
function stepValue(
  wrap: HTMLElement,
  child: HTMLElement,
  property: TuneProperty,
  token: string
): string {
  const read = (name: string) => getComputedStyle(child).getPropertyValue(name);
  child.removeAttribute("style");
  child.style.cssText = "display:block!important";
  if (property === "font-size" || isColorProperty(property)) {
    const probeProp = isColorProperty(property) ? "color" : "font-size";
    const sentinel = SENTINEL[probeProp];
    wrap.style.setProperty(probeProp, sentinel, "important");
    // A type role is a whole `font`; a size is a `font-size`.
    const tries = probeProp === "color" ? ["color"] : ["font", "font-size"];
    for (const name of tries) {
      child.style.setProperty(name, `var(${token})`);
      if (read(probeProp) !== sentinel) {
        wrap.style.removeProperty(probeProp);
        return read(probeProp);
      }
      child.style.removeProperty(name);
    }
    wrap.style.removeProperty(probeProp);
    return "";
  }
  const longhand = MEASURED[property] ?? `${property}-left`;
  if (property === "border-width") {
    child.style.setProperty("border-top-style", "solid", "important");
  } else if (property === "outline-width") {
    child.style.setProperty("outline-style", "solid", "important");
  }
  child.style.setProperty(longhand, `var(${token})`);
  if (property === "gap") {
    child.style.setProperty("display", "flex", "important");
  }
  const got = read(longhand);
  return property === "box-shadow" && got === "none" ? "" : got;
}

/* --- Reach ------------------------------------------------------------- */

/** Every element of the page by the line that draws it, and the files any element is drawn from; built whole for each selection (no cap). */
interface Index {
  byStamp: Map<string, Element[]>;
  files: Set<string>;
  /** Each element's own key and its call sites' keys. */
  keys: Map<Element, { calls: string[]; own: string | null }>;
}

/** A stamp's key with its file from the toolchain root, as the host names it. */
const keyOf = (stamp: TuneStamp, root: string): string =>
  stampKey({ ...stamp, file: fileFrom(stamp.file, root) });
const fileFrom = (file: string, root: string): string =>
  root && file.startsWith(`${root}/`)
    ? file.slice(root.length + 1)
    : file.replace(LEADING_SLASHES, "");

function indexOf(root: string): Index {
  const byStamp = new Map<string, Element[]>();
  const files = new Set<string>();
  const keys = new Map<Element, { calls: string[]; own: string | null }>();
  for (const el of document.querySelectorAll("*")) {
    const stamp = stampOf(el);
    const own = stamp ? keyOf(stamp, root) : null;
    const calls = callsOf(el).map((one) => {
      files.add(fileFrom(one.file, root));
      return keyOf(one, root);
    });
    if (stamp && own) {
      files.add(fileFrom(stamp.file, root));
      const list = byStamp.get(own) ?? [];
      list.push(el);
      byStamp.set(own, list);
    }
    keys.set(el, { calls, own });
  }
  return { byStamp, files, keys };
}

/** The elements a source moves, by its reach rule (core stage-tune `TuneReachRule`). */
function reachOf(
  chosen: Chosen,
  part: ChosenPart,
  source: TuneSource,
  index: Index
): Element[] {
  const { reach } = source;
  const own = keyOf(chosen.ask.stamp, chosen.traced.root);
  switch (reach.kind) {
    case "stamp":
      return (
        index.byStamp.get(keyOf(reach.stamp, chosen.traced.root)) ?? []
      ).filter((el) =>
        reach.signature.every((one) => el.classList.contains(one))
      );
    case "call": {
      const call = keyOf(reach.call, chosen.traced.root);
      return (index.byStamp.get(own) ?? []).filter((el) =>
        index.keys.get(el)?.calls.includes(call)
      );
    }
    case "stamps": {
      const stamps = new Set(
        reach.stamps.map((one) => keyOf(one, chosen.traced.root))
      );
      const except = reach.except.map((one) => ({
        key: keyOf(one.stamp, chosen.traced.root),
        any: one.any,
      }));
      const overridden = (
        el: Element,
        keys: { calls: string[]; own: string | null }
      ) =>
        except.some(
          (one) =>
            (keys.own === one.key || keys.calls.includes(one.key)) &&
            (one.any.length === 0 ||
              one.any.some((name) => el.classList.contains(name)))
        );
      return [...index.keys].flatMap(([el, keys]) =>
        el.classList.contains(reach.token) &&
        ((keys.own && stamps.has(keys.own)) ||
          keys.calls.some((one) => stamps.has(one))) &&
        !overridden(el, keys)
          ? [el]
          : []
      );
    }
    case "rule": {
      const link = part.read.links[part.traced.link];
      const won = link?.winner;
      if (!won || won === "inline") {
        return [chosen.el];
      }
      try {
        return [...document.querySelectorAll(won.whole)];
      } catch {
        return [chosen.el];
      }
    }
  }
}

/* --- The chosen elements ---------------------------------------------- */

interface ChosenPart {
  read: ReadPart;
  traced: TuneTracedWinner;
}

interface Chosen {
  ask: TuneAsk;
  el: Element;
  id: string;
  /** The stamped elements from where the click landed out to its frame, innermost first: a step to the parent or the child moves along it. */
  ladder: Element[];
  parts: ChosenPart[];
  /** Its place among the elements its line draws: where it is found again once the page draws it anew. */
  place: number;
  /** Where on the ladder the chosen element stands. */
  rung: number;
  /** Each property's steps as the element resolves them. */
  steps: Map<TuneProperty, TuneStep[]>;
  traced: TuneTraced;
}

/** One change drawn: its marker, the elements it marked, and how to take it away. */
interface Drawn {
  marked: Element[];
  marker: string;
  remove: () => void;
  /** Whether the rule it stands on is still in its sheet. */
  stands: () => boolean;
}

/** One kept change's check, as it waits out the files' arrival (across a reload too). */
interface KeptCheck {
  ask: number;
  at: number;
  changes: {
    change: TuneChange;
    expected: string;
    longhand: string;
    stamps: string[];
  }[];
  id: string;
}

/** A kept change's check as the page saved it before a reload, read back; null for none or one in no shape it saves. */
function keptCheckOf(text: string | null): KeptCheck | null {
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
  const read =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  const changes = Array.isArray(read?.changes) ? read.changes : null;
  if (!(
    read &&
    changes &&
    typeof read.at === "number" &&
    typeof read.ask === "number" &&
    typeof read.id === "string"
  )) {
    return null;
  }
  const kept = changes.map((one: unknown) => {
    const entry =
      typeof one === "object" && one !== null
        ? (one as Record<string, unknown>)
        : {};
    const change = tuneChangeOf(entry.change);
    const stamps = Array.isArray(entry.stamps)
      ? entry.stamps.filter((key): key is string => typeof key === "string")
      : [];
    return change &&
      typeof entry.expected === "string" &&
      typeof entry.longhand === "string"
      ? { change, expected: entry.expected, longhand: entry.longhand, stamps }
      : null;
  });
  return kept.every((one) => one !== null)
    ? {
        at: read.at,
        ask: read.ask,
        id: read.id,
        changes: kept as KeptCheck["changes"],
      }
    : null;
}

/** The tuner: what the overlay calls on the panel's words. */
export function startTune(deps: TuneDeps) {
  const chosen = new Map<string, Chosen>();
  const drawn = new Map<
    string,
    { changes: TuneChange[]; ask: number; drawn: Drawn[] }
  >();
  let picking = false;

  /* Choosing ------------------------------------------------------------ */

  const elementAt = (x: number, y: number): Element | null =>
    document.elementsFromPoint(x, y).find((one) => !deps.own(one)) ?? null;

  /** An element's trace by the stage host, through the hub on this page's origin; why there is none where it fails. */
  const traceOf = async (ask: TuneAsk): Promise<TuneTraced | TuneRefusal> => {
    const at = stampKey(ask.stamp);
    try {
      return (
        (await artifact.tune(ask)) ??
        refusalOf(
          "unreadable",
          words.unreadable(at, "this page joined no artifact")
        )
      );
    } catch (error) {
      return refusalOf(
        "unreadable",
        words.unreadable(
          at,
          error instanceof Error ? error.message : String(error)
        )
      );
    }
  };

  /** The newest read: an older one still tracing answers nothing. */
  let reads = 0;
  /** The element chosen last: a double-click inside it steps in. */
  let last: Chosen | null = null;

  /** Rung `rung` of `ladder` read whole and traced: its selection, said to the panel; while it is read, the page marks it and the panel says it is reading. */
  const choose = async (
    ladder: Element[],
    rung: number,
    ask: number
  ): Promise<void> => {
    const el = ladder[rung] ?? null;
    const stamp = el ? stampOf(el) : null;
    if (!(el && stamp)) {
      deps.post(TUNE_SELECTED, {
        ask,
        refusal: refusalOf("no-stamp", words.noStamp),
      });
      return;
    }
    clearGlide();
    reads += 1;
    const mine = reads;
    marks.reading({ el, name: nameOf(el) });
    deps.post(TUNE_READING, { ask, name: nameOf(el) });
    const parts = readParts(el);
    const utilities = utilitiesBlock();
    const tuneAsk: TuneAsk = {
      stamp,
      calls: callsOf(el),
      tag: el.localName,
      classes: [...el.classList],
      width: widthOf(el),
      across: getComputedStyle(el).writingMode.startsWith("horizontal"),
      winners: parts.map((one) => one.winner),
      declared: declaredNames(),
      utilities: utilities ? sheetFile(utilities.sheet) : null,
    };
    const traced = await traceOf(tuneAsk);
    // A newer click is being read: this one's answer would only replace it.
    if (mine !== reads) {
      return;
    }
    if ("code" in traced) {
      marks.reading(null);
      deps.post(TUNE_SELECTED, { ask, refusal: traced });
      return;
    }
    const id = crypto.randomUUID().slice(0, 8);
    const index = indexOf(traced.root);
    const steps = new Map<TuneProperty, TuneStep[]>();
    for (const property of TUNE_PROPERTIES) {
      steps.set(
        property,
        resolved(el, property, traced.scales[property] ?? [])
      );
    }
    const picked: Chosen = {
      ask: tuneAsk,
      el,
      id,
      ladder,
      rung,
      place: Math.max(
        0,
        (index.byStamp.get(keyOf(stamp, traced.root)) ?? []).indexOf(el)
      ),
      parts: parts.map((read, at) => ({
        read,
        traced: traced.winners[at] as TuneTracedWinner,
      })),
      steps,
      traced,
    };
    chosen.set(id, picked);
    last = picked;
    const selection: TuneSelection = {
      id,
      ladder: { parent: rung < ladder.length - 1, child: rung > 0 },
      name: nameOf(el),
      at: `${stamp.file}:${stamp.line}`,
      properties: TUNE_PROPERTIES.map((property): TuneRead => ({
        property,
        steps: steps.get(property) ?? [],
        parts: picked.parts
          .filter((part) => part.read.winner.property === property)
          .map((part) => partOf(picked, part, index)),
      })),
    };
    deps.post(TUNE_SELECTED, { ask, selection } satisfies TuneSelected);
    // The marks stand on the element read, at once; the panel's mark fills in what a change moves.
    markedId = id;
    marks.mark({
      el,
      name: selection.name,
      tag: "",
      scope: "line",
      grips: emptyGripStates(),
      reach: [],
    });
  };

  /** What the page can't see through for a part: a running animation's value, or a winner in a sheet it can't read; null for neither. */
  const blindOf = (one: Chosen, part: ChosenPart): TuneRefusal | null => {
    const { read } = part;
    if (
      animated(
        one.el,
        longhandOf(read.winner.property, read.winner.sides[0] ?? "all")
      )
    ) {
      return refusalOf("animated", words.animated(read.winner.property));
    }
    const [first] = read.links;
    return first && first.winner === null && first.unread.length > 0
      ? refusalOf("cross-origin", words.crossOrigin(first.unread[0] ?? ""))
      : null;
  };

  /** A writable scope's sources, each proven to move the element and its reach counted; refused naming what beats them where none moves it. */
  const sourcesOf = (
    one: Chosen,
    part: ChosenPart,
    name: TuneScope,
    said: TuneSource[],
    index: Index
  ): TuneReach => {
    const sources: TuneReached[] = [];
    let beaten: string | null = null;
    const frame = frameOf(one.el);
    for (const [at, source] of said.entries()) {
      const moved = proven(one, part, name, at, source);
      if (moved !== true) {
        beaten = moved;
        continue;
      }
      const reach = reachOf(one, part, source, index);
      sources.push({
        plan: source.plan,
        steps: Object.keys(source.preview.steps),
        at: source.at,
        here: reach.filter((el) => frame.contains(el)).length,
        graph: reach.length,
        files: source.files,
        beyond: source.files.filter(
          (file) => !index.files.has(fileFrom(file, one.traced.root))
        ),
        note: source.note,
      });
    }
    if (sources.length > 0) {
      return { writable: true, sources };
    }
    const other: TuneScope = name === "line" ? "every" : "line";
    return {
      writable: false,
      refusal: {
        code: "beaten",
        words: words.beaten(beaten ?? part.traced.set),
        offers: [other, "pin"],
        pin: "",
      },
    };
  };

  /** A part as the panel reads it, each scope's sources counted and proven. */
  const partOf = (one: Chosen, part: ChosenPart, index: Index): TunePart => {
    const { read, traced } = part;
    const blind = blindOf(one, part);
    const scope = (name: TuneScope): TuneReach => {
      const said = traced.scopes[name];
      if (blind) {
        return { writable: false, refusal: blind };
      }
      return said.writable
        ? sourcesOf(one, part, name, said.sources, index)
        : said;
    };
    return {
      field: read.field,
      sides: read.winner.sides,
      value: read.winner.value,
      step: traced.step,
      off: traced.off,
      set: traced.set,
      inherited: read.winner.chain[traced.link]?.holder?.name ?? null,
      covers: traced.covers,
      scopes: { line: scope("line"), every: scope("every") },
    };
  };

  /**
   * A scope's source proven to move the element (the spec's story 14): a
   * step other than the value now drawn on the element alone, read, and
   * taken away. Its answer: true, or what beats it.
   */
  const proven = (
    one: Chosen,
    part: ChosenPart,
    scope: TuneScope,
    source: number,
    at: TuneSource
  ): true | string => {
    const longhand = longhandOf(
      part.read.winner.property,
      part.read.winner.sides[0] ?? "all"
    );
    const before = getComputedStyle(one.el).getPropertyValue(longhand);
    const steps = one.steps.get(part.read.winner.property) ?? [];
    const step = steps.find(
      (each) =>
        Object.hasOwn(at.preview.steps, each.token) &&
        each.value !== "" &&
        each.value !== before
    );
    if (!step) {
      return true;
    }
    const change: TuneChange = {
      property: part.read.winner.property,
      sides: part.read.winner.sides,
      scope,
      source,
      step: step.token,
    };
    const marker = `${one.id}-proof`;
    const drew = draw(one, part, change, marker, [one.el]);
    if (typeof drew === "string") {
      return drew;
    }
    const after = getComputedStyle(one.el).getPropertyValue(longhand);
    let beater: string | null = null;
    if (after === before) {
      const names = namesOf(one.el, longhand);
      const won = winnerOf(
        one.el,
        names,
        candidatesOf(one.el, names).candidates
      ).winner;
      beater = won === "inline" ? "style" : (won?.selector ?? null);
    }
    drew.remove();
    return after === before ? (beater ?? part.traced.set) : true;
  };

  /* Drawing ------------------------------------------------------------- */

  /** The tuner's own sheet, last in the document's head. */
  const ownSheet = (): CSSStyleSheet => {
    let node = document.head.querySelector<HTMLStyleElement>(
      "style[data-cawco-tune]"
    );
    if (!node) {
      node = document.createElement("style");
      node.dataset[OWN_SHEET] = "";
      document.head.append(node);
    }
    return node.sheet as CSSStyleSheet;
  };

  /** A band as a condition the drawing answers: a frame's container query on a stage, a media query in a preview. */
  const bandCondition = (band: {
    from: number | null;
    to: number | null;
  }): string => {
    const parts = [
      band.from === null ? null : `(width >= ${band.from}px)`,
      band.to === null ? null : `(width < ${band.to}px)`,
    ].filter(Boolean);
    return `${onStage() ? "@container cawco-width" : "@media"} ${parts.join(" and ")}`;
  };

  /** A width media query as the drawing answers it: on a stage, a frame's container query. */
  const framed = (css: string): string =>
    onStage()
      ? css.replace(
          /@media\s+(\([^{]*?width[^{]*?\))\s*\{/gu,
          "@container cawco-width $1 {"
        )
      : css;

  let glideSheet: HTMLStyleElement | null = null;
  const glideTimers = new Map<Element, ReturnType<typeof setTimeout>>();

  const glide = (els: Iterable<Element>) => {
    if (!glideSheet) {
      glideSheet = document.createElement("style");
      glideSheet.dataset[OWN_SHEET] = "";
      glideSheet.textContent = GLIDE_CSS;
      document.head.append(glideSheet);
    }
    const fresh: Element[] = [];
    for (const el of els) {
      if (!el.hasAttribute(GLIDE_ATTR)) {
        el.setAttribute(GLIDE_ATTR, "");
        fresh.push(el);
      }
      const prev = glideTimers.get(el);
      if (prev) {
        clearTimeout(prev);
      }
      glideTimers.set(
        el,
        setTimeout(() => {
          el.removeAttribute(GLIDE_ATTR);
          glideTimers.delete(el);
        }, GLIDE_MS)
      );
    }
    for (const el of fresh) {
      el.getBoundingClientRect();
    }
  };

  const clearGlide = () => {
    for (const [el, timer] of glideTimers) {
      clearTimeout(timer);
      el.removeAttribute(GLIDE_ATTR);
    }
    glideTimers.clear();
  };

  /** The marker's selector. */
  const markerOf = (marker: string): string => `[${MARKER}~="${marker}"]`;

  const mark = (els: Element[], marker: string) => {
    for (const el of els) {
      const now = el.getAttribute(MARKER)?.split(" ").filter(Boolean) ?? [];
      if (!now.includes(marker)) {
        el.setAttribute(MARKER, [...now, marker].join(" "));
      }
    }
  };
  const unmark = (els: Element[], marker: string) => {
    for (const el of els) {
      const left = (el.getAttribute(MARKER)?.split(" ") ?? []).filter(
        (one) => one && one !== marker
      );
      if (left.length > 0) {
        el.setAttribute(MARKER, left.join(" "));
      } else {
        el.removeAttribute(MARKER);
      }
    }
  };

  /** The index of a rule in its list now; -1 once it is gone. */
  const placeIn = (list: RuleList, rule: CSSRule): number =>
    [...list.cssRules].indexOf(rule);

  /** A rule put into a list, and how to take it out again. */
  const put = (
    list: RuleList,
    text: string,
    at: number
  ): Pick<Drawn, "remove" | "stands"> => {
    const index = list.insertRule(text, at);
    const rule = list.cssRules[index] as CSSRule;
    return {
      remove: () => {
        const now = placeIn(list, rule);
        if (now >= 0) {
          list.deleteRule(now);
        }
      },
      stands: () => placeIn(list, rule) >= 0 && rule.parentStyleSheet !== null,
    };
  };

  /**
   * One change drawn on `reach` with `marker`: where the written change
   * will stand (core stage-tune `TunePreviewRule`). Its handle, or why it
   * can't be drawn.
   */
  /** A change drawn on the winning rule itself (a rule written in a file): its declarations set there, put back as they were. */
  const drawInPlace = (
    rule: Declaring,
    marker: string,
    declarations: [string, string][]
  ): Drawn => {
    const { style } = rule;
    const before = declarations.map(
      ([name]) =>
        [
          name,
          style.getPropertyValue(name),
          style.getPropertyPriority(name),
        ] as const
    );
    for (const [name, value] of declarations) {
      style.setProperty(name, value, style.getPropertyPriority(name));
    }
    return {
      marker,
      marked: [],
      remove: () => {
        for (const [name, value, priority] of before) {
          if (value) {
            style.setProperty(name, value, priority);
          } else {
            style.removeProperty(name);
          }
        }
      },
      stands: () => rule.parentStyleSheet !== null,
    };
  };

  /** A rule put for the marked reach, taken away with its marks. */
  const marked = (
    reach: Element[],
    marker: string,
    handle: Pick<Drawn, "remove" | "stands">
  ): Drawn => ({
    marker,
    marked: reach,
    stands: handle.stands,
    remove: () => {
      handle.remove();
      unmark(reach, marker);
    },
  });

  /** A change drawn as a style on the element is: over every rule, for the reach alone. */
  const drawInline = (
    reach: Element[],
    marker: string,
    declarations: [string, string][]
  ): Drawn => {
    const sheet = ownSheet();
    const text = `${markerOf(marker)} { ${declarations.map(([name, value]) => `${name}: ${value} !important;`).join(" ")} }`;
    return marked(reach, marker, put(sheet, text, sheet.cssRules.length));
  };

  /** A class added to the element, drawn where Tailwind writes it: Tailwind's own CSS for it at the end of the page's utilities, its class given to the marker. */
  const drawUtility = (
    reach: Element[],
    marker: string,
    css: string | undefined,
    said: string
  ): Drawn | string => {
    const block = utilitiesBlock();
    if (!(css && block)) {
      return said;
    }
    const [, escaped] = css.match(CLASS_SELECTOR) ?? [];
    const text = framed(
      escaped ? css.split(`.${escaped}`).join(markerOf(marker)) : css
    );
    return marked(
      reach,
      marker,
      put(block.block, text, block.block.cssRules.length)
    );
  };

  /** A change drawn directly after the rule that sets it now, in that rule's own list (its layer, its conditions), its class given to the marker. */
  const drawAfter = (
    won: Candidate,
    reach: Element[],
    marker: string,
    body: string,
    rule: TuneSource["preview"]
  ): Drawn | string => {
    const { top } = won;
    const selector = rule.replaces
      ? top.rule.selectorText
          .split(`.${CSS.escape(rule.replaces)}`)
          .join(markerOf(marker))
      : top.rule.selectorText;
    const inner = rule.band ? `${bandCondition(rule.band)} { ${body} }` : body;
    const wrapped = [...top.path]
      .reverse()
      .reduce((text, segment) => `${segment} { ${text} }`, inner);
    const at = placeIn(top.container, top.rule);
    return at < 0
      ? words.noRule(won.selector, "the page")
      : marked(
          reach,
          marker,
          put(top.container, `${selector} { ${wrapped} }`, at + 1)
        );
  };

  /** Clamps huge preview radii (e.g. --radius-pill = 999px) to half the reach's minor axis so radius ↔ pill transitions animate symmetrically. */
  const clampedRadiusPx = (
    one: Chosen,
    change: TuneChange,
    reach: Element[]
  ): string | null => {
    if (change.property !== "radius" || reach.length === 0) {
      return null;
    }
    const raw = manualValueOf(change.step);
    const stepPxText =
      raw ??
      one.steps.get("radius")?.find((each) => each.token === change.step)
        ?.value ??
      "";
    const px = Number.parseFloat(stepPxText);
    if (!Number.isFinite(px)) {
      return null;
    }
    const maxR = Math.max(
      1,
      ...reach.map((el) =>
        Math.ceil(Math.min(el.clientWidth, el.clientHeight) / 2)
      )
    );
    return px > maxR ? `${maxR}px` : null;
  };

  const declarationsOf = (
    one: Chosen,
    rule: TuneSource["preview"],
    change: TuneChange,
    reach: Element[]
  ): { declarations: [string, string][]; inlinePreview: boolean } | null => {
    const clamped = clampedRadiusPx(one, change, reach);
    if (clamped !== null) {
      return {
        inlinePreview: true,
        declarations: change.sides.map((side) => [
          longhandOf(change.property, side),
          clamped,
        ]),
      };
    }
    const rawManual = manualValueOf(change.step);
    if (rawManual !== null) {
      const valid = validManualValue(change.property, rawManual);
      if (valid === null) {
        return null;
      }
      const declarations: [string, string][] = change.sides.map((side) => [
        longhandOf(change.property, side),
        valid,
      ]);
      const nonZero = Number.parseFloat(valid) > 0;
      if (change.property === "border-width" && nonZero) {
        declarations.unshift(["border-style", "solid"]);
      } else if (change.property === "outline-width" && nonZero) {
        declarations.unshift(["outline-style", "solid"]);
      }
      return { inlinePreview: true, declarations };
    }
    const declarations = rule.steps[change.step];
    return declarations ? { inlinePreview: false, declarations } : null;
  };

  /**
   * One change drawn on `reach` with `marker`: where the written change
   * will stand (core stage-tune `TunePreviewRule`). Its handle, or why it
   * can't be drawn.
   */
  const drawChange = (
    one: Chosen,
    part: ChosenPart,
    change: TuneChange,
    marker: string,
    reach: Element[]
  ): Drawn | string => {
    const said = part.traced.scopes[change.scope];
    const source = said.writable ? said.sources[change.source] : undefined;
    if (!source) {
      return said.writable
        ? words.noRule(String(change.source), part.traced.set)
        : said.refusal.words;
    }
    const { preview: rule } = source;
    const picked = declarationsOf(one, rule, change, reach);
    if (!picked) {
      return words.offStep(change.step, change.property);
    }
    const won = part.read.links[part.traced.link]?.winner ?? null;
    const winner = won && won !== "inline" ? won : null;
    if (rule.kind === "in-place") {
      return winner
        ? drawInPlace(winner.rule, marker, picked.declarations)
        : words.noRule(part.traced.set, "the page");
    }
    mark(reach, marker);
    const drew = drawMarked(
      rule,
      winner,
      reach,
      marker,
      picked.declarations,
      change,
      picked.inlinePreview
    );
    if (typeof drew === "string") {
      unmark(reach, marker);
    }
    return drew;
  };

  /** A change drawn for a marked reach, by its kind: a style's, a class added's, or after the rule that sets it now. */
  const drawMarked = (
    rule: TuneSource["preview"],
    winner: Candidate | null,
    reach: Element[],
    marker: string,
    declarations: [string, string][],
    change: TuneChange,
    manual = false
  ): Drawn | string => {
    if (rule.kind === "inline" || (manual && rule.kind === "utilities")) {
      return drawInline(reach, marker, declarations);
    }
    if (rule.kind === "utilities") {
      return drawUtility(
        reach,
        marker,
        rule.css[change.step],
        words.noUtility(change.property, change.step)
      );
    }
    if (!winner) {
      return words.noRule(String(change.step), "the page");
    }
    const important = winner.important ? " !important" : "";
    const body = declarations
      .map(([name, value]) => `${name}: ${value}${important};`)
      .join(" ");
    return drawAfter(winner, reach, marker, body, rule);
  };

  /** A change drawn ({@link drawChange}); a rule the engine refuses is said, its marks taken away. */
  const draw = (
    one: Chosen,
    part: ChosenPart,
    change: TuneChange,
    marker: string,
    reach: Element[]
  ): Drawn | string => {
    try {
      return drawChange(one, part, change, marker, reach);
    } catch (error) {
      unmark(reach, marker);
      return error instanceof Error ? error.message : String(error);
    }
  };

  /** An element's drawn changes taken away. */
  const undraw = (id: string) => {
    for (const one of drawn.get(id)?.drawn ?? []) {
      one.remove();
    }
    drawn.delete(id);
  };

  /** The part and the scope's source a change names, or why it names none. */
  const sourceFor = (
    one: Chosen,
    change: TuneChange
  ): { part: ChosenPart; source: TuneSource } | string => {
    const part = one.parts.find(
      (each) =>
        each.read.winner.property === change.property &&
        each.read.winner.sides.length === change.sides.length &&
        each.read.winner.sides.every((side) => change.sides.includes(side))
    );
    const said = part?.traced.scopes[change.scope];
    if (said && !said.writable) {
      return said.refusal.words;
    }
    const source = said?.sources[change.source];
    return part && source ? { part, source } : words.noElement(one.id);
  };

  type PreviewPlan =
    | { at: number; error: string; ok: false }
    | {
        at: number;
        change: TuneChange;
        ok: true;
        part: Chosen["parts"][number];
        reach: Element[];
      };

  const planPreviews = (one: Chosen, changes: TuneChange[]): PreviewPlan[] => {
    const index = indexOf(one.traced.root);
    return changes.map((change, at): PreviewPlan => {
      const found = sourceFor(one, change);
      return typeof found === "string"
        ? { at, error: found, ok: false }
        : {
            at,
            change,
            ok: true,
            part: found.part,
            reach: reachOf(one, found.part, found.source, index),
          };
    });
  };

  /** A chosen element's changes drawn, replacing what was drawn of them: each change's reach marked, its rule put. */
  const preview = (
    id: string,
    changes: TuneChange[],
    ask: number,
    quiet = false
  ) => {
    const one = chosen.get(id);
    const prevMarked =
      drawn.get(id)?.drawn.flatMap((each) => each.marked) ?? [];
    if (!one) {
      undraw(id);
      if (!quiet) {
        deps.post(TUNE_PREVIEWED, {
          ask,
          id,
          failed: changes.map((_, change) => ({
            change,
            words: words.noElement(id),
          })),
        });
      }
      return;
    }
    const plans = planPreviews(one, changes);
    if (!quiet) {
      const nextEls = plans.flatMap((plan) => (plan.ok ? plan.reach : []));
      glide(new Set([...prevMarked, ...nextEls]));
    }
    undraw(id);
    const made: Drawn[] = [];
    const failed: { change: number; words: string }[] = [];
    for (const plan of plans) {
      if (!plan.ok) {
        failed.push({ change: plan.at, words: plan.error });
        continue;
      }
      const drew = draw(
        one,
        plan.part,
        plan.change,
        `${id}-${plan.at}`,
        plan.reach
      );
      if (typeof drew === "string") {
        failed.push({ change: plan.at, words: drew });
      } else {
        made.push(drew);
      }
    }
    drawn.set(id, { changes, ask, drawn: made });
    if (!quiet) {
      deps.post(TUNE_PREVIEWED, { ask, id, failed } satisfies TunePreviewed);
    }
  };

  /* Keeping the drawing through Vite's updates (condition 4) ------------ */

  /** Every drawn change put back where a sheet's update took its rule: each element read again (its winner may be a new rule), then drawn. */
  const redraw = () => {
    declaredKept = null;
    for (const [id, held] of [...drawn]) {
      if (held.drawn.every((each) => each.stands())) {
        continue;
      }
      const one = chosen.get(id);
      if (one) {
        const parts = readParts(one.el);
        one.parts = one.parts.map((part, at) => ({
          ...part,
          read: parts[at] ?? part.read,
        }));
      }
      preview(id, held.changes, held.ask, true);
    }
    for (const waiter of [...landed]) {
      waiter();
    }
  };
  /** The keeps waiting for their files to land: each told of every update. */
  const landed = new Set<() => void>();

  /** Whether a change under the head moved a project's sheet: a `<style>`'s text, a sheet's node come or gone; the tuner's own sheet is none. */
  const sheetMoved = (records: MutationRecord[]): boolean =>
    records.some((record) =>
      [record.target, ...record.addedNodes, ...record.removedNodes].some(
        (node) => {
          const el = node instanceof Element ? node : node.parentElement;
          return (
            (el instanceof HTMLStyleElement ||
              (el instanceof HTMLLinkElement && el.rel === "stylesheet")) &&
            !(OWN_SHEET in el.dataset)
          );
        }
      )
    );
  // Vite replaces a sheet's text on its module's update (its client's
  // `updateStyle`): seen as the sheet's node changes, before the next
  // frame; and once more after the stage's own rewrite of the new rules
  // (canvas runtime.ts), which runs on the same change.
  new MutationObserver((records) => {
    if (sheetMoved(records)) {
      redraw();
      setTimeout(redraw, 0);
    }
  }).observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  // And on Vite's own word that an update landed (`vite:afterUpdate`),
  // where the page is served by Vite: a hot context of the page's own client
  // (the module its page loads, a stage's at its keyed address), never a
  // second client with a socket of its own.
  const viteClient = (): string | null =>
    [
      ...document.querySelectorAll<HTMLScriptElement>(
        "script[type=module][src]"
      ),
    ]
      .map((one) => one.src)
      .find((src) => new URL(src).pathname.endsWith("/@vite/client")) ?? null;
  const hearVite = async (): Promise<void> => {
    const client = viteClient();
    if (!client) {
      return;
    }
    try {
      const module = (await import(/* @vite-ignore */ client)) as {
        createHotContext?: (path: string) => {
          on: (event: string, listener: () => void) => void;
        };
      };
      module.createHotContext?.("/@cawco/tune").on("vite:afterUpdate", redraw);
    } catch {
      // Not Vite's client after all: the sheets' own changes alone.
    }
  };
  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", hearVite, { once: true });
  } else {
    hearVite();
  }

  /* A keep's check ------------------------------------------------------ */

  /** What a kept change gives once its files reach the page: each element of its reach read against the step. */
  const checkKept = (check: KeptCheck): TuneHeld[] => {
    const root = [...chosen.values()][0]?.traced.root ?? "";
    const index = indexOf(root);
    return check.changes.map(({ change, expected, longhand, stamps }) => {
      const reach = stamps.flatMap((key) => index.byStamp.get(key) ?? []);
      const missed = reach.filter(
        (el) => getComputedStyle(el).getPropertyValue(longhand) !== expected
      ).length;
      return { change, held: missed === 0 && reach.length > 0, missed };
    });
  };

  const answerKept = (check: KeptCheck, unseen: boolean) => {
    sessionStorage.removeItem(KEPT_KEY);
    deps.post(TUNE_CHECKED, {
      ask: check.ask,
      id: check.id,
      held: unseen ? [] : checkKept(check),
      unseen,
    });
  };

  /** The written changes' files reaching the page: their drawing let go, then each element read once the update lands. */
  const kept = (id: string, changes: TuneChange[], ask: number) => {
    clearGlide();
    const one = chosen.get(id);
    undraw(id);
    if (!one) {
      deps.post(TUNE_CHECKED, { ask, id, held: [], unseen: true });
      return;
    }
    const index = indexOf(one.traced.root);
    const check: KeptCheck = {
      at: Date.now(),
      ask,
      id,
      changes: changes.flatMap((change) => {
        const part = one.parts.find(
          (each) =>
            each.read.winner.property === change.property &&
            each.read.winner.sides.every((side) => change.sides.includes(side))
        );
        const said = part?.traced.scopes[change.scope];
        const source = said?.writable ? said.sources[change.source] : undefined;
        const step = one.steps
          .get(change.property)
          ?.find((each) => each.token === change.step);
        const rawVal = manualValueOf(change.step);
        const manualVal =
          rawVal === null ? null : validManualValue(change.property, rawVal);
        const expected =
          step?.value ??
          (manualVal
            ? measureRaw(one.el, change.property, manualVal)
            : undefined);
        if (!(part && source && expected)) {
          return [];
        }
        // Elements in frames at widths the change doesn't cover keep their own value.
        const { covers } = part.traced;
        const reach = reachOf(one, part, source, index).filter((el) => {
          const at = widthOf(el);
          return (
            (covers.from === null || at >= covers.from) &&
            (covers.to === null || at < covers.to)
          );
        });
        return [
          {
            change,
            expected,
            longhand: longhandOf(change.property, change.sides[0] ?? "all"),
            stamps: [
              ...new Set(
                reach
                  .map((el) => index.keys.get(el)?.own)
                  .filter((key): key is string => typeof key === "string")
              ),
            ],
          },
        ];
      }),
    };
    sessionStorage.setItem(KEPT_KEY, JSON.stringify(check));
    // No update at all: the files never reached the page.
    const unseen = setTimeout(() => {
      landed.delete(heard);
      answerKept(check, true);
    }, KEPT_WAIT_MS);
    let reading: ReturnType<typeof setInterval> | undefined;
    function heard() {
      if (reading !== undefined) {
        return;
      }
      clearTimeout(unseen);
      // A sheet's update and its modules' land apart (the stylesheet first,
      // the component's new class a frame or more later): read until every
      // element carries the step, or the update has had its while.
      const since = Date.now();
      reading = setInterval(() => {
        const held = checkKept(check);
        if (
          held.every((each) => each.held) ||
          Date.now() - since > KEPT_SETTLE_MS
        ) {
          clearInterval(reading);
          landed.delete(heard);
          sessionStorage.removeItem(KEPT_KEY);
          deps.post(TUNE_CHECKED, {
            ask: check.ask,
            id: check.id,
            held,
            unseen: false,
          } satisfies TuneChecked);
        }
      }, KEPT_READ_MS);
    }
    landed.add(heard);
  };

  // A check a full reload cut short: answered once this page has drawn.
  const pending = keptCheckOf(sessionStorage.getItem(KEPT_KEY));
  if (pending && Date.now() - pending.at < KEPT_WAIT_MS * 4) {
    addEventListener(
      "load",
      () => setTimeout(() => answerKept(pending, false), KEPT_RELOAD_MS),
      {
        once: true,
      }
    );
  } else {
    sessionStorage.removeItem(KEPT_KEY);
  }

  /* Picking -------------------------------------------------------------- */

  const onPress = (event: MouseEvent) => {
    if (!picking || event.button !== 0) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target || deps.own(target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.type !== "click") {
      return;
    }
    const ladder = ladderOf(target);
    if (
      ladder.length === 0 &&
      (markedId !== null || document.querySelector("[data-cawco-src]") !== null)
    ) {
      last = null;
      marks.mark(null);
      deps.post(TUNE_SELECTED, { ask: 0, selection: null });
      return;
    }
    // The second click of a double-click inside the chosen element steps one in toward the pointer.
    const inside = last && event.detail >= 2 ? ladder.indexOf(last.el) : -1;
    choose(ladder, inside > 0 ? inside - 1 : meantRung(ladder), 0);
  };
  for (const type of ["pointerdown", "mousedown", "click"] as const) {
    addEventListener(type, onPress as EventListener, { capture: true });
  }

  /* Marks ---------------------------------------------------------------- */

  /** The element marked now: grips name it to the panel. */
  let markedId: string | null = null;
  const marks = tuneMarks(deps.shadow, (action) => {
    if (markedId) {
      deps.post(TUNE_GRIP, { id: markedId, ...action } satisfies TuneGripped);
    }
  });
  // While a click chooses, the element it would choose is edged.
  addEventListener(
    "pointermove",
    (event) => {
      if (!picking) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      // What a click here would choose.
      const ladder = target && !deps.own(target) ? ladderOf(target) : [];
      marks.hover(ladder[meantRung(ladder)] ?? null);
    },
    { capture: true, passive: true }
  );
  document.documentElement.addEventListener("pointerleave", () => {
    marks.hover(null);
  });

  /** The chosen element `mark.id` marked, its reach the outline's; none for a null id or one the page no longer holds. */
  const markChosen = (said: TuneMark) => {
    const one = said.id ? chosen.get(said.id) : undefined;
    markedId = one ? one.id : null;
    if (!one) {
      marks.mark(null);
      return;
    }
    const { outline } = said;
    let reach: Element[] = [];
    if (outline) {
      const found = sourceFor(one, {
        property: outline.property,
        sides: outline.sides,
        scope: outline.scope,
        source: outline.source,
        step: "",
      });
      reach =
        typeof found === "string"
          ? []
          : reachOf(one, found.part, found.source, indexOf(one.traced.root));
    }
    marks.mark({
      el: one.el,
      name: nameOf(one.el),
      tag: said.tag,
      scope: said.scope,
      grips: said.grips,
      reach,
    });
  };

  /** Element `id` read again: where the page drew it anew (a kept change's update), the element its line draws at its place. */
  const reselect = (id: string, ask: number, step?: "parent" | "child") => {
    const one = chosen.get(id);
    if (!one) {
      deps.post(TUNE_SELECTED, {
        ask,
        refusal: refusalOf("no-element", words.noElement(id)),
      });
      return;
    }
    let { el } = one;
    if (!el.isConnected) {
      const drawnNow =
        indexOf(one.traced.root).byStamp.get(
          keyOf(one.ask.stamp, one.traced.root)
        ) ?? [];
      el = drawnNow[one.place] ?? drawnNow[0] ?? el;
    }
    if (!el.isConnected) {
      deps.post(TUNE_SELECTED, {
        ask,
        refusal: refusalOf(
          "no-element",
          words.noElement(stampKey(one.ask.stamp))
        ),
      });
      return;
    }
    // Its ladder as the page draws it now: the rungs under it, where the page drew them anew, from its own first child in.
    const inner = one.ladder
      .slice(0, one.rung)
      .filter((each) => el.contains(each));
    const ladder = [...inner, ...ladderOf(el)];
    const rung = inner.length;
    if (step === "parent" && rung < ladder.length - 1) {
      choose(ladder, rung + 1, ask);
    } else if (step === "child" && rung > 0) {
      choose(ladder, rung - 1, ask);
    } else {
      choose(ladder, rung, ask);
    }
  };

  return {
    /** A click on the page chooses an element, or presses it again. */
    pick: (on: boolean) => {
      picking = on;
      if (!on) {
        marks.hover(null);
      }
    },
    /** The element at a point of the viewport, chosen; or a chosen one read again. */
    select: (said: TuneSelect) => {
      if ("id" in said) {
        reselect(said.id, said.ask, said.step);
        return;
      }
      const { x, y, ask } = said;
      const el = elementAt(x, y);
      if (el) {
        const ladder = ladderOf(el);
        choose(ladder, meantRung(ladder), ask);
      } else {
        deps.post(TUNE_SELECTED, {
          ask,
          refusal: refusalOf("no-element", words.noElement(`${x}, ${y}`)),
        });
      }
    },
    mark: markChosen,
    preview,
    /** A chosen element's drawing taken away, or every element's. */
    clear: (id: string | null) => {
      const ids = id === null ? [...drawn.keys()] : [id];
      const affected = new Set<Element>();
      for (const one of ids) {
        for (const entry of drawn.get(one)?.drawn ?? []) {
          for (const el of entry.marked) {
            affected.add(el);
          }
        }
      }
      if (affected.size > 0) {
        glide(affected);
      }
      for (const one of ids) {
        undraw(one);
      }
    },
    kept,
  };
}
