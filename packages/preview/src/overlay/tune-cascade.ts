/**
 * Which declaration gives an element a value, asked of the browser's own
 * cascade (click-to-tune-mechanics.md §2, proven in tsk-618's browser run,
 * assets 9233313e/tune-probe): every style rule that matches the element
 * and declares the property, by any name that reaches it, gets a probe
 * declaration beside it in its own parent (its layer, its conditions, its
 * nesting), the number of that candidate as its value, `!important` where
 * the candidate's is; the element's computed probe is the winner's number.
 * Nothing of the cascade is reimplemented: no specificity, no layer order,
 * no container query is evaluated here.
 *
 * The proof's four conditions bind it:
 * 1. The probe property is never registered: registered as `<integer>`,
 *    WebKit starts a transition on `transition: all` elements and the
 *    read returns 0.
 * 2. For a style rule with nested children, the probe goes inside that
 *    rule's own list, first; a sibling after it picked the wrong winner in
 *    all three engines.
 * 3. Logical names (`padding-inline-start`) are mapped to physical sides
 *    from the element's computed direction and writing mode.
 * 4. A preview rule is lost on every Vite CSS update and put back on it
 *    (tune.ts).
 */

import { isA, styleOf } from "@cawco/core/realm";
import type { TuneDeclared } from "@cawco/core/stage-tune";

/** The probe: an unregistered custom property (condition 1). */
const PROBE = "--cawco-tune-probe";

/** A list a rule stands in: a sheet, a group rule, or a style rule with nested rules. */
export type RuleList = CSSStyleSheet | CSSGroupingRule;

/** A rule whose block declares: a style rule, or a style rule's nested declarations. */
export type Declaring = CSSStyleRule | CSSNestedDeclarations;

/** One rule that matches the element and declares the property. */
export interface Candidate {
  /** Its group rules, outermost first, as written (`@layer utilities`). */
  conditions: string[];
  container: RuleList;
  /** The name it is declared under, as written (`padding-inline`). */
  declared: string;
  important: boolean;
  index: number;
  kind: "style" | "nested";
  /** The selectors of the style rules it is nested in, outermost first. */
  nested: string[];
  rule: Declaring;
  /** Its own selector (a nested declarations' rule's). */
  selector: string;
  /** Its sheet's file: Vite's `data-vite-dev-id`, else its link's address; null for a sheet with neither. */
  sheet: string | null;
  /** The outermost style rule it stands in, where a preview of it goes after: that rule, its list and place, and the selectors and conditions from it to the declaration. */
  top: {
    container: RuleList;
    index: number;
    path: string[];
    rule: CSSStyleRule;
  };
  /** Its value as declared. */
  value: string;
  /** Its selector made whole through the rules it nests in: what matches the elements it sets. */
  whole: string;
}

/** What the cascade answered for one longhand of one element. */
export interface Won {
  candidates: Candidate[];
  /** The candidate that wins, or the element's inline style, or nothing. */
  winner: Candidate | "inline" | null;
}

/** An element's inline value of one of `names`: its declared name and value. */
const inlineOf = (
  el: Element,
  names: readonly string[]
): { declared: string; value: string } | null => {
  const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
  const hit = style ? lastDeclared(style, names) : null;
  return hit && style
    ? {
        declared: writtenName(style, hit),
        value: style.getPropertyValue(writtenName(style, hit)),
      }
    : null;
};

/** The last of `names` a block declares (the cascade inside a block: the later wins). */
function lastDeclared(
  style: CSSStyleDeclaration,
  names: readonly string[]
): string | null {
  let hit: string | null = null;
  for (let at = 0; at < style.length; at += 1) {
    const name = style.item(at);
    if (names.includes(name)) {
      hit = name;
    }
  }
  return hit;
}

/**
 * The shorthands each longhand stands in, widest first: the CSSOM lists a
 * block's longhands only, and the name a declaration was written under is
 * the widest that serializes from the block (`padding` where all four
 * sides are set together).
 */
