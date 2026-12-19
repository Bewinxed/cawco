/**
 * Which declaration gives an element a value, asked of the browser's own
 * cascade without changing a stylesheet on a pick (Tune plan v3 §3.2, the
 * probe sheet; proven right or `unseen` on 110 cases in three engines, K1).
 *
 * For each version of a document's (or a shadow root's) stylesheets, one
 * walk of its sheets builds the rule index and a probe sheet together: for
 * every page rule that declares a tracked name, one probe rule in its own
 * copy of the rule's wrappers (`@layer` by name, `@media`, `@supports`,
 * `@container`, `@scope`, a sheet's or an import's media, supports and
 * layer, the parent style rules unmarked), in page order, its subject
 * marked, declaring each tracked name's probe property with the
 * declaration's number. The probe sheet is adopted after the page's sheets;
 * the page's own sheets are never edited. A pick then marks the element's
 * chain, reads the probes and unmarks it (tune-cascade-read.ts).
 *
 * What binds it:
 * 1. Probe properties are registered by the document's registry sheet, one
 *    `@property` rule each with `syntax: "*"` and `inherits: false`: never
 *    interpolated, so no transition starts on them, and a probe never
 *    reaches a child. A shadow tree's `@property` registers nothing in any
 *    engine, so every root's probes go in its document's registry.
 * 2. A probe rule is filed under one key of its subject and tests only that
 *    key's marking attribute (tune-cascade-names.ts): a pick's attribute
 *    changes are tested against the element's own rules alone, in every
 *    engine, whatever the size of the sheet.
 * 3. `<html>` and `<body>` carry the root mark from the install until
 *    disarm; a pick never touches them (a style change there restyles the
 *    whole document in Chromium wherever the page has `::selection`
 *    rules, K5).
 * 4. The install reads both roots' flow first, then marks, registers and
 *    adopts with no style read between: the page restyles once (K3).
 * 5. Building is sliced into tasks of a few ms, the text parsed in parts of
 *    at most {@link PART_RULES} rules, each its own task (K3).
 * 6. Freshness: the version (each sheet's identity, rule count, disabled
 *    flag and media) and the probe sheets still adopted (K6).
 * 7. Marking an element restyles it alone: while Tune picks, the page's text
 *    can't be selected ({@link UNSELECTABLE}), which keeps WebKit from
 *    caching a `::selection` style that would have the next mark restyle
 *    everything under the element.
 */

import { isA } from "@cawco/core/realm";
import {
  ANY_KEY,
  FLOWS,
  type Flow,
  flowOf,
  isLogical,
  isLonghand,
  LONGHANDS,
  markOf,
  offOf,
  physicalOf,
  probeOf,
  ROOT_MARK,
  shorthandsOf,
  TRIAL,
  varOf,
  writtenName,
} from "./tune-cascade-names";
import {
  atRest,
  atRestSteps,
  subjectsSteps,
  wholeOf,
} from "./tune-cascade-selectors";
import { nextFrame } from "./tune-frames";
import { nextTask, type Steps, sliced } from "./tune-slices";

/** Where a probe sheet stands: a document, or a shadow root its own sheets style. */
export type Root = Document | ShadowRoot;

/** A rule whose block declares: a style rule, or a style rule's nested declarations. */
type Declaring = CSSStyleRule | CSSNestedDeclarations;

/** One page rule that declares at least one tracked name. */
export interface Entry {
  /** Its group rules and its sheet's or import's media and supports, outermost first, as written (`@layer utilities`, `@media (width >= 900px)`). */
  conditions: string[];
  /** Copied into the probe sheet; false for a rule listed as not copied. */
  copied: boolean;
  kind: "style" | "nested";
  /** The selectors of the style rules it nests in, outermost first. */
  nested: string[];
  /** Its rule number, in page order: the attribute {@link offOf} names leaves it out. */
  number: number;
  /** What it stands in, outermost first: each group rule's prelude and each style rule's selector, as the probe rule copies them. */
  path: string[];
  /** Why it was not copied. */
  reason: string | null;
  /** Its rule; null for the slot's, which stands in no page sheet. */
  rule: Declaring | null;
  /** The `@scope` rules it stands in. */
  scopes: CSSScopeRule[];
  /** Its own selector (a nested declarations block's: its owner's). */
  selector: string;
  /** Its sheet's file: Vite's `data-vite-dev-id`, else its link's address; null for a sheet with neither. */
  sheet: string | null;
  /** Its selector made whole through the rules it nests in, per complex selector. */
  whole: string;
  /** One of its conditions is about width (a media or container query on a width). */
  width: boolean;
}

/** One tracked declaration of a page rule: what a probe's number stands for. */
export interface Declaration {
  /** The name it was written under (`padding`, `padding-inline`, `all`, `--brand`). */
  declared: string;
  entry: Entry;
  id: number;
  important: boolean;
  /** The CSSOM item: a physical or logical longhand, a custom property, or `all`. */
  name: string;
  /** For the slot's two declarations (3.2 a.10): which of its rules; null for a page declaration. */
  slot: "normal" | "important" | null;
  value: string;
}

/** What one version of a root's stylesheets is (3.2 f). */
interface Version {
  sheets: PageSheet[];
}

/** One page sheet as it stood: what says, at no cost, that it is another or was edited. */
interface PageSheet {
  /** The length of its `<style>`'s text; -1 for a sheet of no `<style>`. */
  chars: number;
  disabled: boolean;
  /** The file its rules are named by ({@link sheetName}). */
  file: string | null;
  media: string;
  /** How many rules it holds; -1 for another origin's, which can't be read. */
  rules: number;
  sheet: CSSStyleSheet;
  /** Whether it says something a build reads ({@link tells}). */
  tells: boolean;
}

/** A root's index, built once per version of its stylesheets with its probe sheet's text ({@link Part}). */
export interface Built {
  /** Every custom property a page rule declares, tracked or not: a project without Tailwind takes its steps from these. */
  allCustoms: string[];
  /** The selectors of the rules that make an element a size container, at rest. */
  containers: readonly string[];
  /** Every tracked custom property: the closure through one-`var()` values, plus the names reads asked for. */
  customs: ReadonlySet<string>;
  declarations: Declaration[];
  /** The keys some probe rule is filed under: a pick marks an element with these alone. */
  keys: ReadonlySet<string>;
  /** Custom properties a page `@property` rule registers with `inherits: false`. */
  nonInheriting: ReadonlySet<string>;
  /** Rules not copied, by every tracked name they declare (`all` included). */
  notCopied: Map<string, Entry[]>;
  /** Entries a pick state reaches (`:hover`, `:active`), by every name they declare, a custom property tracked or not: copied at rest, so the page's computed value may be the pointer's while the read is the element's at rest. */
  pointed: Map<string, Entry[]>;
  /** Every probe property the parts declare. */
  probes: ReadonlySet<string>;
  /** Every custom property some page rule's value reads (`var(--x)`), tracked or not, with the properties of the declarations that read it. */
  reads: ReadonlyMap<string, ReadonlySet<string>>;
  root: Root;
  /** The slot's two declarations, where the root has a utilities block. */
  slot: { important: Declaration; normal: Declaration } | null;
  /** Sheets whose rules can't be read (another origin's). */
  unread: string[];
  /** The file of the sheet that holds the root's utilities (`@layer utilities`); null where none does. */
  utilities: string | null;
  version: Version;
  /** Width-conditioned entries, by every tracked name they declare: what the width flag tests. */
  widths: Map<string, Entry[]>;
}

