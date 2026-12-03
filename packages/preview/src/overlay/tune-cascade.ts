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
  if (node instanceof HTMLElement) {
    return (
      node.dataset.viteDevId ??
      (node instanceof HTMLLinkElement ? node.href : null) ??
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
  sheet.ownerNode instanceof HTMLElement &&
  "cawcoTuneSheet" in sheet.ownerNode.dataset;

/** Whether a rule is a style rule's nested declarations (its bare declarations after a nested rule): read by its kind's name, so an engine without the kind meets none. */
const isNestedDeclarations = (rule: CSSRule): rule is CSSNestedDeclarations =>
  rule.constructor.name === "CSSNestedDeclarations";

/** Whether a rule is a kind whose rules never set an element's value as it stands: a starting style applies only to its first. */
const isStartingStyle = (rule: CSSRule): boolean =>
  rule.constructor.name === "CSSStartingStyleRule";

/** Where a walk of the sheets stands: the sheet, the selector its rules nest in, whether an `@scope` reaches the element, the group rules and nesting round it, and the outermost style rule it is inside. */
interface Where {
  conditions: string[];
  nested: string[];
  parent: string | null;
  path: string[];
  scoped: boolean;
  sheet: CSSStyleSheet;
  top: { container: RuleList; index: number; rule: CSSStyleRule } | null;
}

/** A walk of every sheet for the rules that match one element and declare one of some names. */
class CascadeWalk {
  readonly candidates: Candidate[] = [];
  readonly unread: string[] = [];
  private readonly el: Element;
  private readonly names: readonly string[];

  constructor(el: Element, names: readonly string[]) {
    this.el = el;
    this.names = names;
  }

  /** Each rule of a list, by its kind. */
  visit(container: RuleList, at: Where): void {
    const rules = container.cssRules;
    for (let index = 0; index < rules.length; index += 1) {
      const rule = rules[index];
      if (!rule || isStartingStyle(rule)) {
        continue;
      }
      if (isNestedDeclarations(rule)) {
        this.nestedDeclarations(rule, container, index, at);
      } else if (rule instanceof CSSStyleRule) {
        this.styleRule(rule, container, index, at);
      } else if (rule instanceof CSSImportRule) {
        this.imported(rule, at);
      } else if (rule instanceof CSSGroupingRule) {
        this.group(rule, at);
      }
    }
  }

  /** A candidate of a block that declares one of the names, as the cascade orders it. */
  private candidate(
    style: CSSStyleDeclaration,
    hit: string,
    rest: Omit<Candidate, "declared" | "value" | "important">
  ): Candidate {
    const declared = writtenName(style, hit);
    return {
      ...rest,
      declared,
      value: style.getPropertyValue(declared),
      important: style.getPropertyPriority(hit) === "important",
    };
  }

  /** A style rule's bare declarations after a nested rule: its rule's selector's, in its list. */
  private nestedDeclarations(
    rule: CSSNestedDeclarations,
    container: RuleList,
    index: number,
    at: Where
  ): void {
    const hit = lastDeclared(rule.style, this.names);
    if (!(
      hit &&
      at.parent &&
      at.scoped &&
      at.top &&
      safeMatch(this.el, at.parent)
    )) {
      return;
    }
    this.candidates.push(
      this.candidate(rule.style, hit, {
        conditions: at.conditions,
        container,
        index,
        kind: "nested",
        nested: at.nested.slice(0, -1),
        rule,
        selector: at.nested.at(-1) ?? at.parent,
        whole: at.parent,
        sheet: sheetName(at.sheet),
        top: { ...at.top, path: at.path },
      })
    );
  }

  /** A style rule: a candidate where it matches and declares, then its nested rules under its selector. */
  private styleRule(
    rule: CSSStyleRule,
    container: RuleList,
    index: number,
    at: Where
  ): void {
    const whole = composed(rule.selectorText, at.parent);
    const top = at.top ?? { container, index, rule };
    const path = at.top ? [...at.path, rule.selectorText] : [];
    const hit = lastDeclared(rule.style, this.names);
    if (hit && at.scoped && safeMatch(this.el, whole)) {
      this.candidates.push(
        this.candidate(rule.style, hit, {
          conditions: at.conditions,
          container,
          index,
          kind: "style",
          nested: at.nested,
          rule,
          selector: rule.selectorText,
          whole,
          sheet: sheetName(at.sheet),
          top: { ...top, path },
        })
      );
    }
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

  /** An imported sheet, read where it is imported; one of another origin is said unread. */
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

  /** A group rule (`@media`, `@layer`, `@container`, `@supports`, `@scope`): its rules under its condition; an `@scope` that doesn't reach the element reaches none of them. */
  private group(rule: CSSGroupingRule, at: Where): void {
    const prelude = preludeOf(rule);
    const scope =
      typeof CSSScopeRule !== "undefined" && rule instanceof CSSScopeRule
        ? inScope(this.el, rule)
        : true;
    this.visit(rule, {
      ...at,
      scoped: at.scoped && scope,
      conditions: [...at.conditions, prelude],
      path: at.top ? [...at.path, prelude] : at.path,
    });
  }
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
  const walk = new CascadeWalk(el, names);
  for (const sheet of sheetsOf(el)) {
    if (own(sheet)) {
      continue;
    }
    try {
      walk.visit(sheet, {
        sheet,
        parent: null,
        scoped: true,
        conditions: [],
        nested: [],
        top: null,
        path: [],
      });
    } catch {
      walk.unread.push(sheet.href ?? "a sheet");
    }
  }
  return { candidates: walk.candidates, unread: walk.unread };
}

/**
 * The candidate that wins `el`'s value among `candidates`, by the cascade
 * itself: a probe beside each in its own list (inside a style rule with
 * nested rules, first in its list: condition 2), read off the element, then
 * taken out. The element's inline style wins over every rule but an
 * `!important` one.
 */
export function winnerOf(
  el: Element,
  names: readonly string[],
  candidates: Candidate[]
): Won {
  const undo: [RuleList | CSSStyleRule, number][] = [];
  for (let at = candidates.length - 1; at >= 0; at -= 1) {
    const one = candidates[at];
    if (!one) {
      continue;
    }
    const declaration = `${PROBE}: ${at + 1}${one.important ? " !important" : ""}`;
    try {
      if (one.kind === "nested") {
        one.container.insertRule(declaration, one.index + 1);
        undo.push([one.container, one.index + 1]);
      } else if (
        one.rule instanceof CSSStyleRule &&
        one.rule.cssRules.length > 0
      ) {
        one.rule.insertRule(declaration, 0);
        undo.push([one.rule, 0]);
      } else {
        one.container.insertRule(
          `${(one.rule as CSSStyleRule).selectorText} { ${declaration} }`,
          one.index + 1
        );
        undo.push([one.container, one.index + 1]);
      }
    } catch {
      // An engine that takes no probe here: the candidate can't win by it.
    }
  }
  const raw = getComputedStyle(el).getPropertyValue(PROBE).trim();
  for (const [list, index] of undo.reverse()) {
    try {
      list.deleteRule(index);
    } catch {
      // Already gone with its sheet.
    }
  }
  // The deletions ran in reverse of the insertions, each index still standing.
  const n = Number.parseInt(raw, 10);
  const won = Number.isFinite(n) && n > 0 ? (candidates[n - 1] ?? null) : null;
  if (won?.important) {
    return { candidates, winner: won };
  }
  if (inlineOf(el, names)) {
    return { candidates, winner: "inline" };
  }
  return { candidates, winner: won };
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
  const logical = logicalSides(getComputedStyle(el));
  if (box) {
    return [longhand, `${box[1]}-${logical[box[2] ?? ""] ?? ""}`];
  }
  return [
    longhand,
    logicalCorner(logical, corner?.[1] ?? "", corner?.[2] ?? ""),
  ];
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
        won.top.rule.selectorText.includes(`.${CSS.escape(one)}`) ||
        won.selector.includes(`.${CSS.escape(one)}`)
    ),
  };
}

const SIZE_QUERY = /^@(?:media|container)\b/u;
const WIDTH_WORD = /\bwidth\b/u;

/** Whether a condition is about width: a media or container query on the viewport's or a container's width. */
export const widthCondition = (condition: string): boolean =>
  SIZE_QUERY.test(condition) && WIDTH_WORD.test(condition);