const SHORTHANDS: Record<string, string[]> = {
  "padding-top": ["padding", "padding-block"],
  "padding-bottom": ["padding", "padding-block"],
  "padding-left": ["padding", "padding-inline"],
  "padding-right": ["padding", "padding-inline"],
  "padding-block-start": ["padding", "padding-block"],
  "padding-block-end": ["padding", "padding-block"],
  "padding-inline-start": ["padding", "padding-inline"],
  "padding-inline-end": ["padding", "padding-inline"],
  "margin-top": ["margin", "margin-block"],
  "margin-bottom": ["margin", "margin-block"],
  "margin-left": ["margin", "margin-inline"],
  "margin-right": ["margin", "margin-inline"],
  "margin-block-start": ["margin", "margin-block"],
  "margin-block-end": ["margin", "margin-block"],
  "margin-inline-start": ["margin", "margin-inline"],
  "margin-inline-end": ["margin", "margin-inline"],
  "row-gap": ["gap"],
  "column-gap": ["gap"],
  "border-top-left-radius": ["border-radius"],
  "border-top-right-radius": ["border-radius"],
  "border-bottom-right-radius": ["border-radius"],
  "border-bottom-left-radius": ["border-radius"],
  "border-start-start-radius": ["border-radius"],
  "border-start-end-radius": ["border-radius"],
  "border-end-start-radius": ["border-radius"],
  "border-end-end-radius": ["border-radius"],
  "font-size": ["font"],
  "background-color": ["background"],
  "border-top-width": ["border", "border-width", "border-top"],
  "border-right-width": ["border", "border-width", "border-right"],
  "border-bottom-width": ["border", "border-width", "border-bottom"],
  "border-left-width": ["border", "border-width", "border-left"],
  "border-top-color": ["border", "border-color", "border-top"],
  "border-right-color": ["border", "border-color", "border-right"],
  "border-bottom-color": ["border", "border-color", "border-bottom"],
  "border-left-color": ["border", "border-color", "border-left"],
  "outline-width": ["outline"],
  "outline-color": ["outline"],
};

/** The name a longhand of a block was written under: the widest shorthand of it the block serializes. */
const writtenName = (style: CSSStyleDeclaration, longhand: string): string =>
  (SHORTHANDS[longhand] ?? []).find(
    (one) => style.getPropertyValue(one) !== ""
  ) ?? longhand;

/** A sheet's file: Vite's dev id on its `<style>`, a link's address, else none. */
const sheetName = (sheet: CSSStyleSheet): string | null => {
  const node = sheet.ownerNode;
  if (isA(node, "HTMLElement")) {
    return (
      node.dataset.viteDevId ??
      (isA(node, "HTMLLinkElement") ? node.href : null) ??
      null
    );
  }
  return sheet.href;
};

const safeMatch = (el: Element, selector: string): boolean => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};