/** One part of the probe sheet's text, parsed into a sheet of its own in a task of its own, and let go once parsed. */
interface Part {
  /** The rule number of each entry it holds, for the presence check after the parse. */
  entries: number[];
  /** How many style rules its text writes: a parse that holds as many dropped none ({@link parsePart}). */
  styleRules: number;
  text: string;
}

/** A probe sheet in place. */
export interface Installed {
  built: Built;
  /** An element whose non-inherited values are the initial ones: a span in a closed shadow root of its own, which no page rule reaches. */
  initial: Element;
  root: Root;
  sheets: CSSStyleSheet[];
  /** Set by a read whose live check failed (a rule edited in place through the CSSOM), or whose page stripped the root mark past the give-up: stale whatever the version says. */
  stale: boolean;
}

/** Probe rules per parsed part: a part of 600 rules parses in about 30 ms at 4× in Chromium (K3), one of 500 in 13 to 23 ms in WebKit at 1×. */
const PART_RULES = 200;
/** How many rules, or names, a step of the build reads before it yields: each yield is an object the engine collects, and a rule's read costs microseconds. */
const STEP_ITEMS = 8;
/** Whether the item at `index` starts a step ({@link STEP_ITEMS}). */
const steps8 = (index: number): boolean => index % STEP_ITEMS === 0;
/** How many times a root mark the page strips is put back before Tune gives up on the root (K6: a sanitizer that strips it loops without end otherwise). */
const MARK_TRIES = 3;

/** A frame a rule stands in: a group rule's prelude, or a style rule it nests in. */
type Frame =
  { kind: "group"; text: string } | { kind: "style"; selector: string };

interface Where {
  conditions: string[];
  frames: Frame[];
  nested: string[];
  parent: string | null;
  reason: string | null;
  scopes: CSSScopeRule[];
  sheet: CSSStyleSheet;
}

/** A rule's CSSOM items that may matter: longhands, logical longhands, custom properties, `all`. */
interface Item {
  declared: string;
  important: boolean;
  name: string;
  value: string;
}

const kindOf = (rule: CSSRule): string => rule.constructor.name;

/** Each frame list's path ({@link Entry.path}), made once: the rules of one group share its frames. */
const paths = new WeakMap<readonly Frame[], string[]>();
function pathOf(frames: readonly Frame[]): string[] {
  let path = paths.get(frames);
  if (!path) {
    path = frames.map((one) =>
      one.kind === "group" ? one.text : one.selector
    );
    paths.set(frames, path);
  }
  return path;
}

/** What declarations straight in an `@scope` body match. */
const SCOPE_ROOT = ":where(:scope)";

const SIZE_QUERY = /^@(?:media|container)\b/u;
const WIDTH_WORD = /\bwidth\b/u;

/** Whether a condition is about width: a media or container query on the viewport's or a container's width. */
const widthCondition = (condition: string): boolean =>
  SIZE_QUERY.test(condition) && WIDTH_WORD.test(condition);

/** The sheets the cascade reads for a root: its own, then adopted ones. */
const sheetsOf = (root: Root): CSSStyleSheet[] => [
  ...Array.from(root.styleSheets),
  ...root.adoptedStyleSheets,
];

/** The probe sheets and the glide sheet: never read as a page sheet. */
const ownSheets = new WeakSet<CSSStyleSheet>();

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

function versionOf(root: Root): Version {
  return {
    sheets: sheetsOf(root)
      .filter((sheet) => !ownSheets.has(sheet))
      .map((sheet) => {
        let rules = -1;
        try {
          rules = sheet.cssRules.length;
        } catch {
          // Another origin's.
        }
        const node = sheet.ownerNode;
        return {
          chars: isA(node, "HTMLStyleElement") ? charsOf(node) : -1,
          disabled: sheet.disabled,
          file: sheetName(sheet),
          media: sheet.media.mediaText,
          rules,
          sheet,
          tells: tellsOf(sheet, rules),
        };
      }),
  };
}

const charsOf = (style: HTMLStyleElement): number =>
  Array.from(style.childNodes).reduce(
    (sum, node) => sum + (isA(node, "Text") ? node.length : 0),
    0
  );

const sameSheet = (one: PageSheet, other: PageSheet | undefined): boolean =>
  one.sheet === other?.sheet &&
  one.rules === other.rules &&
  one.disabled === other.disabled &&
  one.media === other.media;

/** Whether a rule of `rules` says something a build reads: a declaration it copies or indexes, a property's registration, the order of layers, another sheet. */
const tells = (rules: CSSRuleList): boolean =>
  Array.from(rules).some((rule) => {
    switch (kindOf(rule)) {
      case "CSSImportRule":
      case "CSSLayerBlockRule":
      case "CSSLayerStatementRule":
      case "CSSPropertyRule":
        return true;
      case "CSSFontFaceRule":
      case "CSSKeyframesRule":
      case "CSSStartingStyleRule":
        return false;
      default: {
        const { cssRules, style } = rule as Partial<CSSStyleRule>;
        return (
          (style !== undefined && Array.from(style).some(relevant)) ||
          (cssRules !== undefined && tells(cssRules))
        );
      }
    }
  });

/** Whether a sheet tells a build anything ({@link tells}), read once while it holds as many rules; another origin's may. */
const told = new WeakMap<CSSStyleSheet, { rules: number; tells: boolean }>();
function tellsOf(sheet: CSSStyleSheet, rules: number): boolean {
  let had = told.get(sheet);
  if (had?.rules !== rules) {
    had = { rules, tells: rules < 0 || tells(sheet.cssRules) };
    told.set(sheet, had);
  }
  return had.tells;
}

/** A sheet's rules as text; null for one edited since `one` was taken, that can't be read, or that takes in another sheet, whose rules are not in it. */
function textOf({ rules, sheet }: PageSheet): string | null {
  if (rules < 0 || sheet.cssRules.length !== rules) {
    return null;
  }
  const text = Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
  return text.startsWith("@import") ? null : text;
}

/** One number per sheet, for a name in a comparison. */
const sheetNumbers = new WeakMap<CSSStyleSheet, number>();
let numbered = 0;
const numberOf = (sheet: CSSStyleSheet): number => {
  let number = sheetNumbers.get(sheet);
  if (number === undefined) {
    numbered += 1;
    number = numbered;
    sheetNumbers.set(sheet, number);
  }
  return number;
};

/**
 * Each sheet of `versions` that tells a build something, named in its
 * order: two alike have one name. Only sheets that could be alike (in one
 * file, under one media, as long, of as many rules) are read as text.
 */
