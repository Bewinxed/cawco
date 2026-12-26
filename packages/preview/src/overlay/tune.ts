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
  isA,
  MutationWatch,
  styleOf,
  viewOf,
  whenGone,
} from "@cawco/core/realm";
import {
  emptyGripStates,
  isColorProperty,
  isRemoveStep,
  longhandOf,
  manualValueOf,
  planOf,
  removedSides,
  stampKey,
  TUNE_CHECKED,
  TUNE_FIELDS,
  TUNE_GRIP,
  TUNE_PREVIEWED,
  TUNE_PROPERTIES,
  TUNE_READING,
  TUNE_SELECTED,
  type TuneAsk,
  type TuneBeaten,
  type TuneChange,
  type TuneChecked,
  type TuneCovers,
  type TuneFallback,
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
  type TuneReachRule,
  type TuneRead,
  type TuneRefusal,
  type TuneRemoveReach,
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
import { deepElementAt, frameWindows } from "./frames";
import { traceTuned } from "./page-hub";
import { hitsAt } from "./trees";
import {
  type Candidate,
  candidatesOf,
  type Declaring,
  declaredOf,
  invalidateCascade,
  namesOf,
  type RuleList,
  runnersUp,
  selectorHasClass,
  widthCondition,
  winnersBatch,
} from "./tune-cascade";
import {
  callsOf,
  ladderOf,
  meantRung,
  nameOf,
  pickRung,
  stampOf,
} from "./tune-choose";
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
/** The first class selector in a class's CSS: the class a preview gives the reach's marker (avoids matching decimals like `40.5rem` in a media query). */
const CLASS_SELECTOR =
  /(?:^|[\s{,>+~(])\.((?:\\.|[A-Za-z_-]|\P{ASCII})(?:\\.|[^\s{}:.,>+~[\]()\\])*)/u;
/** Trailing `@property` blocks Tailwind appends to compiled utilities (invalid inside `@layer utilities` and rejected as a second rule by `insertRule`). */
const PROPERTY_AT_RULE = /@property\s+--[\w-]+\s*\{[^{}]*\}/gu;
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

/**
 * Every document the tuner reaches: this one, and each same-origin frame's
 * in it at any depth (frames.ts). On a design graph each width's stories
 * draw in a document of their own (the stage host's canvas frame-doc.ts),
 * while this overlay runs in the canvas page above them.
 */
const documents = (): Document[] => [
  document,
  ...frameWindows(document).map((view) => view.document),
];

/** The drawing an element stands in on a design graph (its story's body), else its document's root. */
const frameOf = (el: Element): Element =>
  el.closest("[data-cawco-story]") ?? el.ownerDocument.documentElement;

/** The width an element is drawn at: its own window's, which its media queries answer (a width's document is as wide as its width). */
const widthOf = (el: Element): number => viewOf(el).innerWidth;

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
interface WonState {
  at: Element;
  index: number;
  longhand: string;
  unread: Set<string>;
  widths: boolean;
}

/** Advances one active longhand state after its cascade wave; returns true if it finished. */
function settleWonState(
  el: Element,
  st: WonState,
  names: string[],
  winner: SideWon["winner"],
  results: (SideWon | null)[]
): boolean {
  const keyword = winner && winner !== "inline" ? winner.value.trim() : "";
  const handed =
    keyword === "inherit" || (keyword === "unset" && inherits(st.longhand));
  if ((winner && !handed) || !inherits(st.longhand)) {
    results[st.index] = {
      at: st.at,
      names,
      unread: [...st.unread],
      winner: handed ? null : winner,
      widths: st.widths,
    };
    return true;
  }
  if (st.at.parentElement) {
    st.at = st.at.parentElement;
    return false;
  }
  results[st.index] = {
    at: el,
    names: namesOf(el, st.longhand),
    unread: [...st.unread],
    winner: null,
    widths: st.widths,
  };
  return true;
}

/** Resolves many `(el, longhand)` cascade winners in batched CSSOM passes instead of one full recalc per property. */
function wonForBatch(el: Element, longhands: readonly string[]): SideWon[] {
  const results: (SideWon | null)[] = longhands.map(() => null);
  let active: WonState[] = longhands.map((longhand, index) => ({
    index,
    longhand,
    at: el,
    widths: false,
    unread: new Set<string>(),
  }));
  while (active.length > 0) {
    const queries = active.map((st) => {
      const names = namesOf(st.at, st.longhand);
      const found = candidatesOf(st.at, names);
      for (const one of found.unread) {
        st.unread.add(one);
      }
      st.widths ||= found.candidates.some((one) =>
        one.conditions.some(widthCondition)
      );
      return { el: st.at, names, candidates: found.candidates };
    });
    const wonList = winnersBatch(queries);
    active = active.filter((st, i) => {
      const query = queries[i];
      const won = wonList[i];
      return (
        Boolean(query && won) &&
        !settleWonState(el, st, query.names, won.winner, results)
      );
    });
  }
  return results.map(
    (one, i) =>
      one ?? {
        at: el,
        names: namesOf(el, longhands[i] ?? ""),
        unread: [],
        winner: null,
        widths: false,
      }
  );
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
    if (isA(one, "CSSTransition")) {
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

interface ChainCursor {
  index: number;
  side: SideWon;
  variable: string | null;
}

/** Resolves one batch of custom property tokens into a token -> SideWon map. */
function resolveTokenMap(
  el: Element,
  tokens: readonly string[]
): Map<string, SideWon> {
  const unique = [...new Set(tokens)];
  const resolved = wonForBatch(el, unique);
  const byToken = new Map<string, SideWon>();
  for (let i = 0; i < unique.length; i += 1) {
    const tok = unique[i];
    const won = resolved[i];
    if (tok && won) {
      byToken.set(tok, won);
    }
  }
  return byToken;
}

/** Follows variable chains for many parts together, running one batched cascade pass per hop depth. */
function chainsOfBatch(
  el: Element,
  firsts: readonly SideWon[]
): { chain: TuneLink[]; won: SideWon[] }[] {
  const out = firsts.map(() => ({
    chain: [] as TuneLink[],
    won: [] as SideWon[],
  }));
  let active: ChainCursor[] = firsts.map((side, index) => ({
    index,
    side,
    variable: null,
  }));
  for (let hop = 0; hop <= HOPS && active.length > 0; hop += 1) {
    const needNext: { index: number; token: string }[] = [];
    for (const item of active) {
      const target = out[item.index];
      if (!target) {
        continue;
      }
      const set = declaredOf(item.side.at, item.side.names, item.side.winner);
      const token = varOf(set.kind === "default" ? "" : set.text);
      target.chain.push({
        variable: item.variable,
        set,
        token,
        holder: item.side.at === el ? null : holderOf(item.side.at),
      });
      target.won.push(item.side);
      if (token && hop < HOPS) {
        needNext.push({ index: item.index, token });
      }
    }
    if (needNext.length === 0) {
      break;
    }
    const byToken = resolveTokenMap(
      el,
      needNext.map((one) => one.token)
    );
    active = needNext.flatMap((item) => {
      const next = byToken.get(item.token);
      return next?.winner
        ? [{ index: item.index, side: next, variable: item.token }]
        : [];
    });
  }
  return out;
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

interface GroupedPart {
  field: string;
  first: SideWon;
  property: TuneProperty;
  sides: TuneSide[];
}

/** Collects every `(property, field, side)` longhand slot in canonical order. */
function collectPartSlots(): {
  field: string;
  longhand: string;
  property: TuneProperty;
  side: TuneSide;
}[] {
  const slots: {
    field: string;
    longhand: string;
    property: TuneProperty;
    side: TuneSide;
  }[] = [];
  for (const property of TUNE_PROPERTIES) {
    for (const { field, sides } of TUNE_FIELDS[property]) {
      for (const side of sides as readonly TuneSide[]) {
        slots.push({
          property,
          field,
          side,
          longhand: longhandOf(property, side),
        });
      }
    }
  }
  return slots;
}

/** Groups one field's resolved sides by their winning setter. */
function groupFieldSides(
  property: TuneProperty,
  field: string,
  sides: readonly TuneSide[],
  wonSlots: readonly SideWon[],
  start: number
): GroupedPart[] {
  const groups = new Map<string, { first: SideWon; sides: TuneSide[] }>();
  for (let i = 0; i < sides.length; i += 1) {
    const side = sides[i];
    const won = wonSlots[start + i];
    if (!(side && won)) {
      continue;
    }
    const key = sameSet(won);
    const had = groups.get(key);
    if (had) {
      had.sides.push(side);
    } else {
      groups.set(key, { first: won, sides: [side] });
    }
  }
  return [...groups.values()].map(({ first, sides: partSides }) => ({
    property,
    field,
    first,
    sides: partSides,
  }));
}

/** Every part of an element's tunable values: resolved in batched cascade passes, then grouped by setter. */
function readParts(el: Element): ReadPart[] {
  const slots = collectPartSlots();
  const wonSlots = wonForBatch(
    el,
    slots.map((one) => one.longhand)
  );
  const grouped: GroupedPart[] = [];
  let cursor = 0;
  for (const property of TUNE_PROPERTIES) {
    for (const { field, sides } of TUNE_FIELDS[property]) {
      grouped.push(
        ...groupFieldSides(
          property,
          field,
          sides as readonly TuneSide[],
          wonSlots,
          cursor
        )
      );
      cursor += sides.length;
    }
  }
  const chains = chainsOfBatch(
    el,
    grouped.map((one) => one.first)
  );
  const computed = styleOf(el);
  return grouped.map((item, i) => {
    const chainEntry = chains[i] ?? { chain: [], won: [item.first] };
    return {
      field: item.field,
      links: chainEntry.won,
      winner: {
        property: item.property,
        sides: item.sides,
        value: computed.getPropertyValue(
          longhandOf(item.property, item.sides[0] ?? "all")
        ),
        chain: chainEntry.chain,
        widths: item.first.widths,
      },
    };
  });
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
    if ("style" in rule && !isA(rule, "CSSKeyframeRule")) {
      customIn(rule.style as CSSStyleDeclaration, into);
    }
    if (isA(rule, "CSSGroupingRule") || isA(rule, "CSSStyleRule")) {
      customsIn(rule.cssRules, into);
    }
  }
}

/** The custom properties each document's sheets declare, read once per sheets' change. */
let declaredKept = new WeakMap<Document, string[]>();
function declaredNames(doc: Document): string[] {
  const kept = declaredKept.get(doc);
  if (kept) {
    return kept;
  }
  const names = new Set<string>();
  for (const sheet of doc.styleSheets) {
    try {
      customsIn(sheet.cssRules, names);
    } catch {
      // Another origin's: not read.
    }
  }
  const read = [...names];
  declaredKept.set(doc, read);
  return read;
}

/** `doc`'s utilities: the sheet and the `@layer utilities` block Tailwind writes its classes in; null where none stands. */
function utilitiesBlock(doc: Document): {
  block: CSSLayerBlockRule;
  sheet: CSSStyleSheet;
} | null {
  let found: { block: CSSLayerBlockRule; sheet: CSSStyleSheet } | null = null;
  const visit = (rules: CSSRuleList, sheet: CSSStyleSheet) => {
    for (const rule of rules) {
      if (isA(rule, "CSSLayerBlockRule") && rule.name === "utilities") {
        found = { block: rule, sheet };
      } else if (isA(rule, "CSSGroupingRule") && !isA(rule, "CSSStyleRule")) {
        visit(rule.cssRules, sheet);
      }
    }
  };
  for (const sheet of doc.styleSheets) {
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
  return isA(node, "HTMLElement")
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

type MeasureKind = "color" | "font" | "length" | "shadow";

interface ProbeNode {
  child: HTMLElement;
  fallback?: HTMLElement;
  kind: MeasureKind;
  longhand: string;
}

const measureKindOf = (property: TuneProperty): MeasureKind => {
  if (isColorProperty(property)) {
    return "color";
  }
  if (property === "font-size") {
    return "font";
  }
  return property === "box-shadow" ? "shadow" : "length";
};

const measureLonghandOf = (
  property: TuneProperty,
  kind: MeasureKind
): string => {
  if (kind === "color") {
    return "color";
  }
  if (kind === "font") {
    return "font-size";
  }
  return MEASURED[property] ?? `${property}-left`;
};

const measureKeyOf = (
  kind: MeasureKind,
  longhand: string,
  token: string
): string => `${kind}:${kind === "length" ? longhand : ""}:${token}`;

function createMeasureProbe(
  wrap: HTMLElement,
  property: TuneProperty,
  kind: MeasureKind,
  longhand: string,
  token: string
): ProbeNode {
  const doc = wrap.ownerDocument;
  const child = doc.createElement("cawco-tune-measure");
  child.style.cssText =
    "display:block!important;transition:none!important;animation:none!important";
  if (kind === "color") {
    const holder = doc.createElement("cawco-tune-measure");
    holder.style.setProperty("color", SENTINEL.color, "important");
    child.style.setProperty("color", `var(${token})`);
    holder.append(child);
    wrap.append(holder);
    return { child, kind, longhand };
  }
  if (kind === "font") {
    const holder = doc.createElement("cawco-tune-measure");
    holder.style.setProperty("font-size", SENTINEL["font-size"], "important");
    child.style.setProperty("font", `var(${token})`);
    const fallback = doc.createElement("cawco-tune-measure");
    fallback.style.cssText =
      "display:block!important;transition:none!important;animation:none!important";
    fallback.style.setProperty("font-size", `var(${token})`);
    holder.append(child, fallback);
    wrap.append(holder);
    return { child, fallback, kind, longhand };
  }
  if (property === "border-width") {
    child.style.setProperty("border-top-style", "solid", "important");
  } else if (property === "outline-width") {
    child.style.setProperty("outline-style", "solid", "important");
  } else if (property === "gap") {
    child.style.setProperty("display", "flex", "important");
  }
  child.style.setProperty(longhand, `var(${token})`);
  wrap.append(child);
  return { child, kind, longhand };
}

function readMeasureProbe(probe: ProbeNode): string {
  if (probe.kind === "color") {
    const got = styleOf(probe.child).getPropertyValue("color");
    return got === SENTINEL.color ? "" : got;
  }
  if (probe.kind === "font") {
    const byFont = styleOf(probe.child).getPropertyValue("font-size");
    if (byFont !== SENTINEL["font-size"]) {
      return byFont;
    }
    const bySize = probe.fallback
      ? styleOf(probe.fallback).getPropertyValue("font-size")
      : SENTINEL["font-size"];
    return bySize === SENTINEL["font-size"] ? "" : bySize;
  }
  const got = styleOf(probe.child).getPropertyValue(probe.longhand);
  return probe.kind === "shadow" && got === "none" ? "" : got;
}

/**
 * Resolves all properties' scales where `el` resolves them in ONE single DOM
 * append and ONE style recalculation, deduplicating tokens shared by sibling
 * properties (e.g. padding/margin/gap, color/background/border/outline).
 */
function resolvedAll(
  el: Element,
  scales: Partial<Record<TuneProperty, { name: string; token: string }[]>>
): Map<TuneProperty, TuneStep[]> {
  const wrap = el.ownerDocument.createElement("cawco-tune-measure");
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.cssText =
    "position:absolute!important;inset-block-start:0!important;inset-inline-start:0!important;inline-size:0!important;block-size:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important;contain:strict!important;transition:none!important;animation:none!important";

  const probes = new Map<string, ProbeNode>();
  for (const property of TUNE_PROPERTIES) {
    const kind = measureKindOf(property);
    const longhand = measureLonghandOf(property, kind);
    for (const step of scales[property] ?? []) {
      const key = measureKeyOf(kind, longhand, step.token);
      if (!probes.has(key)) {
        probes.set(
          key,
          createMeasureProbe(wrap, property, kind, longhand, step.token)
        );
      }
    }
  }

  const values = new Map<string, string>();
  if (probes.size > 0) {
    el.append(wrap);
    try {
      for (const [key, probe] of probes) {
        values.set(key, readMeasureProbe(probe));
      }
    } finally {
      wrap.remove();
    }
  }

  const out = new Map<TuneProperty, TuneStep[]>();
  for (const property of TUNE_PROPERTIES) {
    const kind = measureKindOf(property);
    const longhand = measureLonghandOf(property, kind);
    const resolvedSteps: TuneStep[] = (scales[property] ?? []).map((step) => ({
      ...step,
      value: values.get(measureKeyOf(kind, longhand, step.token)) ?? "",
    }));
    const numeric = !isColorProperty(property) && property !== "box-shadow";
    out.set(
      property,
      numeric
        ? [...resolvedSteps].sort(
            (a, b) =>
              (Number.parseFloat(a.value) || Number.POSITIVE_INFINITY) -
              (Number.parseFloat(b.value) || Number.POSITIVE_INFINITY)
          )
        : resolvedSteps
    );
  }
  return out;
}

/** Resolves a manual CSS value (e.g. `13px`, `1rem`, `#2b2926`, `none`) on a probe inside `el` to compare after a keep. */
function measureRaw(
  el: Element,
  property: TuneProperty,
  value: string
): string {
  const probe = el.ownerDocument.createElement("cawco-tune-measure");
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
    return styleOf(probe).getPropertyValue(name);
  } finally {
    probe.remove();
  }
}

/* --- What a removal leaves --------------------------------------------- */

/** A selector that is one class (`.p-space-3`, `.desk\:p-4`): its class as written. */
const ONE_CLASS = /^\.((?:\\.|[^\s.:#[\]>+~,()\\])+)$/u;
const ESCAPE = /\\(.)/gu;
const SPACE_RUN = /\s+/gu;

/** What sets a value, as a person reads it: a class by its name, any other selector as written. */
const shownSelector = (selector: string): string => {
  const one = selector.trim().match(ONE_CLASS)?.[1];
  return one
    ? one.replace(ESCAPE, "$1")
    : selector.replace(SPACE_RUN, " ").trim();
};

/** A rule's selector matches `el`, a selector the engine can't read matching nothing. */
const matches = (el: Element, selector: string): boolean => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};

/**
 * What each of `els` computes for `longhands` while `won`, the declaration
 * that gives them now, is gone, as a removal would leave them: the classes
 * its rule selects an element by taken off it (that element alone), else
 * the declarations taken off the rule itself (`ruleIn` finds it in each
 * element's document), or off the element's own style. Everything is put
 * back as it was in the same task, each element's transitions held off
 * meanwhile so nothing glides there and back.
 */
function readWithout(
  els: Element[],
  won: Candidate | "inline",
  longhands: readonly string[],
  ruleIn: (doc: Document) => Declaring | null
): Map<Element, string[]> {
  const kept = els.map(
    (el) => [el, el.getAttribute("class"), el.getAttribute("style")] as const
  );
  for (const el of els) {
    (el as HTMLElement).style?.setProperty("transition", "none", "important");
  }
  const putBack = takeOff(els, won, longhands, ruleIn);
  const read = new Map<Element, string[]>();
  for (const el of els) {
    const style = styleOf(el);
    read.set(
      el,
      longhands.map((longhand) => style.getPropertyValue(longhand))
    );
  }
  putBack();
  for (const [el, classes] of kept) {
    setOrDrop(el, "class", classes);
    // Read once more as it was, transitions still held: the way back starts none.
    styleOf(el).getPropertyValue(longhands[0] ?? "padding-top");
  }
  for (const [el, , style] of kept) {
    setOrDrop(el, "style", style);
  }
  return read;
}

/** An attribute put back as it was: its value, or none. */
const setOrDrop = (el: Element, name: string, value: string | null): void => {
  if (value === null) {
    el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
};

/**
 * `won` taken off `els` for `longhands` ({@link readWithout}), and what
 * puts its rules back (the elements' attributes are the caller's): the
 * element's own style's declarations, else the classes `won`'s rule
 * selects each element by, else, for an element it still matches, the
 * declarations off the rule in that element's document.
 */
function takeOff(
  els: Element[],
  won: Candidate | "inline",
  longhands: readonly string[],
  ruleIn: (doc: Document) => Declaring | null
): () => void {
  const namesFor = (el: Element) =>
    longhands.flatMap((longhand) => namesOf(el, longhand));
  if (won === "inline") {
    for (const el of els) {
      for (const name of namesFor(el)) {
        (el as HTMLElement).style?.removeProperty(name);
      }
    }
    return () => undefined;
  }
  const selects = (one: string) =>
    selectorHasClass(won.top.rule.selectorText, one) ||
    selectorHasClass(won.selector, one);
  for (const el of els) {
    for (const one of [...el.classList].filter(selects)) {
      el.classList.remove(one);
    }
  }
  const undo: (() => void)[] = [];
  const still = els.filter((el) => matches(el, won.whole));
  for (const doc of new Set(still.map((el) => el.ownerDocument))) {
    const rule = ruleIn(doc);
    const first = still.find((el) => el.ownerDocument === doc);
    if (rule && first) {
      const was = rule.style.cssText;
      for (const name of namesFor(first)) {
        rule.style.removeProperty(name);
      }
      undo.push(() => {
        rule.style.cssText = was;
      });
    }
  }
  return () => {
    for (const one of undo) {
      one();
    }
  };
}

/**
 * What each part the element can remove falls back to, read on it: its
 * value with the declaration that sets it now gone ({@link readWithout}),
 * and what gives that value (the next rule, the parent, or the browser);
 * null for a part nothing on the element sets, or one it can't remove.
 */
function fallbacksOf(
  el: Element,
  parts: { read: ReadPart; removable: boolean }[]
): (TuneFallback | null)[] {
  const asks = parts.map(({ read, removable }) => {
    const [first] = read.links;
    const won = first?.winner ?? null;
    if (!(removable && first && won) || first.at !== el) {
      return null;
    }
    const longhand = longhandOf(
      read.winner.property,
      read.winner.sides[0] ?? "all"
    );
    return { el, longhand, names: namesOf(el, longhand), won };
  });
  const asked = asks.filter((one) => one !== null);
  const next = runnersUp(asked);
  return asks.map((one) => {
    if (!one) {
      return null;
    }
    const { longhand, won } = one;
    const value =
      readWithout([el], won, [longhand], () =>
        won === "inline" ? null : won.rule
      ).get(el)?.[0] ?? "";
    const by = next[asked.indexOf(one)] ?? null;
    if (by === "inline") {
      return { value, kind: "rule", from: "style" };
    }
    if (by) {
      return { value, kind: "rule", from: shownSelector(by.selector) };
    }
    const parent = el.parentElement;
    return inherits(longhand) && parent
      ? { value, kind: "inherited", from: nameOf(parent) }
      : { value, kind: "default", from: null };
  });
}

/* --- Reach ------------------------------------------------------------- */

/** Every element of every document the tuner reaches by the line that draws it, and the files any element is drawn from; built whole for each selection (no cap). */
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
  for (const el of documents().flatMap((doc) => [
    ...doc.querySelectorAll("*"),
  ])) {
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
const reachOf = (
  chosen: Chosen,
  part: ChosenPart,
  source: TuneSource,
  index: Index
): Element[] => reachBy(chosen, part, source.reach, part.traced.link, index);

/** The elements a removal moves: every place's it deletes, each once. */
const removeReachOf = (
  chosen: Chosen,
  part: ChosenPart,
  reaches: TuneReachRule[],
  index: Index
): Element[] => [
  ...new Set(
    reaches.flatMap((reach) => reachBy(chosen, part, reach, 0, index))
  ),
];

/** The elements a reach rule moves; a rule's are those the rule of the chain's link `link` matches. */
function reachBy(
  chosen: Chosen,
  part: ChosenPart,
  reach: TuneReachRule,
  link: number,
  index: Index
): Element[] {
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
      const won = part.read.links[link]?.winner;
      if (!won || won === "inline") {
        return [chosen.el];
      }
      try {
        return documents().flatMap((doc) => [
          ...doc.querySelectorAll(won.whole),
        ]);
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

/** A step's longhands beside it, as its check reads them on each element of its reach: by the element's line and place there. */
type Besides = { at: number; key: string; values: [string, string][] }[];

/** One kept change's check, as it waits out the files' arrival (across a reload too). */
interface KeptCheck {
  ask: number;
  at: number;
  changes: {
    /** A wider class that wins over it: an element carrying it keeps that class's value from its width. */
    beaten: TuneBeaten | null;
    change: TuneChange;
    /** The widths it reaches: an element drawn at another keeps its own value. */
    covers: TuneCovers;
    /** For a step written in or beside a declaration, each element of its reach by its line and place there, with what it computed before the keep for every longhand of that declaration the change wasn't offered for: a keep moves none of them. */
    besides?: Besides;
    /** For a removal, each element of its reach by its line and place there, with the value it falls back to: elements of one reach fall back each to their own. */
    each?: { at: number; expected: string; key: string }[];
    expected: string;
    longhand: string;
    stamps: string[];
  }[];
  id: string;
  /** Every change of the keep, those with no check of their own too: a longhand any of them is for is the keep's own. */
  kept: TuneChange[];
}

/** Whether a change reaches `el` as drawn ({@link widthOf}): at a width it covers, and not where a wider class `el` carries wins over it. */
const reachedAt = (
  el: Element,
  covers: TuneCovers,
  beaten: TuneBeaten | null
): boolean => {
  const at = widthOf(el);
  return (
    (covers.from === null || at >= covers.from) &&
    (covers.to === null || at < covers.to) &&
    !(beaten && at >= beaten.from && el.classList.contains(beaten.by))
  );
};

/** Whether a longhand beside a step is a line height beside a type size, read as its pixels and its ratio to the size ({@link besideValue}). */
const heightBesideSize = (name: string, change: TuneChange): boolean =>
  change.property === "font-size" && name === "line-height";

/** Between a line height's pixels and its ratio, as a check saves them. */
const PIXELS_AND_RATIO = " / ";

/**
 * A longhand beside a kept step, as its check reads it on `style`: its
 * computed value; a line height beside a type size as its pixels and its
 * ratio to the size, since a length line height keeps its pixels and a
 * unitless or `em` one its ratio while the size moves.
 */
const besideValue = (
  style: CSSStyleDeclaration,
  name: string,
  change: TuneChange
): string => {
  const value = style.getPropertyValue(name);
  if (!heightBesideSize(name, change)) {
    return value;
  }
  const size = Number.parseFloat(style.getPropertyValue("font-size"));
  const height = Number.parseFloat(value);
  const ratio =
    Number.isFinite(size) && Number.isFinite(height) && size > 0
      ? `${(height / size).toFixed(3)}em`
      : value;
  return `${value}${PIXELS_AND_RATIO}${ratio}`;
};

/** Whether a longhand beside a kept step moved from `was` to `now` ({@link besideValue}): a line height beside a type size only where both its pixels and its ratio did. */
const besideMoved = (
  name: string,
  was: string,
  now: string,
  change: TuneChange
): boolean => {
  if (!heightBesideSize(name, change)) {
    return was !== now;
  }
  const [wasPixels, wasRatio] = was.split(PIXELS_AND_RATIO);
  const [nowPixels, nowRatio] = now.split(PIXELS_AND_RATIO);
  return wasPixels !== nowPixels && wasRatio !== nowRatio;
};

const BORDER_SIDE = /^border-(top|right|bottom|left)-(width|style|color)$/u;
const PADDING = /^padding-/u;

/** A physical longhand and its logical name on `el` (`padding-left` is `padding-inline-start` across, left to right; `border-top-color` is `border-block-start-color`). */
const twinsOf = (el: Element, longhand: string): string[] => {
  const side = BORDER_SIDE.exec(longhand);
  if (!side) {
    return namesOf(el, longhand);
  }
  const [, logical] = namesOf(el, `padding-${side[1]}`);
  return logical
    ? [longhand, `${logical.replace(PADDING, "border-")}-${side[2]}`]
    : [longhand];
};

/** A width a saved check names: a number, or null for none. */
const bound = (value: unknown): value is number | null =>
  value === null || typeof value === "number";

/** The widths a saved check's change reaches, read back; null in no shape it saves. */
const coversOf = (value: unknown): TuneCovers | null => {
  const read =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return bound(read.from) && bound(read.to)
    ? { from: read.from, to: read.to }
    : null;
};

/** The wider class a saved check's change loses to, read back: null for none, undefined in no shape it saves. */
const beatenOf = (value: unknown): TuneBeaten | null | undefined => {
  if (value === null) {
    return null;
  }
  const read =
    typeof value === "object" ? (value as Record<string, unknown>) : {};
  return typeof read.by === "string" && typeof read.from === "number"
    ? { by: read.by, from: read.from }
    : undefined;
};

/** A saved removal check's elements, read back: each one's line, place and fallback; undefined for a step's check. */
const eachOf = (value: unknown): KeptCheck["changes"][number]["each"] => {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.flatMap((item: unknown) => {
    const fields =
      typeof item === "object" && item !== null
        ? (item as Record<string, unknown>)
        : {};
    return typeof fields.key === "string" &&
      typeof fields.at === "number" &&
      typeof fields.expected === "string"
      ? [{ key: fields.key, at: fields.at, expected: fields.expected }]
      : [];
  });
};

/** A saved step check's longhands beside it, read back: each element's line, place and values; undefined for none. */
const besidesOf = (value: unknown): KeptCheck["changes"][number]["besides"] => {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.flatMap((item: unknown) => {
    const fields =
      typeof item === "object" && item !== null
        ? (item as Record<string, unknown>)
        : {};
    const values = Array.isArray(fields.values)
      ? fields.values.filter(
          (pair: unknown): pair is [string, string] =>
            Array.isArray(pair) &&
            typeof pair[0] === "string" &&
            typeof pair[1] === "string"
        )
      : null;
    return typeof fields.key === "string" &&
      typeof fields.at === "number" &&
      values
      ? [{ key: fields.key, at: fields.at, values }]
      : [];
  });
};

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
    const covers = coversOf(entry.covers);
    const beaten = beatenOf(entry.beaten);
    const stamps = Array.isArray(entry.stamps)
      ? entry.stamps.filter((key): key is string => typeof key === "string")
      : [];
    const each = eachOf(entry.each);
    const besides = besidesOf(entry.besides);
    return change &&
      covers &&
      beaten !== undefined &&
      typeof entry.expected === "string" &&
      typeof entry.longhand === "string"
      ? {
          beaten,
          change,
          covers,
          ...(each ? { each } : {}),
          ...(besides ? { besides } : {}),
          expected: entry.expected,
          longhand: entry.longhand,
          stamps,
        }
      : null;
  });
  const all = Array.isArray(read.kept) ? read.kept.map(tuneChangeOf) : null;
  return kept.every((one) => one !== null) && all?.every((one) => one !== null)
    ? {
        at: read.at,
        ask: read.ask,
        id: read.id,
        changes: kept as KeptCheck["changes"],
        kept: all as TuneChange[],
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

  /** The deepest element at the viewport's `x`, `y`: inside every same-origin frame it lands on (frames.ts), a width's document on a design graph. */
  const elementAt = (x: number, y: number): Element | null =>
    deepElementAt(
      hitsAt(document, x, y).find((one) => !deps.own(one)) ?? null,
      x,
      y
    );

  /** An element's trace by the stage host, through the hub on this page's origin; why there is none where it fails. */
  const traceOf = async (ask: TuneAsk): Promise<TuneTraced | TuneRefusal> => {
    const at = stampKey(ask.stamp);
    try {
      return (
        (await traceTuned(ask)) ??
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
    const utilities = utilitiesBlock(el.ownerDocument);
    const tuneAsk: TuneAsk = {
      stamp,
      calls: callsOf(el),
      tag: el.localName,
      classes: [...el.classList],
      width: widthOf(el),
      across: styleOf(el).writingMode.startsWith("horizontal"),
      winners: parts.map((one) => one.winner),
      declared: declaredNames(el.ownerDocument),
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
    const steps = resolvedAll(el, traced.scales);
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
    const proofs = proveAll(picked, index);
    const fallbacks = fallbacksOf(
      el,
      picked.parts.map((part) => ({
        read: part.read,
        removable:
          blindOf(picked, part) === null &&
          (part.traced.remove.line.removable ||
            part.traced.remove.every.removable),
      }))
    );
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
          .map((part) =>
            partOf(
              picked,
              part,
              index,
              proofs,
              fallbacks[picked.parts.indexOf(part)] ?? null
            )
          ),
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

  /** Key for one proven source check. */
  const proofKey = (
    partIndex: number,
    scope: TuneScope,
    sourceIndex: number
  ): string => `${partIndex}:${scope}:${sourceIndex}`;

  interface ProofJob {
    before: string;
    change: TuneChange;
    key: string;
    longhand: string;
    part: ChosenPart;
    target: Element;
  }

  /** Collects every writable source of `one` that needs a live proof check. */
  const collectProofJobs = (
    one: Chosen,
    index: Index,
    out: Map<string, true | string>
  ): ProofJob[] => {
    const baseline = styleOf(one.el);
    const pending: ProofJob[] = [];
    for (let p = 0; p < one.parts.length; p += 1) {
      const part = one.parts[p];
      if (!part || blindOf(one, part)) {
        continue;
      }
      const longhand = longhandOf(
        part.read.winner.property,
        part.read.winner.sides[0] ?? "all"
      );
      const before = baseline.getPropertyValue(longhand);
      const steps = one.steps.get(part.read.winner.property) ?? [];
      for (const scope of ["line", "every"] as const) {
        const said = part.traced.scopes[scope];
        if (!said.writable) {
          continue;
        }
        said.sources.forEach((at, s) => {
          const key = proofKey(p, scope, s);
          const reach = reachOf(one, part, at, index);
          const target =
            reach.find((el) => el === one.el || el.contains(one.el)) ?? null;
          if (!target) {
            out.set(key, part.traced.set);
            return;
          }
          const step = steps.find(
            (each) =>
              Object.hasOwn(at.preview.steps, each.token) &&
              each.value !== "" &&
              each.value !== before
          );
          if (!step) {
            out.set(key, true);
            return;
          }
          pending.push({
            key,
            part,
            longhand,
            before,
            target,
            change: {
              property: part.read.winner.property,
              sides: part.read.winner.sides,
              scope,
              source: s,
              step: step.token,
            },
          });
        });
      }
    }
    return pending;
  };

  /** Runs one disjoint-longhand proof wave in a single style recalculation. */
  const runProofWave = (
    one: Chosen,
    batch: readonly ProofJob[],
    wave: number,
    out: Map<string, true | string>
  ): void => {
    const activeDraws: { drew: Drawn; job: ProofJob }[] = [];
    batch.forEach((job, i) => {
      const drew = draw(
        one,
        job.part,
        job.change,
        `${one.id}-proof-${wave}-${i}`,
        [job.target]
      );
      if (typeof drew === "string") {
        out.set(job.key, drew);
      } else {
        activeDraws.push({ job, drew });
      }
    });
    if (activeDraws.length === 0) {
      return;
    }
    const afterStyle = styleOf(one.el);
    const failedJobs: ProofJob[] = [];
    for (const { job } of activeDraws) {
      if (afterStyle.getPropertyValue(job.longhand) === job.before) {
        failedJobs.push(job);
      } else {
        out.set(job.key, true);
      }
    }
    if (failedJobs.length > 0) {
      const beaters = winnersBatch(
        failedJobs.map((job) => {
          const names = namesOf(one.el, job.longhand);
          return {
            el: one.el,
            names,
            candidates: candidatesOf(one.el, names).candidates,
          };
        })
      );
      failedJobs.forEach((job, i) => {
        const won = beaters[i]?.winner ?? null;
        const beater = won === "inline" ? "style" : (won?.selector ?? null);
        out.set(job.key, beater ?? job.part.traced.set);
      });
    }
    for (let i = activeDraws.length - 1; i >= 0; i -= 1) {
      activeDraws[i]?.drew.remove();
    }
  };

  /**
   * Proves all writable sources of `one` in batched CSSOM passes (grouping
   * disjoint longhands per batch so 24+ sources prove in ~2 style recalcs).
   */
  const proveAll = (one: Chosen, index: Index): Map<string, true | string> => {
    const out = new Map<string, true | string>();
    let queue = collectProofJobs(one, index, out);
    let wave = 0;
    while (queue.length > 0) {
      wave += 1;
      const used = new Set<string>();
      const batch: ProofJob[] = [];
      const rest: ProofJob[] = [];
      for (const job of queue) {
        if (used.has(job.longhand)) {
          rest.push(job);
        } else {
          used.add(job.longhand);
          batch.push(job);
        }
      }
      runProofWave(one, batch, wave, out);
      queue = rest;
    }
    return out;
  };

  /** A writable scope's sources, each proven to move the element and its reach counted; refused naming what beats them where none moves it. */
  const sourcesOf = (
    one: Chosen,
    part: ChosenPart,
    partIndex: number,
    name: TuneScope,
    said: TuneSource[],
    index: Index,
    proofs: Map<string, true | string>
  ): TuneReach => {
    const sources: TuneReached[] = [];
    let beaten: string | null = null;
    const frame = frameOf(one.el);
    for (const [at, source] of said.entries()) {
      const moved = proofs.get(proofKey(partIndex, name, at)) ?? true;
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
        covers: source.covers,
        beaten: source.beaten,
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
  const partOf = (
    one: Chosen,
    part: ChosenPart,
    index: Index,
    proofs: Map<string, true | string>,
    fallback: TuneFallback | null
  ): TunePart => {
    const { read, traced } = part;
    const partIndex = one.parts.indexOf(part);
    const blind = blindOf(one, part);
    const scope = (name: TuneScope): TuneReach => {
      const said = traced.scopes[name];
      if (blind) {
        return { writable: false, refusal: blind };
      }
      return said.writable
        ? sourcesOf(one, part, partIndex, name, said.sources, index, proofs)
        : said;
    };
    const remove = (name: TuneScope): TuneRemoveReach => {
      const said = traced.remove[name];
      if (blind) {
        return { removable: false, refusal: blind };
      }
      if (!said.removable) {
        return said;
      }
      const reach = removeReachOf(one, part, said.reach, index);
      const frame = frameOf(one.el);
      return {
        removable: true,
        alone: said.alone,
        at: said.at,
        covers: said.covers,
        files: said.files,
        beyond: said.files.filter(
          (file) => !index.files.has(fileFrom(file, one.traced.root))
        ),
        here: reach.filter((el) => frame.contains(el)).length,
        graph: reach.length,
        plan: said.plan,
      };
    };
    return {
      field: read.field,
      sides: read.winner.sides,
      value: read.winner.value,
      step: traced.step,
      off: traced.off,
      set: traced.set,
      inherited: read.winner.chain[traced.link]?.holder?.name ?? null,
      scopes: { line: scope("line"), every: scope("every") },
      remove: { line: remove("line"), every: remove("every") },
      fallback,
    };
  };

  /* Drawing ------------------------------------------------------------- */

  /** The tuner's own sheet in `doc`, last in its head. */
  const ownSheet = (doc: Document): CSSStyleSheet => {
    let node = doc.head.querySelector<HTMLStyleElement>(
      "style[data-cawco-tune-sheet]"
    );
    if (!node) {
      node = doc.createElement("style");
      node.dataset[OWN_SHEET] = "";
      doc.head.append(node);
    }
    return node.sheet as CSSStyleSheet;
  };

  /** A band as the media query the drawing answers: a width's document on a design graph is as wide as its width, a preview's page as its window. */
  const bandCondition = (band: {
    from: number | null;
    to: number | null;
  }): string => {
    const parts = [
      band.from === null ? null : `(width >= ${band.from}px)`,
      band.to === null ? null : `(width < ${band.to}px)`,
    ].filter(Boolean);
    return `@media ${parts.join(" and ")}`;
  };

  /** The documents whose glide sheet stands. */
  const glideIn = new WeakSet<Document>();
  const glideTimers = new Map<Element, ReturnType<typeof setTimeout>>();

  const glide = (els: Iterable<Element>) => {
    const fresh: Element[] = [];
    for (const el of els) {
      const doc = el.ownerDocument;
      if (!glideIn.has(doc)) {
        glideIn.add(doc);
        const sheet = doc.createElement("style");
        sheet.dataset[OWN_SHEET] = "";
        sheet.textContent = GLIDE_CSS;
        doc.head.append(sheet);
      }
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

  /** The rules the tuner put: never counted where a rule's place is matched in another document ({@link sameRuleIn}). */
  const putRules = new WeakSet<CSSRule>();

  /** A rule put into a list, and how to take it out again. */
  const put = (
    list: RuleList,
    text: string,
    at: number
  ): Pick<Drawn, "remove" | "stands"> => {
    const index = list.insertRule(text, at);
    const rule = list.cssRules[index] as CSSRule;
    putRules.add(rule);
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

  /* A change in every document its reach stands in ---------------------- */

  /** `els` by the document each stands in, `home` (the chosen element's) first, though it holds none of them. */
  const byDocument = (
    els: Element[],
    home: Document
  ): Map<Document, Element[]> => {
    const out = new Map<Document, Element[]>([[home, []]]);
    for (const el of els) {
      const list = out.get(el.ownerDocument) ?? [];
      list.push(el);
      out.set(el.ownerDocument, list);
    }
    return out;
  };

  /** One change's drawings in several documents, as one. */
  const together = (marker: string, made: Drawn[]): Drawn => ({
    marker,
    marked: made.flatMap((one) => one.marked),
    remove: () => {
      for (const one of made) {
        one.remove();
      }
    },
    stands: () => made.every((one) => one.stands()),
  });

  /** A document the reach stands in where the change found nowhere to stand (a Vite update that hasn't reached it yet): never standing, so the next update draws it again. */
  const unplaced = (marker: string): Drawn => ({
    marker,
    marked: [],
    remove: () => undefined,
    stands: () => false,
  });

  /**
   * A change drawn in each document its reach stands in, and in `home`
   * (the chosen element's) though it holds none of it: `drawIn` gives null
   * for a document it finds no place in. Null where it was drawn in none.
   */
  const inEach = (
    reach: Element[],
    home: Document,
    marker: string,
    drawIn: (doc: Document, els: Element[]) => Drawn | null
  ): Drawn | null => {
    const made: Drawn[] = [];
    let missed = false;
    try {
      for (const [doc, els] of byDocument(reach, home)) {
        const one = drawIn(doc, els);
        if (one) {
          made.push(one);
        } else if (els.length > 0) {
          missed = true;
        }
      }
    } catch (error) {
      // A rule one document's engine refused: what the others drew taken away with it.
      for (const one of made) {
        one.remove();
      }
      throw error;
    }
    if (made.length === 0) {
      return null;
    }
    return together(marker, missed ? [...made, unplaced(marker)] : made);
  };

  /** The list a rule stands in: its group or style rule, else its sheet. */
  const listOf = (rule: CSSRule): RuleList | null =>
    (rule.parentRule as CSSGroupingRule | null) ?? rule.parentStyleSheet;

  /** The document a sheet stands in: its node's, or the node's of the sheet that imports it; null for an adopted sheet. */
  const sheetDocument = (sheet: CSSStyleSheet): Document | null => {
    for (
      let at: CSSStyleSheet | null = sheet;
      at;
      at = at.ownerRule?.parentStyleSheet ?? null
    ) {
      if (at.ownerNode) {
        return at.ownerNode.ownerDocument;
      }
    }
    return null;
  };

  /** `sheet` as `doc` holds it: the sheet of the same file, else the `<style>` of the same text, else the one the same import loads; null where `doc` holds none. */
  const sameSheetIn = (
    sheet: CSSStyleSheet,
    doc: Document
  ): CSSStyleSheet | null => {
    if (sheet.ownerRule) {
      const rule = sameRuleIn(sheet.ownerRule, doc);
      return rule && isA(rule, "CSSImportRule") ? rule.styleSheet : null;
    }
    const file = sheetFile(sheet);
    const text = sheet.ownerNode?.textContent ?? null;
    return (
      [...doc.styleSheets].find((one) =>
        file === null
          ? text !== null && one.ownerNode?.textContent === text
          : sheetFile(one) === file
      ) ?? null
    );
  };

  /** A list's rules, the tuner's own not counted. */
  const notPut = (list: RuleList): CSSRule[] =>
    [...list.cssRules].filter((one) => !putRules.has(one));

  /** A rule's place at each depth of its sheet, outermost first, the tuner's own rules not counted; null for one out of any sheet. */
  const placesOf = (rule: CSSRule): number[] | null => {
    const places: number[] = [];
    for (let at: CSSRule | null = rule; at; at = at.parentRule) {
      const list = listOf(at);
      if (!list) {
        return null;
      }
      places.unshift(notPut(list).indexOf(at));
    }
    return places;
  };

  /** The rule at `places` in `sheet` ({@link placesOf}); null where it holds none. */
  const ruleAt = (sheet: CSSStyleSheet, places: number[]): CSSRule | null => {
    let list: RuleList | null = sheet;
    let found: CSSRule | null = null;
    for (const place of places) {
      found = list ? (notPut(list)[place] ?? null) : null;
      list = found && "cssRules" in found ? (found as CSSGroupingRule) : null;
    }
    return found;
  };

  /** A rule as written up to its block: its selector, or a group rule's prelude; none for a style rule's bare declarations, which have no block. */
  const headOf = (rule: CSSRule): string =>
    rule.cssText.includes("{") ? (rule.cssText.split("{")[0] ?? "") : "";

  /**
   * `rule` as `doc` holds it: in the same sheet ({@link sameSheetIn}), at
   * the same place at every depth, the tuner's own rules not counted, of
   * the same kind and head. Each width's document on a design graph loads
   * the same sheets as the page that draws a story there; one a Vite update
   * hasn't reached yet holds none, and is drawn as its update lands
   * (`redraw`). Itself in its own document.
   */
  function sameRuleIn<Rule extends CSSRule>(
    rule: Rule,
    doc: Document
  ): Rule | null {
    const sheet = rule.parentStyleSheet;
    if (!sheet || sheetDocument(sheet) === doc) {
      return sheet ? rule : null;
    }
    const places = placesOf(rule);
    const there = sameSheetIn(sheet, doc);
    const found = places && there ? ruleAt(there, places) : null;
    return found &&
      found.constructor.name === rule.constructor.name &&
      headOf(found) === headOf(rule)
      ? (found as Rule)
      : null;
  }

  /* Drawing a change ------------------------------------------------------ */

  /** A change drawn on the winning rule itself (a rule written in a file), as each document its reach stands in holds it: its declarations set there, put back as they were. */
  const drawInPlace = (
    rule: Declaring,
    marker: string,
    declarations: [string, string][],
    { reach, home }: { home: Document; reach: Element[] }
  ): Drawn | string =>
    inEach(reach, home, marker, (doc) => {
      const there = sameRuleIn(rule, doc);
      if (!there) {
        return null;
      }
      const { style } = there;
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
        stands: () => there.parentStyleSheet !== null,
      };
    }) ?? words.noRule(headOf(rule).trim(), "the page");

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

  /** A change drawn as a style on the element is: over every rule, for the reach alone, in each document it stands in. */
  const drawInline = (
    reach: Element[],
    marker: string,
    declarations: [string, string][],
    home: Document
  ): Drawn | string => {
    const text = `${markerOf(marker)} { ${declarations.map(([name, value]) => `${name}: ${value} !important;`).join(" ")} }`;
    return (
      inEach(reach, home, marker, (doc, els) => {
        const sheet = ownSheet(doc);
        return marked(els, marker, put(sheet, text, sheet.cssRules.length));
      }) ?? words.noRule(text, "the page")
    );
  };

  /** A class added to the element, drawn where Tailwind writes it: Tailwind's own CSS for it at the end of each document's utilities, its class given to the marker. */
  const drawUtility = (
    reach: Element[],
    marker: string,
    css: string | undefined,
    said: string,
    home: Document
  ): Drawn | string => {
    const ruleCss = css?.replace(PROPERTY_AT_RULE, "").trim();
    if (!ruleCss) {
      return said;
    }
    const [, escaped] = ruleCss.match(CLASS_SELECTOR) ?? [];
    const text = escaped
      ? ruleCss.split(`.${escaped}`).join(markerOf(marker))
      : ruleCss;
    return (
      inEach(reach, home, marker, (doc, els) => {
        const block = utilitiesBlock(doc)?.block;
        return block
          ? marked(els, marker, put(block, text, block.cssRules.length))
          : null;
      }) ?? said
    );
  };

  /** A change drawn directly after the rule that sets it now, in that rule's own list (its layer, its conditions), in each document its reach stands in, its class given to the marker. */
  const drawAfter = (
    won: Candidate,
    reach: Element[],
    marker: string,
    body: string,
    rule: TuneSource["preview"],
    home: Document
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
    return (
      inEach(reach, home, marker, (doc, els) => {
        const there = sameRuleIn(top.rule, doc);
        const list = there ? listOf(there) : null;
        const at = there && list ? placeIn(list, there) : -1;
        return list && at >= 0
          ? marked(els, marker, put(list, `${selector} { ${wrapped} }`, at + 1))
          : null;
      }) ?? words.noRule(won.selector, "the page")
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

  /** What each element of a drawn removal fell back to, by the chosen element's id and the change: a keep's check reads them against the written files. */
  const fellTo = new Map<string, Map<string, Map<Element, string>>>();
  const changeKey = (change: TuneChange): string =>
    `${change.property}|${change.sides.join(",")}|${change.scope}|${change.step}`;

  /**
   * A removal drawn on `reach`: each element given, as its own style, the
   * value it falls back to once the declaration that sets it now is gone
   * ({@link readWithout}), elements that fall back alike under one marker.
   */
  const drawRemoval = (
    one: Chosen,
    part: ChosenPart,
    change: TuneChange,
    marker: string,
    reach: Element[]
  ): Drawn | string => {
    const sides = removedSides(change.step, change.sides);
    const [first] = part.read.links;
    const won = first?.winner ?? null;
    if (!(sides && won) || first?.at !== one.el) {
      return words.removeUnset(change.property);
    }
    const longhands = sides.map((side) => longhandOf(change.property, side));
    const values = readWithout(reach, won, longhands, (doc) =>
      won === "inline" ? null : sameRuleIn(won.rule, doc)
    );
    const fell = fellTo.get(one.id) ?? new Map<string, Map<Element, string>>();
    fell.set(
      changeKey(change),
      new Map([...values].map(([el, read]) => [el, read[0] ?? ""]))
    );
    fellTo.set(one.id, fell);
    const groups = new Map<string, Element[]>();
    for (const [el, read] of values) {
      const key = read.join("\n");
      groups.set(key, [...(groups.get(key) ?? []), el]);
    }
    const made: Drawn[] = [];
    for (const [at, [key, els]] of [...groups].entries()) {
      const read = key.split("\n");
      const sub = `${marker}-${at}`;
      mark(els, sub);
      const drew = drawInline(
        els,
        sub,
        longhands.map((longhand, place): [string, string] => [
          longhand,
          read[place] ?? "",
        ]),
        one.el.ownerDocument
      );
      if (typeof drew === "string") {
        unmark(els, sub);
        for (const each of made) {
          each.remove();
        }
        return drew;
      }
      made.push(drew);
    }
    return together(marker, made);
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
    const home = one.el.ownerDocument;
    if (rule.kind === "in-place") {
      return winner
        ? drawInPlace(winner.rule, marker, picked.declarations, {
            reach,
            home,
          })
        : words.noRule(part.traced.set, "the page");
    }
    mark(reach, marker);
    const drew = drawMarked(
      rule,
      winner,
      { reach, marker, home },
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
    {
      reach,
      marker,
      home,
    }: { home: Document; marker: string; reach: Element[] },
    declarations: [string, string][],
    change: TuneChange,
    manual = false
  ): Drawn | string => {
    if (rule.kind === "inline" || (manual && rule.kind === "utilities")) {
      return drawInline(reach, marker, declarations, home);
    }
    if (rule.kind === "utilities") {
      return drawUtility(
        reach,
        marker,
        rule.css[change.step],
        words.noUtility(change.property, change.step),
        home
      );
    }
    if (!winner) {
      return words.noRule(String(change.step), "the page");
    }
    const important = winner.important ? " !important" : "";
    const body = declarations
      .map(([name, value]) => `${name}: ${value}${important};`)
      .join(" ");
    return drawAfter(winner, reach, marker, body, rule, home);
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
      return isRemoveStep(change.step)
        ? drawRemoval(one, part, change, marker, reach)
        : drawChange(one, part, change, marker, reach);
    } catch (error) {
      unmark(reach, marker);
      // A width document's CSSOM throws its own window's errors.
      return isA(error, "Error") ? error.message : String(error);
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

  /** The part a removal names and what it moves, or why it names none or can't be drawn. */
  const removalFor = (
    one: Chosen,
    change: TuneChange,
    index: Index
  ): { part: ChosenPart; reach: Element[] } | string => {
    const part = one.parts.find(
      (each) =>
        each.read.winner.property === change.property &&
        each.read.winner.sides.length === change.sides.length &&
        each.read.winner.sides.every((side) => change.sides.includes(side))
    );
    if (!part) {
      return words.noElement(one.id);
    }
    const said = part.traced.remove[change.scope];
    return said.removable
      ? { part, reach: removeReachOf(one, part, said.reach, index) }
      : said.refusal.words;
  };

  const planPreviews = (one: Chosen, changes: TuneChange[]): PreviewPlan[] => {
    const index = indexOf(one.traced.root);
    return changes.map((change, at): PreviewPlan => {
      if (isRemoveStep(change.step)) {
        const removal = removalFor(one, change, index);
        return typeof removal === "string"
          ? { at, error: removal, ok: false }
          : { at, change, ok: true, ...removal };
      }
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

  /**
   * Each element of a step's reach, read at rest: what it computes for
   * every longhand of the declaration the step writes in or beside and of
   * the declaration the page found winning (`padding` for a write at
   * `--card-pad`), but those the change was offered for and their logical
   * names, and the variable a write at one is for. Undefined for a step
   * that writes in no declaration.
   */
  const besidesRead = (
    one: Chosen,
    { part, source }: { part: ChosenPart; source: TuneSource },
    change: TuneChange,
    index: Index
  ): Besides | undefined => {
    const declared = planOf(source.plan)?.declared?.name ?? null;
    const reach = reachOf(one, part, source, index).filter((el) =>
      reachedAt(el, source.covers, source.beaten)
    );
    const [first] = reach;
    if (!(declared && first)) {
      return undefined;
    }
    const set = part.read.winner.chain[0]?.set;
    const names = new Set([
      declared,
      ...(set && set.kind !== "default" ? [set.property] : []),
    ]);
    // The page's own CSSOM names a declaration's longhands.
    const scratch = first.ownerDocument.createElement("div").style;
    for (const name of names) {
      scratch.setProperty(name, "initial");
    }
    const longhands = Array.from(scratch).filter(
      (name) => !(name === declared && name.startsWith("--"))
    );
    return reach.flatMap((el) => {
      const key = index.keys.get(el)?.own;
      if (!key) {
        return [];
      }
      const offered = new Set(
        change.sides.flatMap((side) =>
          twinsOf(el, longhandOf(change.property, side))
        )
      );
      const now = styleOf(el);
      return [
        {
          key,
          at: (index.byStamp.get(key) ?? []).indexOf(el),
          values: longhands
            .filter((name) => !offered.has(name))
            .map((name): [string, string] => [
              name,
              besideValue(now, name, change),
            ]),
        },
      ];
    });
  };

  /** Each chosen element's steps' longhands beside them, read at rest just before the panel's changes were drawn: by the element's id, then by the change. */
  const restBesides = new Map<string, Map<string, Besides>>();

  /** The longhands beside each of an element's steps, read at rest: its own drawing off, before its keep writes a file. */
  const readAtRest = (one: Chosen, plans: PreviewPlan[]) => {
    const index = indexOf(one.traced.root);
    const read = new Map<string, Besides>();
    for (const plan of plans) {
      if (!plan.ok || isRemoveStep(plan.change.step)) {
        continue;
      }
      const found = sourceFor(one, plan.change);
      const besides =
        typeof found === "string"
          ? undefined
          : besidesRead(one, found, plan.change, index);
      if (besides) {
        read.set(changeKey(plan.change), besides);
      }
    }
    restBesides.set(one.id, read);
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
    if (!quiet) {
      // A redraw (quiet) follows a sheet's update, which may be a keep's own write: rest is read only as the panel draws.
      readAtRest(one, plans);
    }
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
    declaredKept = new WeakMap();
    invalidateCascade();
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
          const el = isA(node, "Element") ? node : node.parentElement;
          return (
            (isA(el, "HTMLStyleElement") ||
              (isA(el, "HTMLLinkElement") && el.rel === "stylesheet")) &&
            !(OWN_SHEET in el.dataset)
          );
        }
      )
    );
  /**
   * Vite replaces a sheet's text on its module's update (its client's
   * `updateStyle`), in each document that loads it (a design graph's width
   * documents each hold their own): seen as the sheet's node changes under
   * `doc`'s head, before the next frame; and once more after the stage's
   * own work on the same change. A width's document also says each update
   * it applied (`cawco:after-update`, the stage host's `entryModule`).
   */
  const hearSheets = (view: Window) => {
    const doc = view.document;
    new MutationWatch((records) => {
      if (sheetMoved(records)) {
        redraw();
        setTimeout(redraw, 0);
      }
    }).observe(doc.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    view.addEventListener("cawco:after-update", redraw);
  };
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
    // A longhand any change of the keep is for (a field's row gap from a class, its column gap from a rule) is the keep's own on every change of it.
    const keptOn = (el: Element): Set<string> =>
      new Set(
        check.kept.flatMap((change) =>
          (isRemoveStep(change.step)
            ? (removedSides(change.step, change.sides) ?? change.sides)
            : change.sides
          ).flatMap((side) => twinsOf(el, longhandOf(change.property, side)))
        )
      );
    return check.changes.map(
      ({
        beaten,
        besides,
        change,
        covers,
        each,
        expected,
        longhand,
        stamps,
      }) => {
        if (each) {
          // A removal: each element against what it falls back to.
          const reach = each.flatMap((one) => {
            const el = index.byStamp.get(one.key)?.[one.at];
            return el && reachedAt(el, covers, beaten)
              ? [{ el, expected: one.expected }]
              : [];
          });
          const missed = reach.filter(
            (one) => styleOf(one.el).getPropertyValue(longhand) !== one.expected
          ).length;
          return { change, held: missed === 0 && reach.length > 0, missed };
        }
        // Its lines draw at every width; at a width it doesn't reach, an element keeps its own value.
        const reach = stamps
          .flatMap((key) => index.byStamp.get(key) ?? [])
          .filter((el) => reachedAt(el, covers, beaten));
        const missed = reach.filter(
          (el) => styleOf(el).getPropertyValue(longhand) !== expected
        ).length;
        // Every other longhand of the declaration it wrote computes as it did before the keep.
        const moved = [
          ...new Set(
            (besides ?? []).flatMap((one) => {
              const el = index.byStamp.get(one.key)?.[one.at];
              if (!el) {
                return [];
              }
              const now = styleOf(el);
              const kept = keptOn(el);
              return one.values
                .filter(
                  ([name, was]) =>
                    !kept.has(name) &&
                    besideMoved(
                      name,
                      was,
                      besideValue(now, name, change),
                      change
                    )
                )
                .map(([name]) => name);
            })
          ),
        ];
        return {
          change,
          held: missed === 0 && reach.length > 0 && moved.length === 0,
          missed,
          ...(moved.length > 0 ? { moved } : {}),
        };
      }
    );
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

  /** A kept step's check: each element of its reach, at the widths it covers, against the step's value. */
  const keptStep = (
    one: Chosen,
    part: ChosenPart,
    change: TuneChange,
    index: Index
  ): KeptCheck["changes"][number] | null => {
    const said = part.traced.scopes[change.scope];
    const source = said?.writable ? said.sources[change.source] : undefined;
    const step = one.steps
      .get(change.property)
      ?.find((each) => each.token === change.step);
    const rawVal = manualValueOf(change.step);
    const manualVal =
      rawVal === null ? null : validManualValue(change.property, rawVal);
    const expected =
      step?.value ??
      (manualVal ? measureRaw(one.el, change.property, manualVal) : undefined);
    if (!(source && expected)) {
      return null;
    }
    // Elements drawn at widths the change doesn't cover keep their own value.
    const { beaten, covers } = source;
    const reach = reachOf(one, part, source, index).filter((el) =>
      reachedAt(el, covers, beaten)
    );
    // Read at rest as the panel drew it: once the keep is under way, the page may hold its written file already.
    const besides = restBesides.get(one.id)?.get(changeKey(change));
    return {
      beaten,
      ...(besides ? { besides } : {}),
      change,
      covers,
      expected,
      longhand: longhandOf(change.property, change.sides[0] ?? "all"),
      stamps: [
        ...new Set(
          reach
            .map((el) => index.keys.get(el)?.own)
            .filter((key): key is string => typeof key === "string")
        ),
      ],
    };
  };

  /** A kept removal's check: each element of its reach, at the widths it covers, against what it falls back to (as its drawing read it, else read now). */
  const keptRemoval = (
    one: Chosen,
    part: ChosenPart,
    change: TuneChange,
    index: Index,
    drew: Map<Element, string> | undefined
  ): KeptCheck["changes"][number] | null => {
    const said = part.traced.remove[change.scope];
    const sides = removedSides(change.step, change.sides);
    const won = part.read.links[0]?.winner ?? null;
    if (!(said.removable && sides && won)) {
      return null;
    }
    const longhand = longhandOf(change.property, sides[0] ?? "all");
    const reach = removeReachOf(one, part, said.reach, index).filter((el) =>
      reachedAt(el, said.covers, null)
    );
    const read = drew
      ? null
      : readWithout(reach, won, [longhand], (doc) =>
          won === "inline" ? null : sameRuleIn(won.rule, doc)
        );
    const each = reach.flatMap((el) => {
      const key = index.keys.get(el)?.own;
      const expected = drew?.get(el) ?? read?.get(el)?.[0];
      return key && expected !== undefined
        ? [
            {
              key,
              at: (index.byStamp.get(key) ?? []).indexOf(el),
              expected,
            },
          ]
        : [];
    });
    return {
      beaten: null,
      change,
      covers: said.covers,
      each,
      expected: each[0]?.expected ?? "",
      longhand,
      stamps: [...new Set(each.map((entry) => entry.key))],
    };
  };

  /** The written changes' files reaching the page: their drawing let go, then each element read once the update lands. */
  const kept = (id: string, changes: TuneChange[], ask: number) => {
    clearGlide();
    const one = chosen.get(id);
    const known = fellTo.get(id) ?? new Map<string, Map<Element, string>>();
    fellTo.delete(id);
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
      kept: changes,
      changes: changes.flatMap((change) => {
        const part = one.parts.find(
          (each) =>
            each.read.winner.property === change.property &&
            each.read.winner.sides.every((side) => change.sides.includes(side))
        );
        if (isRemoveStep(change.step)) {
          const removal = part
            ? keptRemoval(
                one,
                part,
                change,
                index,
                known.get(changeKey(change))
              )
            : null;
          return removal ? [removal] : [];
        }
        const step = part ? keptStep(one, part, change, index) : null;
        return step ? [step] : [];
      }),
    };
    restBesides.delete(id);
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
    const target = isA(event.target, "Element") ? event.target : null;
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
      (markedId !== null ||
        documents().some((doc) => doc.querySelector("[data-cawco-src]")))
    ) {
      last = null;
      marks.mark(null);
      deps.post(TUNE_SELECTED, { ask: 0, selection: null });
      return;
    }
    choose(ladder, pickRung(ladder, last?.el ?? null, event), 0);
  };

  /* Marks ---------------------------------------------------------------- */

  /** The element marked now: grips name it to the panel. */
  let markedId: string | null = null;
  const marks = tuneMarks(deps.shadow, (action) => {
    if (markedId) {
      deps.post(TUNE_GRIP, { id: markedId, ...action } satisfies TuneGripped);
    }
  });
  // While a click chooses, the element it would choose is edged (Cmd/Ctrl previews direct deepest select).
  let lastHoverTarget: Element | null = null;
  let deepSelect = false;
  const updateHover = (target: Element | null) => {
    const ladder = target && !deps.own(target) ? ladderOf(target) : [];
    const rung = deepSelect ? 0 : meantRung(ladder);
    marks.hover(ladder[rung] ?? null);
  };
  const onMove = (event: PointerEvent) => {
    if (!picking) {
      return;
    }
    const target = isA(event.target, "Element") ? event.target : null;
    const nextDeep = event.metaKey || event.ctrlKey;
    if (target === lastHoverTarget && nextDeep === deepSelect) {
      return;
    }
    lastHoverTarget = target;
    deepSelect = nextDeep;
    updateHover(target);
  };
  const onModifier = (event: KeyboardEvent) => {
    if (!picking || (event.key !== "Meta" && event.key !== "Control")) {
      return;
    }
    const nextDeep = event.metaKey || event.ctrlKey;
    if (nextDeep !== deepSelect) {
      deepSelect = nextDeep;
      updateHover(lastHoverTarget);
    }
  };
  const onBlur = () => {
    if (deepSelect) {
      deepSelect = false;
      if (picking) {
        updateHover(lastHoverTarget);
      }
    }
  };
  const onLeave = () => {
    lastHoverTarget = null;
    marks.hover(null);
  };

  /** What is kept of document `doc`'s elements let go as it goes, since one element kept keeps its whole document: a chosen one stays by its line and place, which find it again in the document that comes (`reselect`). */
  const letGoOf = (doc: Document) => {
    for (const [id, one] of chosen) {
      if (one.el.ownerDocument === doc) {
        const el = document.createElement(one.el.localName);
        chosen.set(id, { ...one, el, ladder: [], parts: [], rung: 0 });
        drawn.delete(id);
        fellTo.delete(id);
      }
    }
    if (last?.el.ownerDocument === doc) {
      last = null;
    }
    if (lastHoverTarget?.ownerDocument === doc) {
      lastHoverTarget = null;
    }
  };

  /** The documents heard: each once, a frame's new document as it loads. */
  const heardDocs = new WeakSet<Document>();
  /**
   * The person heard in `view`: this window, and each same-origin frame's
   * (page.ts hands every one as it comes, frames.ts `watchFrames`), whose
   * presses, pointer and keys never reach this window's listeners: on a
   * design graph every width's stories draw in a frame of their own. Its
   * sheets' updates are heard there too, and the marks hear it.
   */
  const hear = (view: Window) => {
    const doc = view.document;
    if (heardDocs.has(doc)) {
      return;
    }
    heardDocs.add(doc);
    for (const type of ["pointerdown", "mousedown", "click"] as const) {
      view.addEventListener(type, onPress as EventListener, { capture: true });
    }
    view.addEventListener("pointermove", onMove as EventListener, {
      capture: true,
      passive: true,
    });
    for (const type of ["keydown", "keyup"] as const) {
      view.addEventListener(type, onModifier as EventListener, {
        capture: true,
        passive: true,
      });
    }
    view.addEventListener("blur", onBlur);
    doc.documentElement.addEventListener("pointerleave", onLeave);
    hearSheets(view);
    marks.hear(view);
    whenGone(view, () => letGoOf(doc));
  };
  hear(window);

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
    hear,
    /** A click on the page chooses an element, or presses it again. */
    pick: (on: boolean) => {
      picking = on;
      if (!on) {
        lastHoverTarget = null;
        deepSelect = false;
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