/** Whether `el` is in an `@scope` rule's reach: under its root, not under its limit. */
function inScope(el: Element, rule: CSSScopeRule): boolean {
  try {
    const root = rule.start
      ? el.closest(rule.start)
      : el.ownerDocument.documentElement;
    if (!root) {
      return false;
    }
    if (rule.end) {
      for (
        let at: Element | null = el;
        at && at !== root.parentElement;
        at = at.parentElement
      ) {
        if (at.matches(rule.end)) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** A group rule as written: its prelude (`@media (width >= 900px)`). */
const preludeOf = (rule: CSSRule): string =>
  (rule.cssText.split("{")[0] ?? "").trim();

/** A nested rule's selector made whole: `&` stands for its parent's, a bare one is a descendant of it. */
const composed = (selector: string, parent: string | null): string => {
  if (!parent) {
    return selector;
  }
  return selector.includes("&")
    ? selector.split("&").join(`:is(${parent})`)
    : `:is(${parent}) ${selector}`;
};

/** The sheets the cascade reads for `el`: its document's, adopted ones too. */
const sheetsOf = (el: Element): CSSStyleSheet[] => {
  const doc = el.ownerDocument;
  return [...doc.styleSheets, ...doc.adoptedStyleSheets];
};

/** Whether a sheet is the tuner's own (its previews): never a candidate. */
const own = (sheet: CSSStyleSheet): boolean =>
  isA(sheet.ownerNode, "HTMLElement") &&
  "cawcoTuneSheet" in sheet.ownerNode.dataset;

/** Whether a rule is a style rule's nested declarations (its bare declarations after a nested rule): read by its kind's name, so an engine without the kind meets none. */
const isNestedDeclarations = (rule: CSSRule): rule is CSSNestedDeclarations =>
  rule.constructor.name === "CSSNestedDeclarations";

/** Whether a rule is a kind whose rules never set an element's value as it stands: a starting style applies only to its first. */
const isStartingStyle = (rule: CSSRule): boolean =>
  rule.constructor.name === "CSSStartingStyleRule";

/** Where a walk of the sheets stands: the sheet, the selector its rules nest in, active `@scope` rules, the group rules and nesting round it, and the outermost style rule it is inside. */
interface Where {
  conditions: string[];
  nested: string[];
  parent: string | null;
  path: string[];
  scopes: CSSScopeRule[];
  sheet: CSSStyleSheet;
  top: { container: RuleList; index: number; rule: CSSStyleRule } | null;
}

/** One indexed rule in document order, precomputed once per stylesheet version. */
interface IndexedRule {
  conditions: string[];
  container: RuleList;
  index: number;
  kind: "style" | "nested";
  nested: string[];
  order: number;
  rule: Declaring;
  scopes: CSSScopeRule[];
  selector: string;
  sheet: string | null;
  top: {
    container: RuleList;
    index: number;
    path: string[];
    rule: CSSStyleRule;
  };
  whole: string;
}

/** Per-document property-to-rules index built once until stylesheets change. */
interface SheetIndex {
  byProperty: Map<string, IndexedRule[]>;
  sheetCount: number;
  unread: string[];
}

/** Each document's rule index, read once per sheets' change. */
let sheetCache = new WeakMap<Document, SheetIndex>();

/** Drops every document's cached rule index after a stylesheet mutation or Vite CSS update: a width's document updates as the page does. */
export function invalidateCascade(): void {
  sheetCache = new WeakMap();
}

/** Builds a property-keyed index of every non-Tune CSS rule in `doc` in one pass. */
class IndexWalk {
  readonly byProperty = new Map<string, IndexedRule[]>();
  readonly unread: string[] = [];
  private order = 0;

  visit(container: RuleList, at: Where): void {
    const rules = container.cssRules;
    for (let index = 0; index < rules.length; index += 1) {
      const rule = rules[index];
      if (!rule || isStartingStyle(rule)) {
        continue;
      }
      if (isNestedDeclarations(rule)) {
        this.indexNested(rule, container, index, at);
      } else if (isA(rule, "CSSStyleRule")) {
        this.indexStyle(rule, container, index, at);
      } else if (isA(rule, "CSSImportRule")) {
        this.imported(rule, at);
      } else if (isA(rule, "CSSGroupingRule")) {
        this.group(rule, at);
      }
    }
  }

  private record(style: CSSStyleDeclaration, entry: IndexedRule): void {
    const { length } = style;
    if (length === 0) {
      return;
    }
    for (let at = 0; at < length; at += 1) {
      const prop = style.item(at);
      let bucket = this.byProperty.get(prop);
      if (!bucket) {
        bucket = [];
        this.byProperty.set(prop, bucket);
      }
      if (bucket.at(-1) !== entry) {
        bucket.push(entry);
      }
    }
  }

  private indexNested(
    rule: CSSNestedDeclarations,
    container: RuleList,
    index: number,
    at: Where
  ): void {
    if (!(at.parent && at.top)) {
      return;
    }
    this.order += 1;
    this.record(rule.style, {
      conditions: at.conditions,
      container,
      index,
      kind: "nested",
      nested: at.nested.slice(0, -1),
      order: this.order,
      rule,
      scopes: at.scopes,
      selector: at.nested.at(-1) ?? at.parent,
      sheet: sheetName(at.sheet),
      top: { ...at.top, path: at.path },
      whole: at.parent,
    });
  }

  private indexStyle(
    rule: CSSStyleRule,
    container: RuleList,
    index: number,
    at: Where
  ): void {
    const whole = composed(rule.selectorText, at.parent);
    const top = at.top ?? { container, index, rule };
    const path = at.top ? [...at.path, rule.selectorText] : [];
    this.order += 1;
    this.record(rule.style, {
      conditions: at.conditions,
      container,
      index,
      kind: "style",
      nested: at.nested,
      order: this.order,
      rule,
      scopes: at.scopes,
      selector: rule.selectorText,
      sheet: sheetName(at.sheet),
      top: { ...top, path },
      whole,
    });
    if (rule.cssRules.length > 0) {
      this.visit(rule, {
        ...at,
        parent: whole,
        nested: [...at.nested, rule.selectorText],
        top,
        path,
      });
    }
  }

  private imported(rule: CSSImportRule, at: Where): void {
    const sheet = rule.styleSheet;
    if (!sheet) {
      return;
    }
    try {
      this.visit(sheet, { ...at, sheet });
    } catch {
      this.unread.push(rule.href);
    }
  }

  private group(rule: CSSGroupingRule, at: Where): void {
    const prelude = preludeOf(rule);
    const scopes = isA(rule, "CSSScopeRule") ? [...at.scopes, rule] : at.scopes;
    this.visit(rule, {
      ...at,
      scopes,
      conditions: [...at.conditions, prelude],
      path: at.top ? [...at.path, prelude] : at.path,
    });
  }
}

function indexFor(el: Element): SheetIndex {
  const doc = el.ownerDocument;
  const sheets = sheetsOf(el);
  const cached = sheetCache.get(doc);
  if (cached && cached.sheetCount === sheets.length) {
    return cached;
  }
  const walk = new IndexWalk();
  for (const sheet of sheets) {
    if (own(sheet)) {
      continue;
    }
    try {
      walk.visit(sheet, {
        sheet,
        parent: null,
        scopes: [],
        conditions: [],
        nested: [],
        top: null,
        path: [],
      });
    } catch {
      walk.unread.push(sheet.href ?? "a sheet");
    }
  }
  const built: SheetIndex = {
    byProperty: walk.byProperty,
    sheetCount: sheets.length,
    unread: walk.unread,
  };
  sheetCache.set(doc, built);
  return built;
}

/** Collects deduplicated indexed rules declaring any of `names` in document order. */
function rulesForNames(
  index: SheetIndex,
  names: readonly string[]
): IndexedRule[] {
  if (names.length === 1) {
    return index.byProperty.get(names[0] ?? "") ?? [];
  }
  const seen = new Set<IndexedRule>();
  const entries: IndexedRule[] = [];
  for (const name of names) {
    const bucket = index.byProperty.get(name);
    if (!bucket) {
      continue;
    }
    for (const entry of bucket) {
      if (!seen.has(entry)) {
        seen.add(entry);
        entries.push(entry);
      }
    }
  }
  if (entries.length > 1) {
    entries.sort((a, b) => a.order - b.order);
  }
  return entries;
}

/** Builds a Candidate from an indexed rule if it matches `el` and its `@scope` rules. */
function candidateForEntry(
  el: Element,
  entry: IndexedRule,
  names: readonly string[]
): Candidate | null {
  const scoped =
    entry.scopes.length === 0 ||
    entry.scopes.every((scope) => inScope(el, scope));
  if (!(scoped && safeMatch(el, entry.whole))) {
    return null;
  }
  const { style } = entry.rule;
  const hit =
    names.length === 1 ? (names[0] ?? null) : lastDeclared(style, names);
  if (!hit) {
    return null;
  }
  const declared = writtenName(style, hit);
  return {
    conditions: entry.conditions,
    container: entry.container,
    declared,
    important: style.getPropertyPriority(hit) === "important",
    index: entry.index,
    kind: entry.kind,
    nested: entry.nested,
    rule: entry.rule,
    selector: entry.selector,
    sheet: entry.sheet,
    top: entry.top,
    value: style.getPropertyValue(declared),
    whole: entry.whole,
  };
}

/**
 * Every rule that matches `el` and declares one of `names` (a longhand and
 * the logical longhands that reach it), in document order; and the sheets
 * whose rules can't be read (another origin's).
 */
export function candidatesOf(
  el: Element,
  names: readonly string[]
): { candidates: Candidate[]; unread: string[] } {
  const index = indexFor(el);
  const candidates: Candidate[] = [];
  for (const entry of rulesForNames(index, names)) {
    const candidate = candidateForEntry(el, entry, names);
    if (candidate) {
      candidates.push(candidate);
    }
  }
  return { candidates, unread: index.unread };
}

/** One query resolved in a batched cascade probe. */
export interface WinnerQuery {
  candidates: Candidate[];
  el: Element;
  names: readonly string[];
}

interface ProbeInsert {
  insertAt: number;
  list: RuleList | CSSStyleRule;
  listId: number;
  order: number;
  text: string;
}

const listIds = new WeakMap<object, number>();
let nextListId = 0;
const listIdOf = (list: object): number => {
  let id = listIds.get(list);
  if (id === undefined) {
    nextListId += 1;
    id = nextListId;
    listIds.set(list, id);
  }
  return id;
};

/** Builds one CSSOM probe insertion for candidate `one` of query `probe`. */
function probeInsertFor(
  one: Candidate,
  probe: string,
  at: number,
  order: number
): ProbeInsert {
  const declaration = `${probe}: ${at + 1}${one.important ? " !important" : ""}`;
  if (one.kind === "nested") {
    return {
      list: one.container,
      listId: listIdOf(one.container),
      insertAt: one.index + 1,
      order,
      text: declaration,
    };
  }
  if (isA(one.rule, "CSSStyleRule") && one.rule.cssRules.length > 0) {
    return {
      list: one.rule,
      listId: listIdOf(one.rule),
      insertAt: 0,
      order,
      text: declaration,
    };
  }
  return {
    list: one.container,
    listId: listIdOf(one.container),
    insertAt: one.index + 1,
    order,
    text: `${(one.rule as CSSStyleRule).selectorText} { ${declaration} }`,
  };
}

/** Collects and sorts all probe insertions for a batch of queries. */
function buildProbeInserts(queries: readonly WinnerQuery[]): ProbeInsert[] {
  const inserts: ProbeInsert[] = [];
  let order = 0;
  for (let q = 0; q < queries.length; q += 1) {
    const query = queries[q];
    if (!query || query.candidates.length === 0) {
      continue;
    }
    const probe = `${PROBE}-${q}`;
    for (let at = 0; at < query.candidates.length; at += 1) {
      const one = query.candidates[at];
      if (!one) {
        continue;
      }
      order += 1;
      inserts.push(probeInsertFor(one, probe, at, order));
    }
  }
  // Insert highest rule index first per list so lower indices in the same list never shift.
  inserts.sort(
    (a, b) =>
      a.listId - b.listId || b.insertAt - a.insertAt || b.order - a.order
  );
  return inserts;
}

/** Applies probe insertions and returns the undo stack. */
function applyProbes(
  inserts: readonly ProbeInsert[]
): [RuleList | CSSStyleRule, number][] {
  const undo: [RuleList | CSSStyleRule, number][] = [];
  for (const item of inserts) {
    try {
      item.list.insertRule(item.text, item.insertAt);
      undo.push([item.list, item.insertAt]);
    } catch {
      // An engine that takes no probe here: the candidate can't win by it.
    }
  }
  return undo;
}

/** Removes applied probes in reverse order to restore every sheet identically. */
function removeProbes(undo: [RuleList | CSSStyleRule, number][]): void {
  for (let i = undo.length - 1; i >= 0; i -= 1) {
    const entry = undo[i];
    if (!entry) {
      continue;
    }
    try {
      entry[0].deleteRule(entry[1]);
    } catch {
      // Already gone with its sheet.
    }
  }
}

/**
 * Resolves a batch of `(el, names, candidates)` queries in ONE single CSSOM
 * probe pass and ONE style recalculation per distinct element, restoring all
 * sheets identically in reverse order.
 */
export function winnersBatch(queries: readonly WinnerQuery[]): Won[] {
  const undo = applyProbes(buildProbeInserts(queries));
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleFor = (el: Element): CSSStyleDeclaration => {
    let style = styles.get(el);
    if (!style) {
      style = styleOf(el);
      styles.set(el, style);
    }
    return style;
  };
  const raws = queries.map((query, q) =>
    query.candidates.length > 0
      ? styleFor(query.el).getPropertyValue(`${PROBE}-${q}`).trim()
      : ""
  );
  removeProbes(undo);
  return queries.map((query, q) => {
    const n = Number.parseInt(raws[q] ?? "", 10);
    const won =
      Number.isFinite(n) && n > 0 ? (query.candidates[n - 1] ?? null) : null;
    if (won?.important) {
      return { candidates: query.candidates, winner: won };
    }
    if (inlineOf(query.el, query.names)) {
      return { candidates: query.candidates, winner: "inline" };
    }
    return { candidates: query.candidates, winner: won };
  });
}

/**
 * What would give each query's element its names were `won` gone: the
 * candidate or inline style that wins then, by the same probe (`won`'s own
 * rule left out of it), or nothing; every query in one probe pass.
 */
export function runnersUp(
  queries: readonly {
    el: Element;
    names: readonly string[];
    won: Candidate | "inline";
  }[]
): (Candidate | "inline" | null)[] {
  const asked = queries.map(({ el, names, won }) => ({
    el,
    names,
    candidates: candidatesOf(el, names).candidates.filter(
      (one) => won === "inline" || one.rule !== won.rule
    ),
  }));
  const undo = applyProbes(buildProbeInserts(asked));
  const raws = asked.map((query, q) =>
    query.candidates.length > 0
      ? styleOf(query.el).getPropertyValue(`${PROBE}-${q}`).trim()
      : ""
  );
  removeProbes(undo);
  return asked.map((query, q) => {
    const n = Number.parseInt(raws[q] ?? "", 10);
    const next =
      Number.isFinite(n) && n > 0 ? (query.candidates[n - 1] ?? null) : null;
    const { won } = queries[q] ?? { won: "inline" };
    return won !== "inline" &&
      !next?.important &&
      inlineOf(query.el, query.names)
      ? "inline"
      : next;
  });
}

/** The opposite of each physical side. */
const OPPOSITE: Record<string, string> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

/** Each physical side's logical name for an element's writing mode and direction (`left` is `inline-start` across, left to right). */
function logicalSides(style: CSSStyleDeclaration): Record<string, string> {
  const across = style.writingMode.startsWith("horizontal");
  const rtl = style.direction === "rtl";
  const leftward = style.writingMode.includes("lr");
  const inlineStarts = across ? ["left", "right"] : ["top", "bottom"];
  const inlineStart = inlineStarts[rtl ? 1 : 0] ?? "left";
  const blockStarts = across ? ["top", "top"] : ["right", "left"];
  const blockStart = blockStarts[leftward ? 1 : 0] ?? "top";
  return {
    [inlineStart]: "inline-start",
    [OPPOSITE[inlineStart] ?? "right"]: "inline-end",
    [blockStart]: "block-start",
    [OPPOSITE[blockStart] ?? "bottom"]: "block-end",
  };
}

const BOX_LONGHAND = /^(padding|margin)-(top|right|bottom|left)$/u;
const CORNER_LONGHAND = /^border-(top|bottom)-(left|right)-radius$/u;

/** A physical corner's logical longhand: its block side's start or end, then its inline side's. */
function logicalCorner(
  logical: Record<string, string>,
  a: string,
  b: string
): string {
  const sides = [logical[a] ?? "", logical[b] ?? ""];
  const block = sides.find((one) => one.startsWith("block")) ?? "";
  const inline = sides.find((one) => one.startsWith("inline")) ?? "";
  const end = (one: string) => (one.endsWith("start") ? "start" : "end");
  return `border-${end(block)}-${end(inline)}-radius`;
}

/** The names that reach a physical longhand of `el`: itself, and the logical longhand that is it in `el`'s writing mode and direction (condition 3). */
export function namesOf(el: Element, longhand: string): string[] {
  const box = BOX_LONGHAND.exec(longhand);
  const corner = CORNER_LONGHAND.exec(longhand);
  if (!(box || corner)) {
    return [longhand];
  }
  const logical = logicalSides(styleOf(el));
  if (box) {
    return [longhand, `${box[1]}-${logical[box[2] ?? ""] ?? ""}`];
  }
  return [
    longhand,
    logicalCorner(logical, corner?.[1] ?? "", corner?.[2] ?? ""),
  ];
}

const SELECTOR_BOUNDARY = /[\s,.:[>+~){#]/u;

/** Whether `selector` contains class token `.${name}` at a token boundary (so `.text-tx` does not match `.text-tx-2`). */
export function selectorHasClass(selector: string, name: string): boolean {
  const token = `.${CSS.escape(name)}`;
  let from = 0;
  for (;;) {
    const at = selector.indexOf(token, from);
    if (at === -1) {
      return false;
    }
    const next = selector[at + token.length];
    if (next === undefined || SELECTOR_BOUNDARY.test(next)) {
      return true;
    }
    from = at + token.length;
  }
}

/** A candidate, or the inline style, as the host reads a declaration (core stage-tune `TuneDeclared`). */
export function declaredOf(
  el: Element,
  names: readonly string[],
  won: Candidate | "inline" | null
): TuneDeclared {
  if (won === "inline") {
    const inline = inlineOf(el, names);
    return {
      kind: "inline",
      property: inline?.declared ?? names[0] ?? "",
      text: inline?.value ?? "",
    };
  }
  if (!won) {
    return { kind: "default" };
  }
  return {
    kind: "rule",
    sheet: won.sheet,
    selector: won.selector,
    nested: won.nested,
    conditions: won.conditions,
    property: won.declared,
    text: won.value,
    important: won.important,
    classes: [...el.classList].filter(
      (one) =>
        selectorHasClass(won.top.rule.selectorText, one) ||
        selectorHasClass(won.selector, one)
    ),
  };
}

const SIZE_QUERY = /^@(?:media|container)\b/u;
const WIDTH_WORD = /\bwidth\b/u;

/** Whether a condition is about width: a media or container query on the viewport's or a container's width. */
export const widthCondition = (condition: string): boolean =>
  SIZE_QUERY.test(condition) && WIDTH_WORD.test(condition);