function namesIn(versions: readonly Version[]): string[][] {
  const read = versions.map(({ sheets }) =>
    sheets
      .filter((one) => one.tells && !one.disabled)
      .map((one) => ({
        kind: [one.file, one.media, one.rules, one.chars].join("\0"),
        one,
      }))
  );
  const kinds = new Map<string, Set<CSSStyleSheet>>();
  for (const { kind, one } of read.flat()) {
    kinds.set(kind, (kinds.get(kind) ?? new Set()).add(one.sheet));
  }
  return read.map((sheets) =>
    sheets.map(({ kind, one }) => {
      const text = (kinds.get(kind)?.size ?? 0) > 1 ? textOf(one) : null;
      return `${kind}\0${text ?? numberOf(one.sheet)}`;
    })
  );
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((one, i) => one === b[i]);

/**
 * Whether a build made from `a` stands for `b`: every sheet the same, or
 * the sheets that tell a build something the same in the same order, one
 * written twice counted once. A sheet added, replaced or taken away changes
 * nothing where it tells nothing (a rule of `display` alone), or where its
 * text stands beside it already. The last of two alike is the one whose
 * order counts in the cascade, and the first the one that names its layers,
 * so both orders are compared.
 */
function sameVersion(a: Version, b: Version): boolean {
  if (
    a.sheets.length === b.sheets.length &&
    a.sheets.every((one, i) => sameSheet(one, b.sheets[i]))
  ) {
    return true;
  }
  const [was = [], now = []] = namesIn([a, b]);
  const firsts = (names: readonly string[]) => [...new Set(names)];
  return (
    sameList(firsts(was), firsts(now)) &&
    sameList(firsts([...was].reverse()), firsts([...now].reverse()))
  );
}

const relevant = (name: string): boolean =>
  name === "all" ||
  name.startsWith("--") ||
  isLonghand(name) ||
  isLogical(name);

/**
 * A tracked item's declared name and value text. A shorthand holding a
 * `var()`, followed in its block by a longhand it covers, serializes as
 * nothing in every engine, its longhands too (`font: var(…)` then
 * `font-feature-settings`, the dashboard's `type-*` utilities; Chromium 160,
 * Firefox 162 and WebKit 27.2 all give `font-size: ;`): the item stands, so
 * the declaration is the shorthand's, and its text is the file's alone,
 * which the host reads.
 */
export function declaredText(
  style: CSSStyleDeclaration,
  name: string
): { declared: string; value: string } {
  const declared = name === "all" ? "all" : writtenName(style, name);
  const value = style.getPropertyValue(declared).trim();
  if (value !== "" || name === "all" || name.startsWith("--")) {
    return { declared, value };
  }
  return { declared: shorthandsOf(name)[0] ?? declared, value };
}

function itemsOf(style: CSSStyleDeclaration): Item[] {
  const out: Item[] = [];
  for (let at = 0; at < style.length; at += 1) {
    const name = style.item(at);
    if (!relevant(name)) {
      continue;
    }
    const { declared, value } = declaredText(style, name);
    out.push({
      name,
      declared,
      value,
      important: style.getPropertyPriority(name) === "important",
    });
  }
  return out;
}

/** A rule the first pass found: its entry, its relevant items, and the frames it stands in; or where the slot goes. */
type Found =
  | { entry: Entry; frames: Frame[]; items: Item[]; kind: "rule" }
  | { frames: Frame[]; kind: "slot"; sheet: string | null };

/** The walk's first pass: every rule with relevant items, in page order. */
/** Whether a rule's declarations may make what it styles a size container. */
const makesContainer = (style: CSSStyleDeclaration): boolean =>
  !["", "normal"].includes(style.getPropertyValue("container-type")) ||
  style.getPropertyValue("container").includes("var(");

class Walk {
  /** The selectors, at rest, of the rules that make an element a size container. */
  readonly containers = new Set<string>();
  readonly found: Found[] = [];
  readonly nonInheriting = new Set<string>();
  readonly unread: string[] = [];
  private number = 0;

  /** Visits a rule list; yields after each rule, so a driver can cut the walk into tasks. */
  *visit(list: CSSStyleSheet | CSSGroupingRule, at: Where): Steps<void> {
    // One at a time: a list taken whole makes every rule's object at once, 16 ms in WebKit for a built Tailwind sheet.
    const { cssRules } = list;
    for (let index = 0; index < cssRules.length; index += 1) {
      if (steps8(index)) {
        yield;
      }
      const rule = cssRules.item(index);
      if (!rule) {
        // Taken out while the page had its turn: the sheets are another version now, and built again.
        return;
      }
      // A rule with no rules inside it is read here, with no generator made for it.
      const inside = this.read(rule, at);
      if (inside) {
        yield* inside;
      }
    }
  }

  /** One rule read: what it declares, or the steps that read the rules inside it. */
  private read(rule: CSSRule, at: Where): Steps<void> | null {
    const kind = kindOf(rule);
    switch (kind) {
      case "CSSStyleRule":
        return this.style(rule as CSSStyleRule, at);
      case "CSSNestedDeclarations":
        this.declarations(rule as CSSNestedDeclarations, at);
        return null;
      case "CSSImportRule":
        return this.imported(rule as CSSImportRule, at);
      case "CSSPropertyRule": {
        const prop = rule as unknown as { inherits: boolean; name: string };
        if (!prop.inherits) {
          this.nonInheriting.add(prop.name);
        }
        return null;
      }
      case "CSSStartingStyleRule":
        // Sets an element's value only as it first appears: left out.
        return null;
      default:
        return "cssRules" in rule
          ? this.group(rule as CSSGroupingRule, kind, at)
          : null;
    }
  }

  nextNumber(): number {
    this.number += 1;
    return this.number;
  }

  private add(
    rule: Declaring,
    kind: Entry["kind"],
    selector: string,
    whole: string,
    at: Where
  ): void {
    const number = this.nextNumber();
    const items = itemsOf(rule.style);
    if (items.length === 0) {
      return;
    }
    this.found.push({
      kind: "rule",
      items,
      frames: at.frames,
      entry: {
        conditions: at.conditions,
        copied: at.reason === null,
        kind,
        nested: kind === "nested" ? at.nested.slice(0, -1) : at.nested,
        number,
        reason: at.reason,
        rule,
        scopes: at.scopes,
        selector,
        path: pathOf(at.frames),
        sheet: sheetName(at.sheet),
        whole,
        width: at.conditions.some(widthCondition),
      },
    });
  }

  /** A style rule's entry; the steps that read the rules nested in it, where it has some. */
  private style(rule: CSSStyleRule, at: Where): Steps<void> | null {
    const selector = rule.selectorText;
    const whole = wholeOf(selector, at.parent);
    this.add(rule, "style", selector, whole, at);
    if (makesContainer(rule.style)) {
      this.containers.add(atRest(whole));
    }
    return rule.cssRules.length > 0
      ? this.visit(rule, {
          ...at,
          parent: whole,
          nested: [...at.nested, selector],
          frames: [...at.frames, { kind: "style", selector }],
        })
      : null;
  }

  private declarations(rule: CSSNestedDeclarations, at: Where): void {
    if (at.parent === null) {
      // Declarations straight in an `@scope` body style its root, as `:where(:scope)` (css-cascade-6).
      if (at.scopes.length > 0) {
        this.add(rule, "nested", SCOPE_ROOT, SCOPE_ROOT, at);
      }
      return;
    }
    this.add(rule, "nested", at.nested.at(-1) ?? at.parent, at.parent, at);
    if (makesContainer(rule.style)) {
      this.containers.add(atRest(at.parent));
    }
  }

  private *imported(rule: CSSImportRule, at: Where): Steps<void> {
    const sheet = rule.styleSheet;
    if (!sheet) {
      return;
    }
    const frames = [...at.frames];
    const conditions = [...at.conditions];
    let { reason } = at;
    const supports = (rule as unknown as { supportsText?: string | null })
      .supportsText;
    if (supports) {
      // `supportsText` is what stands inside `supports()`: a condition only once parenthesized.
      frames.push({ kind: "group", text: `@supports (${supports})` });
      conditions.push(`@supports (${supports})`);
    }
    if (rule.media.mediaText) {
      frames.push({ kind: "group", text: `@media ${rule.media.mediaText}` });
      conditions.push(`@media ${rule.media.mediaText}`);
    }
    const layer = (rule as unknown as { layerName?: string | null }).layerName;
    if (layer === "") {
      reason ??= "anonymous layer";
    } else if (layer) {
      frames.push({ kind: "group", text: `@layer ${layer}` });
      conditions.push(`@layer ${layer}`);
    }
    try {
      yield* this.visit(sheet, { ...at, sheet, frames, conditions, reason });
    } catch {
      this.unread.push(rule.href);
    }
  }

  private *group(rule: CSSGroupingRule, kind: string, at: Where): Steps<void> {
    const insideStyle = at.frames.some((one) => one.kind === "style");
    let prelude: string;
    let { reason, scopes } = at;
    let utilities = false;
    switch (kind) {
      case "CSSMediaRule":
        prelude = `@media ${(rule as CSSMediaRule).media.mediaText}`;
        break;
      case "CSSSupportsRule":
        prelude = `@supports ${(rule as CSSSupportsRule).conditionText}`;
        break;
      case "CSSContainerRule":
        prelude = `@container ${(rule as unknown as { conditionText: string }).conditionText}`;
        break;
      case "CSSLayerBlockRule": {
        const { name } = rule as CSSLayerBlockRule;
        if (name === "") {
          reason ??= "anonymous layer";
        }
        utilities = name === "utilities" && !insideStyle;
        prelude = `@layer ${name}`;
        break;
      }
      case "CSSScopeRule": {
        const scope = rule as CSSScopeRule;
        scopes = [...at.scopes, scope];
        if (!scope.start) {
          reason ??= "implicit @scope";
        } else if (insideStyle) {
          reason ??= "@scope in a style rule";
        }
        prelude = `@scope (${scope.start})${scope.end ? ` to (${scope.end})` : ""}`;
        break;
      }
      default:
        reason ??= `unknown group rule ${kind}`;
        prelude = `@${kind}`;
    }
    const frames: Frame[] = [...at.frames, { kind: "group", text: prelude }];
    yield* this.visit(rule, {
      ...at,
      reason,
      scopes,
      conditions: [...at.conditions, prelude],
      frames,
    });
    if (
      utilities &&
      reason === null &&
      !this.found.some((one) => one.kind === "slot")
    ) {
      // The slot stands at the end of the first utilities block: Tailwind's own, where it writes a class added on a line. A block the project writes itself (`@layer utilities { .ink-accent { … } }`) stands after it, and its rules beat that class.
      this.found.push({ kind: "slot", frames, sheet: sheetName(at.sheet) });
    }
  }
}

/** `value` put last in the list `map` has under `key`. */
const listUnder = <T>(map: Map<string, T[]>, key: string, value: T): void => {
  const had = map.get(key);
  if (had) {
    had.push(value);
  } else {
    map.set(key, [value]);
  }
};

/** What a rule's items read by a one-`var()` value: a custom property's read, under its name in `byName`; a longhand's, put in `work`. */
function readsOf(
  items: readonly Item[],
  byName: Map<string, string[]>,
  work: string[]
): void {
  for (const { name, value } of items) {
    const read = varOf(value);
    if (read && name.startsWith("--")) {
      listUnder(byName, name, read);
    } else if (read) {
      work.push(read);
    }
  }
}

/** The closure of tracked custom properties: every one a tracked declaration's one-`var()` value reaches, through custom properties' own one-`var()` values. */
function* closureOf(
  found: Found[],
  extra: Iterable<string>
): Steps<Set<string>> {
  const byName = new Map<string, string[]>();
  const work: string[] = [...extra];
  // By index: an entries iterator makes a pair of each item.
  for (let index = 0; index < found.length; index += 1) {
    if (steps8(index)) {
      yield;
    }
    const one = found[index];
    if (one?.kind === "rule") {
      readsOf(one.items, byName, work);
    }
  }
  const out = new Set<string>();
  let read = 0;
  for (let name = work.pop(); name !== undefined; name = work.pop()) {
    read += 1;
    if (steps8(read)) {
      yield;
    }
    if (!out.has(name)) {
      out.add(name);
      work.push(...(byName.get(name) ?? []));
    }
  }
  return out;
}

const KEYWORDS = new Set(["revert", "revert-layer"]);

/** One probe declaration's value: the declaration's number, or its rollback keyword. */
const probeValue = (d: Declaration): string =>
  `${KEYWORDS.has(d.value.toLowerCase()) ? d.value.toLowerCase() : String(d.id)}${d.important ? " !important" : ""}`;

const esc = (name: string): string => `--${CSS.escape(name.slice(2))}`;

/** Each tracked name's probe declaration up to its value (`--cawco-p-padding-top: `), made once for the page's life. */
const heads = new Map<string, string>();
function headOf(name: string): string {
  let head = heads.get(name);
  if (head === undefined) {
    head = `${esc(probeOf(name))}: `;
    heads.set(name, head);
  }
  return head;
}

/** Whether a declaration's probe depends on the flow: a logical name's, or a shorthand's that is one. */
const flowRelative = (d: Declaration): boolean =>
  d.name !== "all" && !d.name.startsWith("--") && !isLonghand(d.name);

/** A rule's probe declarations in `flow`, each with its value (`values`, one a declaration). */
function blockOf(
  decls: readonly Declaration[],
  values: readonly string[],
  flow: Flow
): string {
  const out: string[] = [];
  for (let at = 0; at < decls.length; at += 1) {
    const d = decls[at];
    const value = values[at] ?? "";
    if (!d) {
      continue;
    }
    if (d.name === "all") {
      for (const longhand of LONGHANDS) {
        out.push(`${headOf(longhand)}${value}`);
      }
    } else if (flowRelative(d)) {
      const physical = physicalOf(d.name, flow);
      if (physical) {
        out.push(`${headOf(physical)}${value}`);
      }
    } else {
      out.push(`${headOf(d.name)}${value}`);
    }
  }
  return out.join("; ");
}

/** A rule's probe blocks with the flows each is written for: one for every flow where no declaration depends on it. */
function blocksOf(
  decls: readonly Declaration[],
  values: readonly string[]
): [string, readonly Flow[]][] {
  if (!decls.some(flowRelative)) {
    return [[blockOf(decls, values, "lt"), FLOWS]];
  }
  const groups = new Map<string, Flow[]>();
  for (const flow of FLOWS) {
    const block = blockOf(decls, values, flow);
    const had = groups.get(block);
    if (had) {
      had.push(flow);
    } else {
      groups.set(block, [flow]);
    }
  }
  return [...groups];
}

/** Each frame list as the probe sheet opens it, made once: a parent style rule's selector at rest ({@link atRest}). */
const openings = new WeakMap<readonly Frame[], string>();
function opened(frames: readonly Frame[]): string {
  if (frames.length === 0) {
    return "";
  }
  let text = openings.get(frames);
  if (text === undefined) {
    text = frames
      .map(
        (one) => `${one.kind === "group" ? one.text : atRest(one.selector)} { `
      )
      .join("");
    openings.set(frames, text);
  }
  return text;
}
const closed = (frames: readonly Frame[]): string => " }".repeat(frames.length);
const styleFramesIn = (frames: readonly Frame[]): number =>
  frames.reduce((n, one) => n + (one.kind === "style" ? 1 : 0), 0);

/** The mark test of a probe rule of each key in every flow, made once for the page's life. */
const anyFlowTests = new Map<string, string>();

/** The mark a probe rule of `key` requires, in `flows` (all six: any flow). */
function markTest(key: string, flows: readonly Flow[]): string {
  if (flows.length === FLOWS.length) {
    let test = anyFlowTests.get(key);
    if (test === undefined) {
      test = `:is([${markOf(key)}],[${ROOT_MARK}])`;
      anyFlowTests.set(key, test);
    }
    return test;
  }
  const mark = markOf(key);
  const tests = flows.flatMap((flow) => [
    `[${mark}~="${flow}"]`,
    `[${ROOT_MARK}~="${flow}"]`,
  ]);
  return `:is(${tests.join(",")})`;
}

/** The whole build as steps: the walk of the root's sheets, then the probe rules' text; each `yield` is a place to cut a task. */
function* steps(
  root: Root,
  extra: Iterable<string>
): Steps<{ built: Built; parts: Part[] }> {
  // The version is taken first: a sheet that changes while a sliced build runs makes the result stale at once.
  const version = versionOf(root);
  const walk = new Walk();
  for (const { sheet } of version.sheets) {
    if (sheet.disabled) {
      continue;
    }
    // A sheet's own media (`<style media>`, `<link media>`) is a wrapping block.
    const media = sheet.media.mediaText;
    try {
      yield* walk.visit(sheet, {
        sheet,
        parent: null,
        reason: null,
        scopes: [],
        nested: [],
        conditions: media ? [`@media ${media}`] : [],
        frames: media ? [{ kind: "group", text: `@media ${media}` }] : [],
      });
    } catch {
      walk.unread.push(sheet.href ?? "a sheet");
    }
  }
  return yield* finish(root, walk, extra, version);
}

/** The probe properties a declaration of `name` sets: its own, a logical name's in every flow, every longhand's for `all`. */
function probesFor(name: string): string[] {
  if (name === "all") {
    return LONGHANDS.map(probeOf);
  }
  if (name.startsWith("--") || isLonghand(name)) {
    return [probeOf(name)];
  }
  return FLOWS.flatMap((flow) => physicalOf(name, flow) ?? []).map(probeOf);
}

/** A custom property a value reads. */
const VAR_READ = /var\(\s*(--[\w-]+)/gu;

/** The custom properties a declaration's value reads. */
export const readsIn = (value: string): string[] =>
  [...value.matchAll(VAR_READ)].map((one) => one[1] ?? "");

/** The probe sheet being written from the walk's rules: its declarations, its parts' text and what it indexes. */
class Writing {
  readonly allCustoms = new Set<string>();
  readonly reads = new Map<string, Set<string>>();
  readonly declarations: Declaration[] = [];
  readonly keys = new Set<string>([ANY_KEY]);
  readonly notCopied = new Map<string, Entry[]>();
  readonly probes = new Set<string>();
  readonly parts: Part[] = [];
  slot: Built["slot"] = null;
  utilities: string | null = null;
  readonly widths = new Map<string, Entry[]>();
  readonly pointed = new Map<string, Entry[]>();
  private readonly customs: ReadonlySet<string>;
  private readonly quirks: boolean;
  private readonly shadow: boolean;
  /** The part being written: its text's pieces, joined once as it closes, so no rule's text is a string of its own. */
  private readonly pieces: string[] = [];
  private entries: number[] = [];
  private styleRules = 0;

  constructor(customs: ReadonlySet<string>, quirks: boolean, shadow: boolean) {
    this.customs = customs;
    this.quirks = quirks;
    this.shadow = shadow;
  }

  private declaration(
    item: Item,
    entry: Entry,
    slot: Declaration["slot"]
  ): Declaration {
    const made: Declaration = {
      declared: item.declared,
      entry,
      id: this.declarations.length + 1,
      important: item.important,
      name: item.name,
      slot,
      value: item.value,
    };
    this.declarations.push(made);
    return made;
  }

  /** One item of a page rule indexed (what it reads, a pick state's, a width's) and, where its name is tracked, its declaration. */
  private indexed(
    item: Item,
    entry: Entry,
    pointed: boolean
  ): Declaration | null {
    if (item.value.includes("var(")) {
      for (const name of readsIn(item.value)) {
        this.reads.set(
          name,
          (this.reads.get(name) ?? new Set()).add(item.name)
        );
      }
    }
    if (pointed) {
      listUnder(this.pointed, item.name, entry);
    }
    if (item.name.startsWith("--")) {
      this.allCustoms.add(item.name);
      if (!this.customs.has(item.name)) {
        return null;
      }
    }
    if (entry.width) {
      listUnder(this.widths, item.name, entry);
    }
    return this.declaration(item, entry, null);
  }

  private put(text: string): void {
    this.pieces.push(text);
  }

  /** The part being written closed: at its end, or once it holds {@link PART_RULES} entries. */
  close(atEnd: boolean): void {
    if (
      this.entries.length === 0 ||
      !(atEnd || this.entries.length >= PART_RULES)
    ) {
      return;
    }
    this.parts.push({
      entries: this.entries,
      styleRules: this.styleRules,
      text: this.pieces.join(""),
    });
    this.pieces.length = 0;
    this.entries = [];
    this.styleRules = 0;
  }

  /** The slot's two rules where the walk found the end of the utilities block (3.2 a.10): a trial attribute in a class's place, the same additions as every probe rule, every longhand's probe. */
  addSlot(found: Extract<Found, { kind: "slot" }>, number: number): void {
    const entry: Entry = {
      conditions: [],
      copied: true,
      kind: "style",
      nested: [],
      number,
      reason: null,
      rule: null,
      scopes: [],
      selector: `[${TRIAL}]`,
      path: pathOf(found.frames),
      sheet: found.sheet,
      whole: `[${TRIAL}]`,
      width: false,
    };
    const made = (kind: "normal" | "important") =>
      this.declaration(
        { declared: "", important: kind === "important", name: "", value: "" },
        entry,
        kind
      );
    const slot = { normal: made("normal"), important: made("important") };
    this.slot = slot;
    this.utilities = found.sheet;
    for (const [d, token] of [
      [slot.normal, "n"],
      [slot.important, "i"],
    ] as const) {
      const value = probeValue(d);
      this.put(opened(found.frames));
      this.put(
        `[${TRIAL}~="${token}"]${markTest(ANY_KEY, FLOWS)}:not([${offOf(number)}]) { `
      );
      this.put(LONGHANDS.map((one) => `${headOf(one)}${value}`).join("; "));
      this.put(` }${closed(found.frames)}\n`);
      this.styleRules += styleFramesIn(found.frames) + 1;
    }
    this.entries.push(number);
    this.close(false);
  }

  /** One page rule's tracked declarations, and its probe rule or why it can't be copied; a long selector list read a complex selector a step. */
  *addRule(found: Extract<Found, { kind: "rule" }>): Steps<void> {
    const { entry, items, frames } = found;
    const pointed = (yield* atRestSteps(entry.whole)) !== entry.whole;
    const decls: Declaration[] = [];
    for (const item of items) {
      const d = this.indexed(item, entry, pointed);
      if (d) {
        decls.push(d);
      }
    }
    if (decls.length === 0) {
      return;
    }
    const made = entry.copied
      ? yield* this.probeRule(entry, frames, decls)
      : { uncopyable: entry.reason ?? "" };
    if (made === null) {
      return;
    }
    if ("uncopyable" in made) {
      entry.copied = false;
      entry.reason ??= made.uncopyable;
      for (const d of decls) {
        listUnder(this.notCopied, d.name, entry);
      }
      return;
    }
    for (const one of made.subjects) {
      this.keys.add(one.key);
    }
    for (const d of decls) {
      for (const probe of probesFor(d.name)) {
        this.probes.add(probe);
      }
    }
    this.entries.push(entry.number);
    this.close(false);
  }

  /**
   * One entry's probe rules written into the part: one a group of the flows
   * whose probes alike, its subjects marked, its frames copied ({@link
   * opened}); null when its selector never styles an element itself,
   * `uncopyable` when it can't be copied.
   */
  private *probeRule(
    entry: Entry,
    frames: readonly Frame[],
    decls: readonly Declaration[]
  ): Steps<
    { subjects: readonly { key: string }[] } | null | { uncopyable: string }
  > {
    const subjects = yield* subjectsSteps(
      entry.selector,
      this.quirks,
      this.shadow
    );
    if (subjects.kind === "uncopyable") {
      return { uncopyable: subjects.reason };
    }
    if (subjects.kind === "none") {
      return null;
    }
    // A nested declarations block: its owner style rule is marked, and the frames after it are its own groups.
    const owner =
      entry.kind === "nested"
        ? frames.findLastIndex((one) => one.kind === "style")
        : -1;
    const outer = owner >= 0 ? frames.slice(0, owner) : frames;
    const inner = owner >= 0 ? frames.slice(owner + 1) : [];
    const off = `:not([${offOf(entry.number)}])`;
    let wrote = false;
    for (const [block, flows] of blocksOf(decls, decls.map(probeValue))) {
      if (block === "") {
        continue;
      }
      wrote = true;
      this.put(opened(outer));
      // At rest: the pointer that made the pick is over the element (its hover rules), and the read is of the element as it stands without it.
      for (const [at, one] of subjects.list.entries()) {
        this.put(at === 0 ? atRest(one.text) : `, ${atRest(one.text)}`);
        this.put(markTest(one.key, flows));
        this.put(off);
      }
      this.put(" { ");
      this.put(opened(inner));
      this.put(block);
      this.put(`${closed(inner)} }${closed(outer)}\n`);
      this.styleRules += styleFramesIn(outer) + 1;
    }
    return wrote ? { subjects: subjects.list } : null;
  }
}

/** Every page sheet's names that matter, with the probe sheet's text in parts. */
function* finish(
  root: Root,
  walk: Walk,
  extra: Iterable<string>,
  version: Version
): Steps<{ built: Built; parts: Part[] }> {
  const doc = isA(root, "Document") ? root : root.ownerDocument;
  const customs = yield* closureOf(walk.found, extra);
  const writing = new Writing(
    customs,
    doc.compatMode === "BackCompat",
    !isA(root, "Document")
  );
  for (let index = 0; index < walk.found.length; index += 1) {
    if (steps8(index)) {
      yield;
    }
    const found = walk.found[index];
    if (found?.kind === "slot") {
      writing.addSlot(found, walk.nextNumber());
    } else if (found) {
      yield* writing.addRule(found);
    }
  }
  writing.close(true);
  // Every tracked name has its probe registered, declared or not: a read of an undeclared one is empty, never an error;
  // and every custom property the sheets declare, tracked or not: a shadow root's probe sheet, or a later build that
  // tracks one more, then adds none to the registry (a registration restyles the whole document).
  for (const one of [...LONGHANDS, ...customs, ...writing.allCustoms]) {
    writing.probes.add(probeOf(one));
  }
  return {
    parts: writing.parts,
    built: {
      allCustoms: [...writing.allCustoms],
      containers: [...walk.containers],
      customs,
      reads: writing.reads,
      declarations: writing.declarations,
      keys: writing.keys,
      nonInheriting: walk.nonInheriting,
      notCopied: writing.notCopied,
      probes: writing.probes,
      root,
      slot: writing.slot,
      unread: walk.unread,
      utilities: writing.utilities,
      version,
      widths: writing.widths,
      pointed: writing.pointed,
    },
  };
}

const OFF_NUMBER = /data-cawco-o(\d+)\]/u;

/** How many style rules a rule list holds, at any depth: by index, so no iterator is made of each list. */
function styleRulesIn(list: CSSRuleList): number {
  let count = 0;
  for (let at = 0; at < list.length; at += 1) {
    const rule = list.item(at);
    if (rule) {
      if (kindOf(rule) === "CSSStyleRule") {
        count += 1;
      }
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner && inner.length > 0) {
        count += styleRulesIn(inner);
      }
    }
  }
  return count;
}

/** Rule numbers whose probe declarations survived the parse: a block with declarations, under the style rule whose leave-out test names the number. */
function presentIn(sheet: CSSStyleSheet): Set<number> {
  const out = new Set<number>();
  const visit = (list: CSSRuleList, owner: number | null) => {
    for (const rule of list) {
      let mine = owner;
      const text = (rule as CSSStyleRule).selectorText;
      const found = text ? OFF_NUMBER.exec(text) : null;
      if (found) {
        mine = Number(found[1]);
      }
      const { style } = rule as CSSStyleRule;
      if (mine !== null && style && style.length > 0) {
        out.add(mine);
      }
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner) {
        visit(inner, mine);
      }
    }
  };
  visit(sheet.cssRules, null);
  return out;
}

const windowOf = (root: Root): (Window & typeof globalThis) | null =>
  (isA(root, "Document") ? root : root.ownerDocument).defaultView as
    (Window & typeof globalThis) | null;

/**
 * Parses one part into a constructed sheet of the root's window, and lists
 * any probe rule the engine dropped as not copied (the presence check, 3.2
 * a.8): a sheet that holds every style rule the text writes dropped none,
 * and only one that holds fewer is read rule by rule.
 */
function parsePart(built: Built, part: Part): CSSStyleSheet | null {
  const win = windowOf(built.root);
  if (!win) {
    return null;
  }
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(part.text);
  ownSheets.add(sheet);
  if (styleRulesIn(sheet.cssRules) === part.styleRules) {
    return sheet;
  }
  const present = presentIn(sheet);
  const numbers = new Set(part.entries.filter((n) => !present.has(n)));
  if (numbers.size > 0) {
    for (const d of built.declarations) {
      if (numbers.has(d.entry.number) && d.slot === null) {
        d.entry.copied = false;
        d.entry.reason ??= "rejected by the engine";
        const list = built.notCopied.get(d.name) ?? [];
        list.push(d.entry);
        built.notCopied.set(d.name, list);
      }
    }
  }
  return sheet;
}

/** A probe property's registration, as its document's registry sheet holds it. */
const propertyRule = (name: string): string =>
  `@property ${name} { syntax: "*"; inherits: false; }`;

/** The flow token an element carries: its computed writing mode and direction. */
export const flowTokenOf = (el: Element): Flow => {
  const style = getComputedStyle(el);
  return flowOf(style.writingMode, style.direction);
};

/** An element's flow where it is a size container in the page now; null where it is none, or has left the page. */
const containerFlow = (el: Element): Flow | null => {
  const style = getComputedStyle(el);
  return el.isConnected && style.containerType !== "normal"
    ? flowOf(style.writingMode, style.direction)
    : null;
};

/** The size containers of `root` now, each with its flow: those its rules may make (`selectors`) and those an inline style may. */
function* containersIn(
  root: Document,
  selectors: readonly string[]
): Steps<[Element, Flow][]> {
  const seen = new Set<Element>();
  const out: [Element, Flow][] = [];
  for (const selector of [...selectors, '[style*="container"]']) {
    yield;
    let matched: Element[] = [];
    try {
      matched = [...root.querySelectorAll(selector)];
    } catch {
      // One this browser won't query: a pick that crosses its elements marks them.
    }
    for (const el of matched) {
      if (!(seen.has(el) || el.hasAttribute(ROOT_MARK))) {
        seen.add(el);
        const flow = containerFlow(el);
        if (flow) {
          out.push([el, flow]);
        }
        yield;
      }
    }
  }
  return out;
}

/** The document's two roots, which carry the root mark while a probe sheet stands. */
const rootsOf = (doc: Document): Element[] =>
  [doc.documentElement, doc.body].filter((one): one is HTMLElement =>
    Boolean(one)
  );

/** The glide's transition (3.5a.8): installed with the probe sheet, so a drawing never adds a sheet. */
let glideText = "";
/** Sets the glide's rule text, which every document's install adopts with its probe sheet. */
export const glideRule = (text: string): void => {
  glideText = text;
};

/**
 * No text of the page selectable while Tune picks, in every engine: a press
 * then picks and selects nothing. In WebKit it is also what keeps a pick's
 * marks from restyling the page. Painting an ellipsis there resolves the line's `::selection`, selected or
 * not (LayoutIntegrationInlineContentPainter `paintEllipsis`), and caches
 * one on every ancestor (StyleResolver
 * `parentHighlightStyleIgnoringPendingUpdate`), made with no parent box. On
 * a `display: contents` element in a flex or grid box, its next restyle
 * makes that style again with the box, so it computes `display: block`
 * where the cached one has `inline`, and WebKit takes the difference for
 * one that restyles every descendant (StyleTreeResolver `resolveElement`):
 * 900 ms for a rail of 11,600 elements. A line that can't be selected is
 * painted with no `::selection` resolved. What the page cached before, the
 * install's own restyle makes good. Editable text stays selectable in every
 * engine whatever this says (css-ui-4 `user-select`: the used value there is
 * always `contain`).
 */
const UNSELECTABLE =
  "*{-webkit-user-select:none!important;user-select:none!important}";

/** The sheets a document adopts ahead of its probe sheet's parts. */
interface Leads {
  glide: CSSStyleSheet | null;
  /** The probe properties the registry holds. */
  registered: Set<string>;
  /** One {@link propertyRule} for each probe property of every root in the document. */
  registry: CSSStyleSheet;
  unselectable: CSSStyleSheet;
}

const leadsOf = (leads: Leads): CSSStyleSheet[] =>
  leads.glide
    ? [leads.registry, leads.glide, leads.unselectable]
    : [leads.registry, leads.unselectable];

/** Writes each of `probes` the document's registry lacks into it. */
function register(leads: Leads, probes: Iterable<string>): void {
  for (const name of probes) {
    if (!leads.registered.has(name)) {
      leads.registered.add(name);
      leads.registry.insertRule(
        propertyRule(name),
        leads.registry.cssRules.length
      );
    }
  }
}

/** Every root's probe sheet: built, kept fresh, read only when fresh. */
export class Cascade {
  private readonly installs = new Map<Root, Installed>();
  private readonly building = new Map<Root, Promise<Installed | null>>();
  /** Custom properties reads met that a root's closure missed (an inline `var()`): its next build tracks them. */
  private readonly wanted = new Map<Root, Set<string>>();
  private readonly initials = new Map<Document, Element>();
  private readonly leads = new Map<Document, Leads>();
  /** Whether a click on the page picks: {@link UNSELECTABLE} stands only then. */
  private picking = false;
  private readonly observers = new Map<Document, MutationObserver>();
  /** Root marks put back, by document, and whether one was put back in this task. */
  private readonly tries = new Map<Document, number>();
  private lost = new WeakSet<Document>();
  /** Counted up by each disarm: a build that began before one installs nothing. */
  private generation = 0;

  private readonly referenceIn: (doc: Document) => ParentNode;

  constructor(referenceIn: (doc: Document) => ParentNode) {
    this.referenceIn = referenceIn;
  }

  /** The root's probe sheet if it stands for the root's sheets as they are now; null while it is stale, building or missing. */
  fresh(root: Root): Installed | null {
    const installed = this.installs.get(root);
    if (!installed || installed.stale || this.building.has(root)) {
      return null;
    }
    const doc = isA(root, "Document") ? root : root.ownerDocument;
    if (this.lost.has(doc)) {
      return null;
    }
    const adopted = root.adoptedStyleSheets;
    const tail = adopted.slice(adopted.length - installed.sheets.length);
    if (
      tail.length !== installed.sheets.length ||
      tail.some((one, i) => one !== installed.sheets[i]) ||
      !this.standsFor(installed.built, root)
    ) {
      installed.stale = true;
      return null;
    }
    return installed;
  }

  /** Whether a build stands for the root's sheets as they are now: from then on, for these. */
  private standsFor(built: Built, root: Root): boolean {
    const now = versionOf(root);
    const same = sameVersion(built.version, now);
    if (same) {
      built.version = now;
    }
    return same;
  }

  /** Whether the page gave up Tune's root mark on `root`'s document (a script that strips it again each time). */
  gaveUp(root: Root): boolean {
    return this.lost.has(isA(root, "Document") ? root : root.ownerDocument);
  }

  /** The root's probe sheet built and installed where it isn't fresh: in tasks of their own, away from any read. */
  ensure(root: Root): Promise<Installed | null> {
    const now = this.fresh(root);
    if (now) {
      return Promise.resolve(now);
    }
    const doing = this.building.get(root);
    if (doing) {
      return doing;
    }
    const job = this.rebuild(root).finally(() => {
      this.building.delete(root);
    });
    this.building.set(root, job);
    return job;
  }

  /** A read met custom property `name` that `root`'s closure missed: the next build tracks it, and one is due. */
  want(root: Root, name: string): void {
    const set = this.wanted.get(root) ?? new Set<string>();
    set.add(name);
    this.wanted.set(root, set);
    const installed = this.installs.get(root);
    if (installed) {
      installed.stale = true;
    }
  }

  /** An update reached `doc` (Vite's, a navigation's CSS): every root of it with a page's constructed sheet is stale, whose text a script writes in place and nothing about the sheet tells; any other sheet's update is another sheet ({@link fresh}). */
  changed(doc: Document): void {
    for (const [root, installed] of this.installs) {
      if (
        (isA(root, "Document") ? root : root.ownerDocument) === doc &&
        installed.built.version.sheets.some(
          (one) => one.file === null && one.chars < 0
        )
      ) {
        installed.stale = true;
      }
    }
  }

  private async rebuild(root: Root): Promise<Installed | null> {
    const { generation } = this;
    for (let round = 0; round < 3; round += 1) {
      await nextTask();
      const { built, parts } = await sliced(
        steps(root, this.wanted.get(root) ?? [])
      );
      const sheets: CSSStyleSheet[] = [];
      for (const part of parts) {
        await nextTask();
        const sheet = parsePart(built, part);
        if (!sheet) {
          return null;
        }
        sheets.push(sheet);
      }
      // The install reads the roots' flow: what the page has pending is its frame's, not the install's.
      await nextFrame();
      // A shadow root's are marked by a pick that crosses them: reading them here would settle the sheet of the one installed before it.
      const containers = isA(root, "Document")
        ? await sliced(containersIn(root, built.containers))
        : [];
      await nextTask();
      if (generation !== this.generation) {
        return null;
      }
      if (!this.standsFor(built, root)) {
        // A sheet changed while this one was built: once more from the sheets as they stand.
        continue;
      }
      return this.install(built, sheets, containers);
    }
    return null;
  }

  /**
   * One task (K3's order): both roots' flow read while style is clean, the
   * roots and the size containers marked, the probe properties the
   * document's registry lacks written into it, then every part adopted at
   * once; no style read between, so the page restyles once for all of it,
   * registrations included (each one restyles the whole document in WebKit,
   * 180 to 240 ms with 400 rows more, so none is made in a task of its own).
   * The marks go first: a registration or a swap drops WebKit's rule sets,
   * and a mark after either has it build them again to answer what the
   * attribute restyles (25 to 34 ms with the dashboard's probe sheet; 0.3 ms
   * for 17 marks ahead of them). The registry goes ahead of the swap: a
   * registration after a swap cost 25 to 31 ms, ahead of it 5 ms and the
   * swap 0.1 ms.
   */
  private install(
    built: Built,
    sheets: CSSStyleSheet[],
    containers: readonly (readonly [Element, Flow])[]
  ): Installed | null {
    const { root } = built;
    const win = windowOf(root);
    if (!win) {
      return null;
    }
    const doc = isA(root, "Document") ? root : root.ownerDocument;
    const flows = isA(root, "Document")
      ? rootsOf(doc).map((el) => [el, flowTokenOf(el)] as const)
      : [];
    const previous = this.installs.get(root);
    const old = new Set(previous?.sheets ?? []);
    const leads = this.leadsFor(doc, win);
    const ahead = isA(root, "Document") ? leadsOf(leads) : [];
    for (const lead of ahead) {
      old.add(lead);
    }
    for (const [el, flow] of flows) {
      if (el.getAttribute(ROOT_MARK) !== flow) {
        el.setAttribute(ROOT_MARK, flow);
      }
    }
    for (const [el, flow] of containers) {
      if (!el.hasAttribute(ROOT_MARK)) {
        el.setAttribute(ROOT_MARK, flow);
        this.pinned.add(el);
      }
    }
    register(leads, built.probes);
    const all = [...ahead, ...sheets];
    root.adoptedStyleSheets = [
      ...root.adoptedStyleSheets.filter((one) => !old.has(one)),
      ...all,
    ];
    if (isA(root, "Document")) {
      this.watchRoots(doc, win);
    }
    const installed: Installed = {
      built,
      initial: this.initialOf(doc),
      root,
      sheets: all,
      stale: false,
    };
    this.installs.set(root, installed);
    return installed;
  }

  private leadsFor(doc: Document, win: Window & typeof globalThis): Leads {
    const made = (text: string): CSSStyleSheet => {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync(text);
      ownSheets.add(sheet);
      return sheet;
    };
    let leads = this.leads.get(doc);
    if (!leads) {
      leads = {
        registry: made(""),
        registered: new Set(),
        glide: glideText ? made(glideText) : null,
        unselectable: made(UNSELECTABLE),
      };
      leads.unselectable.disabled = !this.picking;
      this.leads.set(doc, leads);
    }
    return leads;
  }

  /** Whether a click on the page picks from now on: its text is selectable again once it doesn't, where a drawing keeps the probe sheet standing. */
  picks(on: boolean): void {
    this.picking = on;
    for (const { unselectable } of this.leads.values()) {
      unselectable.disabled = !on;
    }
  }

  /** The closed shadow root of Tune's own in `doc`, which no page rule reaches: where values are measured (tune-outside.ts). */
  outside(doc: Document): ShadowRoot {
    return this.initialOf(doc).getRootNode() as ShadowRoot;
  }

  private initialOf(doc: Document): Element {
    let span = this.initials.get(doc);
    if (!span?.isConnected) {
      const host = doc.createElement("cawco-probe-initial");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText =
        "position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;visibility:hidden!important;contain:strict!important";
      const shadow = host.attachShadow({ mode: "closed" });
      span = doc.createElement("span");
      span.setAttribute("hidden", "");
      shadow.append(span);
      this.referenceIn(doc).append(host);
      this.initials.set(doc, span);
    }
    return span;
  }

  /**
   * An observer that puts the root mark back where the page takes it off
   * `<html>` or `<body>`, or replaces `<body>`: at most once a task, and
   * {@link MARK_TRIES} times in all before Tune gives up on the document
   * (its reads then wait), so a page that strips it each time never loops.
   */
  private watchRoots(doc: Document, win: Window & typeof globalThis): void {
    if (this.observers.has(doc)) {
      return;
    }
    let putThisTask = false;
    const observer = new win.MutationObserver(() => {
      if (putThisTask || this.lost.has(doc)) {
        return;
      }
      const missing = rootsOf(doc).filter((el) => !el.hasAttribute(ROOT_MARK));
      if (missing.length === 0) {
        return;
      }
      const tried = (this.tries.get(doc) ?? 0) + 1;
      this.tries.set(doc, tried);
      if (tried > MARK_TRIES) {
        this.lost.add(doc);
        observer.disconnect();
        return;
      }
      putThisTask = true;
      setTimeout(() => {
        putThisTask = false;
      }, 0);
      for (const el of missing) {
        el.setAttribute(ROOT_MARK, flowTokenOf(el));
      }
      if (doc.body) {
        observer.observe(doc.body, {
          attributes: true,
          attributeFilter: [ROOT_MARK],
        });
      }
    });
    observer.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: [ROOT_MARK],
      childList: true,
    });
    if (doc.body) {
      observer.observe(doc.body, {
        attributes: true,
        attributeFilter: [ROOT_MARK],
      });
    }
    this.observers.set(doc, observer);
  }

  /** The size containers that carry the root mark (they and `<html>`/`<body>` alone). */
  private readonly pinned = new Set<Element>();

  /**
   * Each size container of `chain` (a `container-type` other than
   * `normal`) given the root mark, which it keeps until disarm, as `<html>`
   * and `<body>` do: a style change on a size container re-evaluates every
   * container-dependent style below it in Gecko (the dashboard's
   * `@container/shell`: 7 ms at 1× to mark, 7 ms more to unmark, for its
   * 2,113 descendants), so a read never marks or unmarks one. Their flows
   * and container types are read first, then every mark set, with no style
   * read between. True when it marked one: the caller lets a frame pass
   * before it reads, so the one restyle is the browser's own step.
   */
  pin(chain: readonly Element[]): boolean {
    const due = chain
      .filter((el) => !el.hasAttribute(ROOT_MARK))
      .flatMap((el): [Element, Flow][] => {
        const flow = containerFlow(el);
        return flow ? [[el, flow]] : [];
      });
    for (const [el, flow] of due) {
      el.setAttribute(ROOT_MARK, flow);
      this.pinned.add(el);
    }
    return due.length > 0;
  }

  /** Every probe sheet taken off: its sheets, the root marks, the observers, the reference elements. */
  disarm(): void {
    for (const el of this.pinned) {
      el.removeAttribute(ROOT_MARK);
    }
    this.pinned.clear();
    this.generation += 1;
    for (const [root, installed] of this.installs) {
      const mine = new Set(installed.sheets);
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (one) => !mine.has(one)
      );
    }
    for (const [doc, observer] of this.observers) {
      observer.disconnect();
      for (const el of rootsOf(doc)) {
        el.removeAttribute(ROOT_MARK);
      }
    }
    for (const span of this.initials.values()) {
      (span.getRootNode() as ShadowRoot).host.remove();
    }
    this.installs.clear();
    this.observers.clear();
    this.lost = new WeakSet();
    this.initials.clear();
    this.tries.clear();
  }
}
