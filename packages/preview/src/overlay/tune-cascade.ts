/**
 * Which declaration gives an element a value, asked of the browser's own
 * cascade without changing a stylesheet on a pick (Tune plan v3 §3.2, the
 * probe sheet; the install redesigned so that turning Tune on, a rebuild
 * and turning it off restyle no more than Tune's own elements).
 *
 * For each version of a document's (or a shadow root's) stylesheets, one
 * walk of its sheets builds the rule index and a probe sheet together: for
 * every page rule that declares a tracked name, flat probe rules, one per
 * complex selector, flow group and importance, in page order, declaring
 * each tracked name's probe property with the declaration's number:
 *
 *   :is(S, :not(*))[mark]:where(flows):not([leave-out]):not(#r#r…) { … }
 *
 * - `S` is the page's selector, made whole through the rules it nests in
 *   and taken at rest. Inside `:is()` with a second argument no engine
 *   looks into it for a key, so the rule is filed under the mark alone:
 *   an element that carries no mark meets none of the probe rules, in the
 *   walk an added sheet costs or while Tune is armed.
 * - A page rule's cascade layer is a rank: as many ids in `:not()` as its
 *   layer's place in the order the browser gives (tune-layers.ts) times a
 *   stride one past the most ids a copied selector holds. Its important
 *   declarations stand in a twin at the important order's rank.
 * - `@supports` is decided as the sheet is built, `@media` stays a wrapper,
 *   `@container` stays one in Chromium and Firefox and `@scope` in
 *   Chromium, which add them for free; elsewhere each is a token a pick
 *   writes into a mark's value where it holds (tune-container.ts, and
 *   tune-cascade-read.ts for a scope). No `@property`, `@layer`,
 *   `@supports` or nested rule is ever in a probe sheet.
 *
 * What binds it:
 * 1. Probe properties are registered from script as each document boots
 *    (tune-cascade-names.ts `registerProbes`): never interpolated, and a
 *    probe never reaches a child. A build gives each tracked custom
 *    property a slot of the pool; a page that tracks more than it holds
 *    registers the rest at install, which restyles that page once and says
 *    so.
 * 2. `<html>` and `<body>` are never marked: a probe there would restyle
 *    the document in Chromium wherever the page has highlight rules (K5).
 *    Two elements of Tune's own stand in for them under `<html>`, after
 *    `<body>`, and their twins of the page's rules match through them
 *    (`:root:is(S, :not(*)) > cawco-root-probe`).
 * 3. Install is one task: the parts pushed onto the root's
 *    `adoptedStyleSheets`, which is never assigned, the stand-ins given
 *    their generation; no page element changes. In Firefox the parts go in
 *    over a few frames ({@link SHEETS_A_FRAME}), matching nothing until the
 *    install is whole, as no element carries its marks before. A rebuild pushes the next
 *    generation, whose marks are named apart, and the older one is spliced
 *    out where the engine takes a sheet away narrowly (Chromium, Firefox);
 *    WebKit, which restyles the whole document for any sheet taken away,
 *    keeps it adopted until the page itself changes its sheets in a way
 *    that restyles it all ({@link Cascade.dropDead}).
 * 4. Building is sliced into tasks of a few ms, the text parsed in parts of
 *    at most {@link PART_RULES} rules, each its own task (K3).
 * 5. Freshness: the version (each sheet's identity, rule count, disabled
 *    flag and media), the probe sheets still adopted, the classes and ids
 *    on `<html>` and `<body>` that decided which rules their stand-ins
 *    copy, and the media a layer was first declared under.
 */

import { varOf } from "@cawco/core/css-compare";
import { FLOWS, type Flow, flowOf } from "@cawco/core/flow";
import { isA } from "@cawco/core/realm";
import { isFamilyStep } from "@cawco/core/stage-tune";
import { engine } from "./engine";
import { debtsOf } from "./listener-debts";
import {
  ANY_KEY,
  BODY_STAND,
  classKey,
  idKey,
  isLogical,
  isLonghand,
  LONGHANDS,
  markOf,
  offOf,
  POOL,
  physicalOf,
  probeOf,
  ROOT_STAND,
  registeredIn,
  registerProbes,
  shorthandsOf,
  slotsTaken,
  standOf,
  TRIAL,
  tagKey,
  writtenName,
} from "./tune-cascade-names";
import {
  atRest,
  atRestSteps,
  carriersOf,
  carriersSteps,
  type Shape,
  type Subject,
  shapeOf,
  subjectsSteps,
  supportsSelector,
  wholeOf,
} from "./tune-cascade-selectors";
import { attributesIn, type ClassTest, ClassTests } from "./tune-class-text";
import { referTo } from "./tune-container";
import { nextFrame } from "./tune-frames";
import { askOrder, declareNone, type LayerDeclaration } from "./tune-layers";
import {
  messageTask,
  nextTask,
  type Steps,
  sliced,
  stepSpent,
} from "./tune-slices";

/** Where a probe sheet stands: a document, or a shadow root its own sheets style. */
export type Root = Document | ShadowRoot;

/**
 * What a cascade is read for, by the one reader both ask, each from its own
 * script in the page (tune-cascade-names.ts), which says what its builds copy:
 * - `pick`, an element a press chose (tune.ts): at rest, since the pointer
 *   is on it; the custom properties its values lead to by one `var()` alone,
 *   each the pick follows; and no debt of WebKit's paid ({@link unmarkable}).
 * - `drawing`, the stage's (agent stage-host canvas paints.ts): as it
 *   stands, in whatever state it is drawn or held, of the rules alone that
 *   can style what it is asked of ({@link Carried}), with every custom
 *   property they read, since its values are followed out of any expression.
 *   Its sheets stand for the length of a read alone ({@link
 *   Cascade.standing}).
 */
export type ReadFor = "drawing" | "pick";

/** What the elements a drawing's read asks of, and all they stand in, carry: their keys (tune-cascade-names.ts), the custom properties their own styles read, and the roots they stand in. */
export interface Carried {
  keys: ReadonlySet<string>;
  names: ReadonlySet<string>;
  roots: ReadonlySet<Root>;
}

/** A rule whose block declares: a style rule, or a style rule's nested declarations. */
type Declaring = CSSStyleRule | CSSNestedDeclarations;

/** Chromium and Firefox add an `@container` rule for free; WebKit decides each condition itself. */
const WRAPS_CONTAINERS = engine !== "webkit";
/** Chromium adds an `@scope` rule for free; Firefox (`invalidate_fully`) and WebKit decide each scope themselves. */
const WRAPS_SCOPES = engine === "blink";
/** Chromium and Firefox take a sheet of style rules and `@media` away narrowly; WebKit restyles the whole document for any sheet taken away. */
const DROPS_FREE = engine !== "webkit";

/** One page rule that declares at least one tracked name. */
export interface Entry {
  /** Its group rules and its sheet's or import's media and supports, outermost first, as written (`@layer utilities`, `@media (width >= 900px)`). */
  conditions: string[];
  /** Copied into the probe sheet; false for a rule listed as not copied. */
  copied: boolean;
  /** Its rank among important declarations, in ids ({@link Ranks}); -1 where not copied. */
  importantRank: number;
  /** The keys its probe rules are filed under. */
  keys: string[];
  kind: "style" | "nested";
  /** Its cascade layer's full name; "" for none. */
  layer: string;
  /** The selectors of the style rules it nests in, outermost first. */
  nested: string[];
  /** Its rule number, in page order: the attribute {@link offOf} names leaves it out. */
  number: number;
  /** What it stands in, outermost first: each group rule's prelude and each style rule's selector. */
  path: string[];
  /** Its rank among normal declarations, in ids ({@link Ranks}); -1 where not copied. */
  rank: number;
  /** Why it was not copied. */
  reason: string | null;
  /** Its rule; null for the slot's, which stands in no page sheet. */
  rule: Declaring | null;
  /** Where a token decides its `@scope` (Firefox, WebKit): each complex selector's token and its selector at rest, as copied. */
  scoped: { selector: string; token: string }[] | null;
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

/**
 * A condition a pick decides per element and writes into a mark's value as
 * a token where it holds: a container condition (WebKit), or an `@scope`
 * rule's relation to the element (Firefox, WebKit): the element in scope
 * below one of its roots, or one of its roots itself.
 */
export interface Condition {
  /** The entries under it, by every name they declare (`all` included). */
  entries: Map<string, Entry[]>;
  kind: "container" | "scope-within" | "scope-root";
  /** The `@scope` rule a scope's condition is of. */
  scope: CSSScopeRule | null;
  /** A container condition's prelude. */
  text: string;
  token: string;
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

/** What the classes and ids on `<html>` and `<body>` were as a build chose its stand-in twins, and which of them decided a choice. */
interface Stand {
  body: { classes: string; id: string };
  /** The classes and ids a twin was written for or left out for, by whether `<html>` or `<body>` carries them. */
  deciding: { classes: Set<string>; ids: Set<string> };
  root: { classes: string; id: string };
}

/** A root's index, built once per version of its stylesheets with its probe sheet's text ({@link Part}). */
export interface Built {
  /** Every custom property a page rule declares, tracked or not: a project without Tailwind takes its steps from these. */
  allCustoms: string[];
  /** Every attribute the page's selectors test. */
  attributes: ReadonlySet<string>;
  /** The conditions of `<body>`'s stand-in's twins (WebKit's containers). */
  bodyConditions: Condition[];
  /** Copied entries by every tracked name they declare (WebKit): what a read of an element Tune doesn't mark asks by selector alone. */
  byName: Map<string, Entry[]>;
  /** What the page's rules test of a class attribute's text (tune-class-text.ts). */
  classTests: readonly ClassTest[];
  /** Every condition the probe rules carry as a token. */
  conditions: Condition[];
  /** By mark key, the conditions of the probe rules filed under it: what a pick decides on an element that carries the key. */
  conditionsOf: Map<string, Condition[]>;
  /** For a drawing, what it was made for: the keys it holds every rule of, and the custom properties elements' own styles read ({@link Carried}); null for a pick's, made of every rule. */
  covers: Omit<Carried, "roots"> | null;
  /** Every tracked custom property: for a pick, the closure through one-`var()` values, plus the names reads asked for; for a drawing, through every `var()` of a value. */
  customs: ReadonlySet<string>;
  declarations: Declaration[];
  /** How many times the page's rules had been edited in place as its walk began ({@link Cascade.edited}). */
  edits: number;
  /** This build's generation: its marks' and stand-ins' attributes are named by it. */
  generation: number;
  /** Whether a page rule styles a highlight (`::selection`, `::highlight()` and the like). */
  highlights: boolean;
  /** The keys some probe rule is filed under: a pick marks an element with these alone. */
  keys: ReadonlySet<string>;
  /** The media queries a layer was first declared under, as they stood: the layer order changes as one does. */
  layerMedia: { list: MediaQueryList; matches: boolean }[];
  /** Custom properties a page `@property` rule registers with `inherits: false`. */
  nonInheriting: ReadonlySet<string>;
  /** Rules not copied, by every tracked name they declare (`all` included). */
  notCopied: Map<string, Entry[]>;
  /** Entries a pick state reaches (`:hover`, `:active`), by every name they declare, a custom property tracked or not: copied at rest, so the page's computed value may be the pointer's while the read is the element's at rest. */
  pointed: Map<string, Entry[]>;
  /** By custom property, the selectors of the page rules that give a longhand a value reading it. */
  readBy: ReadonlyMap<string, ReadonlySet<string>>;
  readFor: ReadFor;
  /** Every custom property some page rule's value reads (`var(--x)`), tracked or not, with the properties of the declarations that read it. */
  reads: ReadonlyMap<string, ReadonlySet<string>>;
  root: Root;
  /** Entries a token decides an `@scope` for (Firefox, WebKit), by every name they declare: a read weighs their proximity. */
  scoped: Map<string, Entry[]>;
  /** The slot's two declarations, and whether they stand where a class added to an element is printed (`placed`), or, in a root with no utilities layer, at the weakest place it may be ({@link WEAKEST_SLOT}). */
  slot: {
    important: Declaration;
    normal: Declaration;
    placed: boolean;
  } | null;
  /** What `<html>` and `<body>` carried as the stand-ins' twins were chosen; null for a shadow root. */
  stand: Stand | null;
  /** Rules under `@scope` that could stand on `<html>` or `<body>`, by every name they declare: a stand-in has no twin of them. */
  standNotCopied: Map<string, Entry[]>;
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

/** The marks standing on an element, shared by every read under way that needs them: they come off with the last. */
export interface Marks {
  names: string[];
  /** How many need them now. */
  needs: number;
  value: string;
}

/** A probe sheet in place. */
export interface Installed {
  /** Whether its sheets are adopted: Chromium and Firefox take them away as Tune turns off, and adopt them again as it turns on where they still stand for the page's sheets. */
  adopted: boolean;
  built: Built;
  /** Sheets of older generations WebKit keeps on until it restyles the whole page for a change of the page's own ({@link Cascade.dropDead}). */
  dead: CSSStyleSheet[];
  /** An element whose non-inherited values are the initial ones: a span in a closed shadow root of its own, which no page rule reaches. */
  initial: Element;
  /** The marks standing on each element some read has marked ({@link keepMarks}). */
  marks: Map<Element, Marks>;
  /** Those turned off with such a change, still adopted: they come out with a later one. */
  off: CSSStyleSheet[];
  /** How many such changes they have stood through ({@link OFF_WAITS}). */
  offFor: number;
  /** Each size or named container a pick crossed, with the marks it keeps until a rebuild or disarm. */
  pinned: Map<Element, Marks>;
  root: Root;
  sheets: CSSStyleSheet[];
  /** Set by a read whose live check failed (a rule edited in place through the CSSOM): stale whatever the version says. */
  stale: boolean;
}

/** Probe rules per parsed part: a part of 600 rules parses in about 30 ms at 4× in Chromium (K3), one of 500 in 13 to 23 ms in WebKit at 1×. */
const PART_RULES = 200;
/** A parsed part's text at most, characters, as the parse's time follows the text: WebKit parsed about 50,000 characters a millisecond at 1×, and the dashboard's first 200 rules, 492,200 characters (1,861 style rules), in 9.7 to 13.2 ms, a task of their own over the 12.5 ms a task of Tune's may take. */
const PART_CHARS = 150_000;
/**
 * How many sheets go into a root in one frame. Firefox takes a sheet in as
 * the next frame begins, about 4 ms for any with 14,500 elements on the page
 * and 0.8 more for each part's rules: the dashboard's 15 parts at once were
 * 14 to 16 ms of a frame that also paints, 21 to 33 ms in all as Tune turned
 * on with 400 rows more (Nightly 164). The others take them all at once.
 */
const SHEETS_A_FRAME = engine === "gecko" ? 3 : Number.POSITIVE_INFINITY;
/** How many of the page's changes older sheets that are off wait through at most in WebKit ({@link Cascade.dropDead}) before they are taken out all the same: a page that adds a sheet before each (a route's, then a save) finds two builds on every time, and each held is some 45 MB of the dashboard's. */
const OFF_WAITS = 3;
/** How many rules, or names, a step of the build reads at most before it yields: each yield is an object the engine collects, and most rules read in microseconds. */
const STEP_ITEMS = 8;
/** Whether the item at `index` starts a step: every {@link STEP_ITEMS} items, and sooner once the step has run its time (tune-slices.ts `stepSpent`), as a rule copied can cost milliseconds. */
const startsStep = (index: number): boolean =>
  index % STEP_ITEMS === 0 || stepSpent();
/** The most ids a specificity's first part counts: Chromium clamps each part at 255 (`kIdMask`, css_selector.h). */
const MOST_IDS = 255;
/** A group rule's kind and prelude, as a frame writes it (`@media (width >= 900px)`). */
const GROUP_RULE = /^@([\w-]+)\s*([\s\S]*)$/u;
/** What stands between two classes of a `class` attribute. */
const CLASS_GAP = /\s+/u;
/** The id a layer rank repeats in `:not()`: no element carries it. */
const RANK_ID = "#cawco-r";

/** A frame a rule stands in: a group rule's prelude, or a style rule it nests in. */
type Frame =
  { kind: "group"; text: string } | { kind: "style"; selector: string };

interface Where {
  conditions: string[];
  frames: Frame[];
  /** The full name of the cascade layer it stands in; "" for none. */
  layer: string;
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
/** A scope's root named in a selector: `&` or `:scope`. */
const SCOPE_ROOT_NAME = /&|:scope/u;
/** A selector that styles a highlight: the page then has a highlight rule. */
const HIGHLIGHT =
  /::(?:selection|highlight\(|target-text|spelling-error|grammar-error)/iu;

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

/** The probe sheets and the glide sheet, every copy's in this window (tune-cascade-names.ts): never read as a page sheet, or each copy would build its own anew for the other's. */
const OWN_SHEETS = Symbol.for("cawco.tune.sheets");
const shared = window as Window & { [OWN_SHEETS]?: WeakSet<CSSStyleSheet> };
shared[OWN_SHEETS] ??= new WeakSet();
const ownSheets = shared[OWN_SHEETS];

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

/** The page's sheets for a root, none of Tune's. */
export const pageSheets = (root: Root): CSSStyleSheet[] =>
  sheetsOf(root).filter((sheet) => !ownSheets.has(sheet));

function versionOf(root: Root): Version {
  return {
    sheets: pageSheets(root).map((sheet) => {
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

/** A rule the first pass found: its entry, the frames it stands in, and its relevant items, read as they are first asked for. */
class FoundRule {
  readonly kind = "rule";
  readonly entry: Entry;
  readonly frames: Frame[];
  private readonly style: CSSStyleDeclaration;
  private read: Item[] | null = null;

  constructor(entry: Entry, frames: Frame[], style: CSSStyleDeclaration) {
    this.entry = entry;
    this.frames = frames;
    this.style = style;
  }

  get items(): Item[] {
    this.read ??= itemsOf(this.style);
    return this.read;
  }
}

/** What the first pass found: a rule, or where the slot goes. */
type Found =
  | FoundRule
  | { frames: Frame[]; kind: "slot"; layer: string; sheet: string | null };

/**
 * Where the slot goes in a root with no utilities layer: before its every
 * rule, in no layer. Tailwind v3 prints a class among rules in no layer, at
 * a place the page can't tell; wherever that is, it wins over what it wins
 * over from here.
 */
const WEAKEST_SLOT: Extract<Found, { kind: "slot" }> = {
  frames: [],
  kind: "slot",
  layer: "",
  sheet: null,
};

/** The conditions round a layer's declaration that decide whether it is declared: media and supports. */
const declaring = (conditions: readonly string[]): string[] =>
  conditions.filter(
    (one) => one.startsWith("@media") || one.startsWith("@supports")
  );

/** A layer's full name under `parent`. */
const layerIn = (parent: string, name: string): string =>
  parent ? `${parent}.${name}` : name;

/** The walk's first pass: every rule with relevant items, in page order, and every layer declaration. */
class Walk {
  readonly attributes = new Set<string>();
  readonly classTests = new ClassTests();
  readonly found: Found[] = [];
  /** Whether a page rule styles a highlight. */
  highlights = false;
  /** Every named layer's declarations, in page order. */
  readonly layers: LayerDeclaration[] = [];
  readonly nonInheriting = new Set<string>();
  readonly unread: string[] = [];
  /** The `<link>`s of the sheets that can't be read, which may declare layers. */
  readonly unreadLinks: HTMLLinkElement[] = [];
  private number = 0;
  private readonly readFor: ReadFor;

  constructor(readFor: ReadFor) {
    this.readFor = readFor;
  }

  /** Visits a rule list; yields after each rule, so a driver can cut the walk into tasks. */
  *visit(list: CSSStyleSheet | CSSGroupingRule, at: Where): Steps<void> {
    // One at a time: a list taken whole makes every rule's object at once, 16 ms in WebKit for a built Tailwind sheet.
    const { cssRules } = list;
    for (let index = 0; index < cssRules.length; index += 1) {
      if (startsStep(index)) {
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
      case "CSSLayerStatementRule":
        for (const name of (rule as CSSLayerStatementRule).nameList) {
          this.declare(layerIn(at.layer, name), at);
        }
        return null;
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

  private declare(name: string, at: Where): void {
    if (at.reason === null) {
      this.layers.push({ name, conditions: declaring(at.conditions) });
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
    const found = new FoundRule(
      {
        conditions: at.conditions,
        copied: at.reason === null,
        importantRank: -1,
        keys: [],
        kind,
        layer: at.layer,
        nested: kind === "nested" ? at.nested.slice(0, -1) : at.nested,
        number: this.nextNumber(),
        rank: -1,
        reason: at.reason,
        rule,
        scoped: null,
        scopes: at.scopes,
        selector,
        path: pathOf(at.frames),
        sheet: sheetName(at.sheet),
        whole,
        width: at.conditions.some(widthCondition),
      },
      at.frames,
      rule.style
    );
    // A drawing takes few of the rules ({@link Filed}): what each declares is read of those alone, and no change of a class is asked of it.
    if (this.readFor === "pick") {
      const { items } = found;
      if (items.length === 0) {
        return;
      }
      for (const name of attributesIn(whole)) {
        this.attributes.add(name);
      }
      this.classTests.add(
        whole,
        items.map(({ name }) => name)
      );
    }
    this.found.push(found);
  }

  /** A style rule's entry; the steps that read the rules nested in it, where it has some. */
  private style(rule: CSSStyleRule, at: Where): Steps<void> | null {
    const selector = rule.selectorText;
    this.highlights ||= HIGHLIGHT.test(selector);
    const whole = wholeOf(selector, at.parent);
    this.add(rule, "style", selector, whole, at);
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
  }

  private *imported(rule: CSSImportRule, at: Where): Steps<void> {
    const sheet = rule.styleSheet;
    if (!sheet) {
      return;
    }
    const frames = [...at.frames];
    const conditions = [...at.conditions];
    let { layer, reason } = at;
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
    const named = (rule as unknown as { layerName?: string | null }).layerName;
    if (named === "") {
      reason ??= "anonymous layer";
    } else if (named) {
      layer = layerIn(at.layer, named);
      this.declare(layer, { ...at, conditions });
      frames.push({ kind: "group", text: `@layer ${named}` });
      conditions.push(`@layer ${named}`);
    }
    try {
      yield* this.visit(sheet, {
        ...at,
        sheet,
        frames,
        conditions,
        layer,
        reason,
      });
    } catch {
      this.unread.push(rule.href);
    }
  }

  private *group(rule: CSSGroupingRule, kind: string, at: Where): Steps<void> {
    const insideStyle = at.frames.some((one) => one.kind === "style");
    let prelude: string;
    let { layer, reason, scopes } = at;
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
        } else {
          layer = layerIn(at.layer, name);
          this.declare(layer, at);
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
      layer,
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
      this.found.push({
        kind: "slot",
        frames,
        layer,
        sheet: sheetName(at.sheet),
      });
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

/** The custom properties a build for `readFor` follows a value to: a pick, where it is one `var()` alone; a drawing, out of any expression. */
function followedIn(readFor: ReadFor, value: string): readonly string[] {
  if (readFor === "drawing") {
    return value.includes("var(") ? readsIn(value) : [];
  }
  const read = varOf(value);
  return read ? [read] : [];
}

/** What a rule's items lead a build for `readFor` to ({@link followedIn}): from a custom property, under its name in `byName`; from a longhand, put in `work`. */
function readsOf(
  items: readonly Item[],
  readFor: ReadFor,
  byName: Map<string, string[]>,
  work: string[]
): void {
  for (const { name, value } of items) {
    for (const read of followedIn(readFor, value)) {
      if (name.startsWith("--")) {
        listUnder(byName, name, read);
      } else {
        work.push(read);
      }
    }
  }
}

/** Each of `from` with every name `next` gives one of them, and one of those. */
const reached = (
  from: Iterable<string>,
  next: (name: string) => Iterable<string>
): Set<string> => {
  const met = new Set(from);
  // A set's walk reaches what is added on the way.
  for (const one of met) {
    for (const name of next(one)) {
      met.add(name);
    }
  }
  return met;
};

/** How the page's custom properties are made: those a rule of a pick state sets, and each with what its values read, either way. */
interface Makes {
  from: Map<string, Set<string>>;
  into: Map<string, Set<string>>;
  pointed: Set<string>;
}

/** One rule's custom property taken into `makes`; `pointed` where the rule is a pick state's. */
function madeBy({ name, value }: Item, pointed: boolean, makes: Makes): void {
  if (pointed) {
    makes.pointed.add(name);
  }
  for (const read of value.includes("var(") ? readsIn(value) : []) {
    makes.from.set(name, (makes.from.get(name) ?? new Set()).add(read));
    makes.into.set(read, (makes.into.get(read) ?? new Set()).add(name));
  }
}

/**
 * The steps Tune offers that the pointer moves (a theme's `--color-ui`,
 * where a hovered control is a level up), with what they are made of that it
 * moves too. An element picked under the pointer is told each at rest by its
 * probe (tune-rest.ts); tracked only as a pick met them, each found the next
 * once the sheet was built again, and the pick of a context menu's row was
 * four builds, each a restyle of the page in WebKit.
 */
function* pointedSteps(found: readonly Found[]): Steps<Set<string>> {
  const makes: Makes = { from: new Map(), into: new Map(), pointed: new Set() };
  for (const one of found) {
    const customs =
      one.kind === "rule"
        ? one.items.filter(({ name }) => name.startsWith("--"))
        : [];
    if (one.kind !== "rule" || customs.length === 0) {
      continue;
    }
    const { whole } = one.entry;
    const pointed = (yield* atRestSteps(whole)) !== whole;
    for (const custom of customs) {
      // By the clock alone: a theme's rule holds hundreds.
      if (stepSpent()) {
        yield;
      }
      madeBy(custom, pointed, makes);
    }
  }
  const moved = reached(makes.pointed, (name) => makes.into.get(name) ?? []);
  return reached(
    [...moved].filter((name) => isFamilyStep(name)),
    (name) =>
      [...(makes.from.get(name) ?? [])].filter((read) => moved.has(read))
  );
}

/** The closure of tracked custom properties: every one a tracked declaration's value leads to ({@link followedIn}), through custom properties' own. */
function* closureOf(
  found: readonly Found[],
  readFor: ReadFor,
  extra: Iterable<string>
): Steps<Set<string>> {
  const byName = new Map<string, string[]>();
  const work: string[] = [...extra];
  // By index: an entries iterator makes a pair of each item.
  for (let index = 0; index < found.length; index += 1) {
    if (startsStep(index)) {
      yield;
    }
    const one = found[index];
    if (one?.kind === "rule") {
      readsOf(one.items, readFor, byName, work);
    }
  }
  const out = new Set<string>();
  let read = 0;
  for (let name = work.pop(); name !== undefined; name = work.pop()) {
    read += 1;
    if (startsStep(read)) {
      yield;
    }
    if (!out.has(name)) {
      out.add(name);
      work.push(...(byName.get(name) ?? []));
    }
  }
  return out;
}

/**
 * One probe declaration's value: the declaration's number, or `revert`,
 * which rolls a probe back past every author rule as it does the page's
 * value. A `revert-layer` is numbered like any other: the probe sheet has
 * no layers to roll back through, so a read that meets one leaves its
 * layer's rules out one by one instead (tune-cascade-read.ts).
 */
const probeValue = (d: Declaration): string =>
  `${d.value.trim().toLowerCase() === "revert" ? "revert" : String(d.id)}${d.important ? " !important" : ""}`;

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

/** A probe rule's flow test on attribute `name`: none where it stands for every flow, else in `:where()`, which adds no specificity. */
const flowTest = (name: string, flows: readonly Flow[]): string =>
  flows.length === FLOWS.length
    ? ""
    : `:where(${flows.map((flow) => `[${name}~="${flow}"]`).join(",")})`;

/** A probe rule's condition tokens on attribute `name`, each in a `:where()` of its own. */
const tokenTest = (name: string, tokens: readonly string[]): string =>
  tokens.map((token) => `:where([${name}~="${token}"])`).join("");

/** A layer rank of `ids` ids: the most significant part of specificity, which sorts as the cascade sorts layers. */
const rankTest = (ids: number): string =>
  ids > 0 ? `:not(${RANK_ID.repeat(ids)})` : "";

const ID_SIGN = /#/gu;
/** At least as many ids as a selector's specificity counts: each id is a `#`. */
const idsIn = (selector: string): number =>
  (selector.match(ID_SIGN) ?? []).length;

/**
 * Each cascade layer's place, from the order the browser gives
 * (tune-layers.ts), weakest first: normal declarations with unlayered ones
 * past every layer, important ones with unlayered ones under every layer.
 * A place times {@link Ranks.stride} is a rank's ids.
 */
interface Ranks {
  important: Map<string, number>;
  normal: Map<string, number>;
  /** One past the most ids a copied selector carries. */
  stride: number;
  /** Why no layered rule can be copied (a sheet Tune can't read may order the layers); null where they can. */
  unranked: string | null;
}

const normalPlace = (ranks: Ranks, layer: string): number | undefined =>
  layer === "" ? ranks.normal.size : ranks.normal.get(layer);
const importantPlace = (ranks: Ranks, layer: string): number | undefined =>
  layer === "" ? 0 : ranks.important.get(layer);

/** Each nesting chain's whole selector: the selectors of the style rules an entry nests in, folded outermost first ({@link wholeOf}); null for none. */
const outers = new Map<string, string | null>();
function outerOf(nested: readonly string[]): string | null {
  if (nested.length === 0) {
    return null;
  }
  const key = nested.join("\u0000");
  let outer = outers.get(key);
  if (outer === undefined) {
    outer = nested.reduce<string | null>(
      (parent, selector) => wholeOf(selector, parent),
      null
    );
    outers.set(key, outer);
  }
  return outer;
}

/**
 * A nested rule under `@scope` (Chromium, whose probe sheet keeps the
 * wrapper) made whole with its scope's root named: a top-level selector
 * there is relative to `:scope`, and once nested in `:is()` that relation
 * would be lost.
 */
function scopedWhole(nested: readonly string[], selector: string): string {
  const [first = "", ...rest] = nested;
  const top = SCOPE_ROOT_NAME.test(first) ? first : `:scope ${first}`;
  return wholeOf(
    selector,
    rest.reduce((parent, one) => wholeOf(one, parent), top)
  );
}

/** A complex selector of an entry's own made whole through the rules it nests in (`outer`, {@link outerOf}), its scope's root named where Chromium keeps the scope's wrapper. */
function madeWhole(
  entry: Entry,
  selector: string,
  outer: string | null
): string {
  if (entry.scopes.length > 0 && entry.nested.length > 0 && WRAPS_SCOPES) {
    return scopedWhole(entry.nested, selector);
  }
  return outer === null ? selector : wholeOf(selector, outer);
}

/** A scope root's selector made one Tune writes flat: `:scope` a class no element carries left out (its specificity kept), `&` any element (none). */
const SCOPE_PSEUDO = /:scope\b/giu;
const NESTING = /&/gu;
const rootless = (selector: string): string =>
  selector
    .replace(SCOPE_PSEUDO, ":not(.cawco-scope)")
    .replace(NESTING, ":where(*)");

/** Where a probe rule stands: the wrappers it opens and closes, and the condition tokens it carries in their place. */
interface Place {
  close: string;
  /** Whether a container condition stands round it, as a wrapper or a token. */
  contained: boolean;
  open: string;
  tokens: Condition[];
}

/** A selector as a build for `readFor` copies it: at rest for a pick, as it stands for a drawing. */
export const copiedFor = (readFor: ReadFor, selector: string): string =>
  readFor === "pick" ? atRest(selector) : selector;

/** One complex selector of an entry as its probe rules copy it. */
interface Copy {
  key: string;
  /** The selector as it is copied ({@link copiedFor}), made whole. */
  rest: string;
  /** Its shape, for the stand-ins' twins. */
  shape: Shape;
  /** The token that decides its `@scope` (Firefox, WebKit). */
  token: Condition | null;
}

/** The probe sheet being written from the walk's rules: its declarations, its parts' text and what it indexes. */
class Writing {
  readonly allCustoms = new Set<string>();
  readonly readBy = new Map<string, Set<string>>();
  readonly reads = new Map<string, Set<string>>();
  readonly declarations: Declaration[] = [];
  readonly keys = new Set<string>([ANY_KEY]);
  readonly notCopied = new Map<string, Entry[]>();
  readonly parts: Part[] = [];
  slot: Built["slot"] = null;
  utilities: string | null = null;
  readonly widths = new Map<string, Entry[]>();
  readonly pointed = new Map<string, Entry[]>();
  readonly byName = new Map<string, Entry[]>();
  readonly scoped = new Map<string, Entry[]>();
  readonly standNotCopied = new Map<string, Entry[]>();
  readonly conditions: Condition[] = [];
  readonly conditionsOf = new Map<string, Condition[]>();
  readonly bodyConditions: Condition[] = [];
  private readonly covers: Built["covers"];
  private readonly customs: ReadonlySet<string>;
  private readonly quirks: boolean;
  private readonly shadow: boolean;
  private readonly generation: number;
  private readonly ranks: Ranks;
  private readonly readFor: ReadFor;
  private readonly stand: Stand | null;
  private readonly standClasses: {
    body: Set<string>;
    root: Set<string>;
  } | null;
  private readonly view: Window & typeof globalThis;
  private readonly containers = new Map<string, Condition>();
  private readonly scopeTokens = new Map<CSSScopeRule, number>();
  private readonly scopeConditions = new Map<string, Condition>();
  private readonly places = new WeakMap<
    readonly Frame[],
    Place | null | { uncopyable: string }
  >();
  /** The part being written: its text's pieces, joined once as it closes, so no rule's text is a string of its own. */
  private readonly pieces: string[] = [];
  private entries: number[] = [];
  private styleRules = 0;
  /** The characters of the part being written. */
  private chars = 0;

  constructor(options: {
    covers: Built["covers"];
    customs: ReadonlySet<string>;
    generation: number;
    quirks: boolean;
    ranks: Ranks;
    readFor: ReadFor;
    shadow: boolean;
    stand: Stand | null;
    view: Window & typeof globalThis;
  }) {
    this.covers = options.covers;
    this.customs = options.customs;
    this.quirks = options.quirks;
    this.shadow = options.shadow;
    this.generation = options.generation;
    this.ranks = options.ranks;
    this.readFor = options.readFor;
    this.stand = options.stand;
    this.view = options.view;
    this.standClasses = options.stand
      ? {
          root: new Set(options.stand.root.classes.split(CLASS_GAP)),
          body: new Set(options.stand.body.classes.split(CLASS_GAP)),
        }
      : null;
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

  /** A rule's declarations indexed ({@link indexed}), in steps by the clock alone: a theme's rule holds a hundred. */
  private *indexedSteps(
    items: readonly Item[],
    entry: Entry,
    pointed: boolean
  ): Steps<Declaration[]> {
    const decls: Declaration[] = [];
    for (const [at, item] of items.entries()) {
      if (at > 0 && stepSpent()) {
        yield;
      }
      const d = this.indexed(item, entry, pointed);
      if (d) {
        decls.push(d);
      }
    }
    return decls;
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
        if (!item.name.startsWith("--")) {
          this.readBy.set(
            name,
            (this.readBy.get(name) ?? new Set()).add(entry.whole)
          );
        }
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
    this.chars += text.length;
  }

  /** The part being written closed: at its end, or once it holds {@link PART_RULES} entries or {@link PART_CHARS} characters. */
  close(atEnd: boolean): void {
    if (
      this.entries.length === 0 ||
      !(atEnd || this.entries.length >= PART_RULES || this.chars >= PART_CHARS)
    ) {
      return;
    }
    this.parts.push({
      entries: this.entries,
      styleRules: this.styleRules,
      text: this.pieces.join(""),
    });
    this.pieces.length = 0;
    this.chars = 0;
    this.entries = [];
    this.styleRules = 0;
  }

  /** A container condition's token (WebKit), one per distinct condition. */
  private container(text: string): Condition {
    let condition = this.containers.get(text);
    if (!condition) {
      condition = {
        entries: new Map(),
        kind: "container",
        scope: null,
        text,
        token: `c${this.containers.size}`,
      };
      this.containers.set(text, condition);
      this.conditions.push(condition);
    }
    return condition;
  }

  /** An `@scope` rule's token for elements in scope below a root, or for its roots (Firefox, WebKit). */
  private scopeOf(scope: CSSScopeRule, kind: Condition["kind"]): Condition {
    let number = this.scopeTokens.get(scope);
    if (number === undefined) {
      number = this.scopeTokens.size;
      this.scopeTokens.set(scope, number);
    }
    const token = `s${number}${kind === "scope-root" ? "r" : "w"}`;
    let condition = this.scopeConditions.get(token);
    if (!condition) {
      condition = { entries: new Map(), kind, scope, text: "", token };
      this.scopeConditions.set(token, condition);
      this.conditions.push(condition);
    }
    return condition;
  }

  /**
   * Where the probe rules of a rule in `frames` stand: `@media` kept as a
   * wrapper, `@supports` decided now (null where it fails: the rule never
   * applies), layers ranked, `@container` and `@scope` wrappers kept where
   * the engine adds them for free and tokens in their place elsewhere
   * (a scope's are each complex selector's, {@link scopeCopy}).
   */
  private placeOf(
    frames: readonly Frame[]
  ): Place | null | { uncopyable: string } {
    const had = this.places.get(frames);
    if (had !== undefined) {
      return had;
    }
    const place: Place = { open: "", close: "", contained: false, tokens: [] };
    let out: Place | null | { uncopyable: string } = place;
    for (const frame of frames) {
      const met =
        frame.kind === "group" ? this.framed(frame.text, place) : true;
      if (met !== true) {
        out = met;
        break;
      }
    }
    this.places.set(frames, out);
    return out;
  }

  /** One group rule round a probe rule added to `place`: true where it is kept or needs nothing; null where it never holds now; why where it can't be copied. */
  private framed(
    text: string,
    place: Place
  ): true | null | { uncopyable: string } {
    const [, kind = "", prelude = ""] = text.match(GROUP_RULE) ?? [];
    switch (kind) {
      case "layer":
        return true;
      case "supports":
        return supportsHolds(this.view, prelude) ? true : null;
      case "media":
        break;
      case "container":
        place.contained = true;
        if (!WRAPS_CONTAINERS) {
          place.tokens.push(this.container(prelude));
          return true;
        }
        break;
      case "scope":
        if (!WRAPS_SCOPES) {
          return true;
        }
        break;
      default:
        return { uncopyable: `group rule ${text}` };
    }
    place.open += `${text} { `;
    place.close += " }";
    return true;
  }

  /**
   * A complex selector under `@scope` where the engine doesn't add one for
   * free (Firefox, WebKit), written flat with the token of its relation to
   * the scope: one compound and no root named, matched in scope below a
   * root (a scoped selector is relative to `:scope`); the root named as a
   * simple selector of the one compound, or declarations straight in the
   * body, matched on a root. Anything else can't be decided this way.
   */
  private scopeCopy(
    entry: Entry,
    selector: string
  ): { selector: string; token: Condition } | { uncopyable: string } {
    const [scope] = entry.scopes;
    if (!scope || entry.scopes.length > 1) {
      return { uncopyable: "an @scope in an @scope" };
    }
    if (
      SCOPE_ROOT_NAME.test(scope.start ?? "") ||
      SCOPE_ROOT_NAME.test(scope.end ?? "")
    ) {
      return { uncopyable: "an @scope whose bounds name a root" };
    }
    if (entry.nested.length > 0) {
      return { uncopyable: "a nested rule under @scope" };
    }
    if (entry.kind === "nested" && entry.selector === SCOPE_ROOT) {
      return {
        selector: ":where(*)",
        token: this.scopeOf(scope, "scope-root"),
      };
    }
    const shape = shapeOf(selector);
    if (shape.scope === "inner") {
      return { uncopyable: "an @scope rule that names its root inside" };
    }
    if (shape.scope === "subject") {
      return {
        selector: rootless(selector),
        token: this.scopeOf(scope, "scope-root"),
      };
    }
    if (shape.ancestors + shape.siblings > 0) {
      return { uncopyable: "an @scope rule of more than one compound" };
    }
    return { selector, token: this.scopeOf(scope, "scope-within") };
  }

  /** Whether a twin of a rule of `shape` is written for `<html>`'s and `<body>`'s stand-ins: a subject they could be now, by its tag, classes, ids and place. Each class and id that decided it is kept, so a change of one on them makes the build stale. */
  private twinsOf(shape: Shape): { body: boolean; root: boolean } {
    if (!(this.stand && this.standClasses)) {
      return { body: false, root: false };
    }
    const rootShape =
      (shape.tag === null || shape.tag === "*" || shape.tag === "html") &&
      shape.ancestors === 0 &&
      shape.siblings === 0;
    const bodyShape =
      (shape.tag === null || shape.tag === "*" || shape.tag === "body") &&
      !shape.root &&
      shape.ancestors <= 1;
    if (!(rootShape || bodyShape)) {
      return { body: false, root: false };
    }
    if (this.quirks) {
      // Classes and ids match without case: every twin of the shape.
      return { body: bodyShape, root: rootShape };
    }
    const { deciding } = this.stand;
    for (const one of shape.classes) {
      deciding.classes.add(one);
    }
    for (const one of shape.ids) {
      deciding.ids.add(one);
    }
    const { body, root } = this.standClasses;
    return {
      root:
        rootShape &&
        shape.classes.every((one) => root.has(one)) &&
        shape.ids.every((one) => one === this.stand?.root.id),
      body:
        bodyShape &&
        shape.classes.every((one) => body.has(one)) &&
        shape.ids.every((one) => one === this.stand?.body.id),
    };
  }

  /** The slot's two rules where the walk found the end of the utilities block (3.2 a.10), or at the {@link WEAKEST_SLOT}: a trial attribute in a class's place, the same additions as every probe rule, every longhand's probe. */
  addSlot(found: Extract<Found, { kind: "slot" }>, number: number): void {
    const place = this.placeOf(found.frames);
    const normal = normalPlace(this.ranks, found.layer);
    const important = importantPlace(this.ranks, found.layer);
    if (
      !place ||
      "uncopyable" in place ||
      normal === undefined ||
      important === undefined ||
      (found.layer && this.ranks.unranked)
    ) {
      return;
    }
    const entry: Entry = {
      conditions: [],
      copied: true,
      importantRank: important * this.ranks.stride,
      keys: [ANY_KEY],
      kind: "style",
      layer: found.layer,
      nested: [],
      number,
      rank: normal * this.ranks.stride,
      reason: null,
      rule: null,
      scoped: null,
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
    const slot = {
      important: made("important"),
      normal: made("normal"),
      placed: found !== WEAKEST_SLOT,
    };
    this.slot = slot;
    this.utilities = found.sheet;
    const mark = markOf(ANY_KEY, this.generation);
    const tokens = place.tokens.map((one) => one.token);
    for (const [d, token, rank] of [
      [slot.normal, "n", entry.rank],
      [slot.important, "i", entry.importantRank],
    ] as const) {
      const value = probeValue(d);
      this.put(
        `${place.open}[${TRIAL}~="${token}"][${mark}]${tokenTest(mark, tokens)}:not([${offOf(number)}])${rankTest(rank)} { `
      );
      this.put(LONGHANDS.map((one) => `${headOf(one)}${value}`).join("; "));
      this.put(` }${place.close}\n`);
      this.styleRules += 1;
    }
    this.keyed(ANY_KEY, place.tokens);
    this.entries.push(number);
    this.close(false);
  }

  /** The conditions a probe rule filed under `key` carries: a pick decides them on an element that carries the key. */
  private keyed(key: string, conditions: readonly Condition[]): void {
    if (conditions.length === 0) {
      return;
    }
    const list = this.conditionsOf.get(key) ?? [];
    for (const one of conditions) {
      if (!list.includes(one)) {
        list.push(one);
      }
    }
    this.conditionsOf.set(key, list);
  }

  /** One page rule's tracked declarations, and its probe rules or why it can't be copied; a long selector list read a complex selector a step. */
  *addRule(found: FoundRule): Steps<void> {
    const { entry, items, frames } = found;
    const pointed =
      this.readFor === "pick" &&
      (yield* atRestSteps(entry.whole)) !== entry.whole;
    const decls = yield* this.indexedSteps(items, entry, pointed);
    if (decls.length === 0) {
      return;
    }
    const made = entry.copied
      ? yield* this.probeRules(entry, frames, decls)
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
    for (const key of entry.keys) {
      this.keys.add(key);
    }
    for (const d of decls) {
      for (const condition of made.conditions) {
        listUnder(condition.entries, d.name, entry);
      }
      if (engine === "webkit") {
        listUnder(this.byName, d.name, entry);
      }
      if (entry.scoped) {
        listUnder(this.scoped, d.name, entry);
      }
    }
    this.entries.push(entry.number);
    this.close(false);
  }

  /**
   * One entry's probe rules written into the part: for each importance it
   * declares, each group of flows whose probes are alike and each complex
   * selector, a rule at its layer's rank, and its stand-ins' twins; null
   * where it never styles an element itself or never applies now,
   * `uncopyable` where it can't be copied. Every complex selector is read
   * first, so an entry that can't be copied writes nothing.
   */
  private *probeRules(
    entry: Entry,
    frames: readonly Frame[],
    decls: readonly Declaration[]
  ): Steps<{ conditions: Condition[] } | null | { uncopyable: string }> {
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
    const list = yield* this.coveredOf(entry, subjects.list);
    const place = this.placeOf(frames);
    if (!place || "uncopyable" in place) {
      return place;
    }
    if (entry.layer && this.ranks.unranked) {
      return { uncopyable: this.ranks.unranked };
    }
    const normal = normalPlace(this.ranks, entry.layer);
    const important = importantPlace(this.ranks, entry.layer);
    if (normal === undefined || important === undefined) {
      // A layer declared only under a condition that fails now: neither it nor the rule applies.
      return null;
    }
    const { stride } = this.ranks;
    const most = Math.max(
      decls.some((d) => !d.important) ? normal : 0,
      decls.some((d) => d.important) ? important : 0
    );
    const copies = yield* this.copiesOf(entry, list, most * stride);
    if (!Array.isArray(copies)) {
      return copies;
    }
    entry.rank = normal * stride;
    entry.importantRank = important * stride;
    entry.keys = [...new Set(copies.map((one) => one.key))];
    if (copies.some((one) => one.token)) {
      entry.scoped = copies.flatMap((one) =>
        one.token ? [{ selector: one.rest, token: one.token.token }] : []
      );
    }
    const conditions = [...place.tokens];
    for (const one of copies) {
      if (one.token && !conditions.includes(one.token)) {
        conditions.push(one.token);
      }
    }
    yield* this.write(entry, decls, place, copies);
    return { conditions };
  }

  /** Of an entry's complex selectors, those that can style what the build is made for: a list of a dozen kinds of control is asked of one. */
  private *coveredOf(
    { nested }: Entry,
    list: readonly Subject[]
  ): Steps<readonly Subject[]> {
    const { covers } = this;
    if (!covers) {
      return list;
    }
    const out: Subject[] = [];
    for (const one of list) {
      const keys = yield* carriersOf(one, nested, this.quirks, this.shadow);
      if (keys.some((key) => covers.keys.has(key))) {
        out.push(one);
      }
    }
    return out;
  }

  /** Each complex selector of an entry as its probe rules copy it; why it can't be copied where one can't. `rankIds` is the most ids its rank adds. A few selectors a step: each is parsed by the engine, and a rule of hundreds of them (a utility's variants in one list) took 9 ms of one step in WebKit. */
  private *copiesOf(
    entry: Entry,
    subjects: readonly Subject[],
    rankIds: number
  ): Steps<Copy[] | { uncopyable: string }> {
    const outer = outerOf(entry.nested);
    const copies: Copy[] = [];
    for (const [at, one] of subjects.entries()) {
      if (at > 0 && startsStep(at)) {
        yield;
      }
      let selector = madeWhole(entry, one.text, outer);
      let token: Condition | null = null;
      if (entry.scopes.length > 0 && !WRAPS_SCOPES) {
        const scoped = this.scopeCopy(entry, selector);
        if ("uncopyable" in scoped) {
          return scoped;
        }
        ({ selector, token } = scoped);
      }
      const rest = copiedFor(this.readFor, selector);
      if (!supportsSelector(this.view, rest)) {
        return { uncopyable: "a selector the engine takes only outside :is()" };
      }
      if (rankIds + idsIn(rest) > MOST_IDS) {
        return { uncopyable: "a layer rank past 255 ids" };
      }
      copies.push({
        key: one.key,
        rest,
        token,
        shape: shapeOf(rest),
      });
    }
    return copies;
  }

  /** An entry's probe rules written into the part, a few copies a step. */
  private *write(
    entry: Entry,
    decls: readonly Declaration[],
    place: Place,
    copies: readonly Copy[]
  ): Steps<void> {
    const twins = copies.map((one) => this.twinsOf(one.shape));
    const scoped = entry.scopes.length > 0;
    if (scoped && twins.some((one) => one.root || one.body)) {
      // No twin of a rule under `@scope`: where one stands on `<html>` or `<body>`, the read can't say.
      for (const d of decls) {
        listUnder(this.standNotCopied, d.name, entry);
      }
    }
    for (const important of [false, true]) {
      const own = decls.filter((d) => d.important === important);
      const tail = `:not([${offOf(entry.number)}])${rankTest(important ? entry.importantRank : entry.rank)}`;
      const blocks = own.length > 0 ? blocksOf(own, own.map(probeValue)) : [];
      for (const [block, flows] of blocks.filter(([one]) => one !== "")) {
        yield* this.writeBlock(copies, scoped ? null : twins, place, {
          block,
          flows,
          tail,
        });
      }
    }
  }

  /** One block of probes written for each copy, with its twins where `twins` are written; a few copies a step. */
  private *writeBlock(
    copies: readonly Copy[],
    twins: readonly { body: boolean; root: boolean }[] | null,
    place: Place,
    {
      block,
      flows,
      tail,
    }: { block: string; flows: readonly Flow[]; tail: string }
  ): Steps<void> {
    for (const [at, copy] of copies.entries()) {
      if (at > 0 && startsStep(at)) {
        yield;
      }
      this.writeCopy(copy, place, flows, tail, block);
      if (twins) {
        this.writeTwins(twins[at], copy, place, flows, tail, block);
      }
    }
  }

  /** One complex selector's probe rule for `flows`, its leave-out and rank `tail` and its `block` of probes. */
  private writeCopy(
    copy: Copy,
    place: Place,
    flows: readonly Flow[],
    tail: string,
    block: string
  ): void {
    const mark = markOf(copy.key, this.generation);
    const conditions = copy.token
      ? [...place.tokens, copy.token]
      : place.tokens;
    const tokens = conditions.map((one) => one.token);
    this.put(
      `${place.open}:is(${copy.rest}, :not(*))[${mark}]${flowTest(mark, flows)}${tokenTest(mark, tokens)}${tail} { ${block} }${place.close}\n`
    );
    this.styleRules += 1;
    this.keyed(copy.key, conditions);
  }

  /** A complex selector's twins on `<html>`'s and `<body>`'s stand-ins, where they could be its subject. */
  private writeTwins(
    twin: { body: boolean; root: boolean } | undefined,
    copy: Copy,
    place: Place,
    flows: readonly Flow[],
    tail: string,
    block: string
  ): void {
    const stand = standOf(this.generation);
    // `<html>` has no ancestor to query: a rule under `@container` never applies to it.
    if (twin?.root && !place.contained) {
      this.put(
        `${place.open}:root:is(${copy.rest}, :not(*)) > ${ROOT_STAND}[${stand}]${flowTest(stand, flows)}${tail} { ${block} }${place.close}\n`
      );
      this.styleRules += 1;
    }
    if (!twin?.body) {
      return;
    }
    // `<body>`'s stand-in is its sibling, so it queries the containers `<body>` does.
    const tokens = place.tokens.map((one) => one.token);
    this.put(
      `${place.open}body:is(${copy.rest}, :not(*)) ~ ${BODY_STAND}[${stand}]${flowTest(stand, flows)}${tokenTest(stand, tokens)}${tail} { ${block} }${place.close}\n`
    );
    this.styleRules += 1;
    for (const one of place.tokens) {
      if (!this.bodyConditions.includes(one)) {
        this.bodyConditions.push(one);
      }
    }
  }
}

/** What `@supports` conditions say in a window, asked once each for the page's life. */
const supportsKept = new WeakMap<Window, Map<string, boolean>>();
function supportsHolds(
  view: Window & typeof globalThis,
  condition: string
): boolean {
  let kept = supportsKept.get(view);
  if (!kept) {
    kept = new Map();
    supportsKept.set(view, kept);
  }
  let holds = kept.get(condition);
  if (holds === undefined) {
    try {
      holds = view.CSS.supports(condition);
    } catch {
      holds = false;
    }
    kept.set(condition, holds);
  }
  return holds;
}

/** The classes and ids `<html>` and `<body>` carry now. */
function standNow(doc: Document): Stand {
  return {
    root: {
      classes: doc.documentElement.className,
      id: doc.documentElement.id,
    },
    body: { classes: doc.body?.className ?? "", id: doc.body?.id ?? "" },
    deciding: { classes: new Set(), ids: new Set() },
  };
}

/** The media queries round the first declaration of each layer name a build orders, with what each says now. */
function layerMediaOf(
  view: Window & typeof globalThis,
  layers: readonly LayerDeclaration[]
): Built["layerMedia"] {
  const first = new Set<string>();
  const queries = new Set<string>();
  for (const { conditions, name } of layers) {
    if (first.has(name)) {
      continue;
    }
    first.add(name);
    for (const one of conditions) {
      if (one.startsWith("@media")) {
        queries.add(one.slice("@media".length).trim());
      }
    }
  }
  return [...queries].map((query) => {
    const list = view.matchMedia(query);
    return { list, matches: list.matches };
  });
}

/** A root's sheets walked, as of `version` and `edits` ({@link Built.edits}). */
interface Walked {
  edits: number;
  version: Version;
  walk: Walk;
}

/** A walk a drawing's builds are made of, for as long as its sheets stand: what is asked of changes far more often. */
interface Filed extends Walked {
  /** Its rules by the keys one of which every element they style carries. */
  byKey: ReadonlyMap<string, readonly FoundRule[]>;
}

/** `walked`'s rules filed for a drawing's builds, one a step. */
function* filedSteps(root: Root, walked: Walked): Steps<Filed> {
  const shadow = !isA(root, "Document");
  const quirks = docOf(root).compatMode === "BackCompat";
  const { found } = walked.walk;
  const byKey = new Map<string, FoundRule[]>();
  for (const [at, one] of found.entries()) {
    if (startsStep(at)) {
      yield;
    }
    if (one.kind === "rule") {
      const { copied, nested, selector } = one.entry;
      const keys = copied
        ? yield* carriersSteps(selector, nested, quirks, shadow)
        : [ANY_KEY];
      for (const key of new Set(keys)) {
        listUnder(byKey, key, one);
      }
    }
  }
  return { ...walked, byKey };
}

/** The walk of a root's sheets as steps: every rule that declares a tracked name, every layer declaration. The version is taken first: a sheet that changes while a sliced build runs makes the result stale at once. */
function* walkSteps(
  root: Root,
  readFor: ReadFor
): Steps<{ version: Version; walk: Walk }> {
  const version = versionOf(root);
  const walk = new Walk(readFor);
  for (const { sheet } of version.sheets) {
    if (sheet.disabled) {
      continue;
    }
    // A sheet's own media (`<style media>`, `<link media>`) is a wrapping block.
    const media = sheet.media.mediaText;
    try {
      yield* walk.visit(sheet, {
        sheet,
        layer: "",
        parent: null,
        reason: null,
        scopes: [],
        nested: [],
        conditions: media ? [`@media ${media}`] : [],
        frames: media ? [{ kind: "group", text: `@media ${media}` }] : [],
      });
    } catch {
      walk.unread.push(sheet.href ?? "a sheet");
      const node = sheet.ownerNode;
      if (isA(node, "HTMLLinkElement")) {
        walk.unreadLinks.push(node);
      }
    }
  }
  return { version, walk };
}

/** The probe sheet's text in parts, and every page sheet's names that matter, from a walk and the layers' places. */
function* finish(options: {
  covers: Built["covers"];
  edits: number;
  extra: Iterable<string>;
  /** The walk's rules it is made of. */
  found: readonly Found[];
  generation: number;
  ranks: Omit<Ranks, "stride">;
  readFor: ReadFor;
  root: Root;
  version: Version;
  view: Window & typeof globalThis;
  walk: Walk;
}): Steps<{ built: Built; parts: Part[] }> {
  const { covers, edits, found, readFor, root, walk, view } = options;
  const doc = isA(root, "Document") ? root : root.ownerDocument;
  const customs = yield* closureOf(found, readFor, [
    ...options.extra,
    ...(readFor === "pick" ? yield* pointedSteps(found) : []),
  ]);
  let ids = 0;
  for (const one of found) {
    if (one.kind === "rule") {
      ids = Math.max(ids, idsIn(one.entry.whole));
    }
  }
  const stand = isA(root, "Document") ? standNow(doc) : null;
  const writing = new Writing({
    covers,
    customs,
    generation: options.generation,
    quirks: doc.compatMode === "BackCompat",
    ranks: { ...options.ranks, stride: ids + 1 },
    readFor,
    shadow: !isA(root, "Document"),
    stand,
    view,
  });
  // Nothing is tried on a drawing.
  if (readFor === "pick" && !found.some((one) => one.kind === "slot")) {
    writing.addSlot(WEAKEST_SLOT, walk.nextNumber());
  }
  for (let index = 0; index < found.length; index += 1) {
    if (startsStep(index)) {
      yield;
    }
    const one = found[index];
    if (one?.kind === "slot") {
      writing.addSlot(one, walk.nextNumber());
    } else if (one) {
      yield* writing.addRule(one);
    }
  }
  writing.close(true);
  // Every tracked custom property has its slot, declared or not: a read of an undeclared one is empty, never an error.
  for (const one of customs) {
    probeOf(one);
  }
  return {
    parts: writing.parts,
    built: {
      allCustoms: [...writing.allCustoms],
      attributes: walk.attributes,
      bodyConditions: writing.bodyConditions,
      classTests: walk.classTests.all(),
      byName: writing.byName,
      conditions: writing.conditions,
      conditionsOf: writing.conditionsOf,
      covers,
      customs,
      declarations: writing.declarations,
      edits,
      generation: options.generation,
      highlights: walk.highlights,
      keys: writing.keys,
      layerMedia: layerMediaOf(view, walk.layers),
      nonInheriting: walk.nonInheriting,
      notCopied: writing.notCopied,
      pointed: writing.pointed,
      readBy: writing.readBy,
      readFor,
      reads: writing.reads,
      root,
      scoped: writing.scoped,
      slot: writing.slot,
      stand,
      standNotCopied: writing.standNotCopied,
      unread: walk.unread,
      utilities: writing.utilities,
      version: options.version,
      widths: writing.widths,
    },
  };
}

/** A custom property a value reads. */
const VAR_READ = /var\(\s*(--[\w-]+)/gu;

/** The custom properties a declaration's value reads. */
export const readsIn = (value: string): string[] =>
  [...value.matchAll(VAR_READ)].map((one) => one[1] ?? "");

const OFF_NUMBER = /data-cawco-(?:\d+-)?o(\d+)\]/u;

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

const docOf = (root: Root): Document =>
  isA(root, "Document") ? root : root.ownerDocument;

/** The flow token an element carries: its computed writing mode and direction. */
const flowTokenOf = (el: Element): Flow => {
  const style = getComputedStyle(el);
  return flowOf(style.writingMode, style.direction);
};

/** An element's flow where it is a size or named container in the page now; null where it is neither, or has left the page. */
const containerFlow = (el: Element): Flow | null => {
  const style = getComputedStyle(el);
  return el.isConnected &&
    (style.containerType !== "normal" || style.containerName !== "none")
    ? flowOf(style.writingMode, style.direction)
    : null;
};

/** An element's parent in the flat tree: a slotted element's slot, a shadow root's child's host. */
export const flatParent = (el: Element): Element | null => {
  if (el.assignedSlot) {
    return el.assignedSlot;
  }
  if (el.parentElement) {
    return el.parentElement;
  }
  const up = el.parentNode;
  return up && isA(up, "ShadowRoot") ? up.host : null;
};

/** The keys an element carries: its tag's, its id's and its classes'. */
export const keysOf = (el: Element): string[] => [
  tagKey(el.localName),
  ...(el.id ? [idKey(el.id)] : []),
  ...Array.from(el.classList, classKey),
];

/** The keys an element carries that some probe rule of its root is filed under. */
export const keysOn = (el: Element, keys: ReadonlySet<string>): string[] => [
  ANY_KEY,
  ...keysOf(el).filter((key) => keys.has(key)),
];

const FLEX_OR_GRID = /\b(?:flex|grid)\b/u;

/** WebKit's cost of a held style debt per element under the element holding it, ms: the dashboard's shell row resolved its 14,474 descendants in 894 to 912 ms on its first restyle (E5, 400 rows more, Playwright's WebKit 27.2): 0.063 ms each. */
const DEBT_MS_PER_ELEMENT = 0.063;
/** Our margin over that rate: another page's elements may cost more to resolve. */
const DEBT_MARGIN = 2;
/** A task of Tune's at most in WebKit, ms (plan v3 §7: 12.5 ms at 1×). */
const TASK_BUDGET_MS = 12.5;
/** The marking step's own cost before any debt, ms: its marks set and the restyle they cause, 4.3 to 6.4 ms in WebKit's first picks of the dashboard with 400 rows more (`read: mark` and `read: restyle`, one task). */
const MARKING_MS = 6.5;
/** The most elements one marking may resolve paying the page's debts: what the marking's task has left under {@link TASK_BUDGET_MS} at the measured rate with its margin, (12.5 − 6.5) / (0.063 × 2) = 47. */
export const DEBT_BOUND = Math.floor(
  (TASK_BUDGET_MS - MARKING_MS) / (DEBT_MS_PER_ELEMENT * DEBT_MARGIN)
);

/** How many elements stand under `el`, its shadow trees' included, counted only to `limit + 1`. */
function countUnder(el: Element, limit: number): number {
  let count = 0;
  const work: Element[] = [el];
  for (let at = work.pop(); at && count <= limit; at = work.pop()) {
    for (
      let child = at.firstElementChild;
      child;
      child = child.nextElementSibling
    ) {
      count += 1;
      work.push(child);
    }
    const inner = at.shadowRoot?.firstElementChild;
    for (let child = inner; child; child = child.nextElementSibling) {
      count += 1;
      work.push(child);
    }
  }
  return count;
}

/** Which of WebKit's style debts `el` holds: a listener region type it gained after it was styled, the `::selection` a `display: contents` element in a flex or grid box re-makes; `unknown` in a framed document whose listeners nothing of Tune's heard; null for none. */
function debtOf(
  el: Element,
  built: Built,
  styleOf: (el: Element) => CSSStyleDeclaration
): "listener" | "contents" | "unknown" | null {
  const view = el.ownerDocument.defaultView;
  if (view && view !== view.top) {
    const debts = debtsOf(view);
    if (!debts) {
      return "unknown";
    }
    if (debts.holds(el)) {
      return "listener";
    }
  }
  if (!built.highlights || styleOf(el).display !== "contents") {
    return null;
  }
  for (let up = flatParent(el); up; up = flatParent(up)) {
    const { display } = styleOf(up);
    if (display !== "contents") {
      return FLEX_OR_GRID.test(display) ? "contents" : null;
    }
  }
  return null;
}

/**
 * Whether Tune leaves `el` unmarked, and a read answers for it from the
 * selectors alone or `unseen`: the one place WebKit's marking rule is
 * decided. A mark on an element that holds a debt of the page's own style
 * restyles the element's whole subtree, and a pick never stalls paying it.
 * In WebKit, an element holds one where:
 * - it is of a framed document and gained a listener region type after it
 *   was styled (listener-debts.ts); in a framed document whose listeners
 *   nothing of Tune's heard, any element may, which can't be seen;
 * - it is `display: contents` in a flex or grid box, on a page with an
 *   author highlight rule: painting an ellipsis caches a `::selection`
 *   style on every ancestor, made with no parent box
 *   (StyleResolver `parentHighlightStyleIgnoringPendingUpdate`), and such
 *   an element's next restyle makes it again with the box and takes the
 *   difference for one that restyles every descendant
 *   (StyleTreeResolver `resolveElement`).
 *
 * A debt whose subtree fits in what is `left` of one marking's
 * {@link DEBT_BOUND} is paid by the mark, a few microseconds an element,
 * taken off `left`, and the element put in `paid`, which a read marks in a
 * task of its own ahead of the rest; a larger one leaves the element
 * unmarked. `styleOf` reads an element's computed style, read clean, before
 * any mark. A drawing's read marks every element, and pays: no press waits
 * on it.
 */
export function unmarkable(
  el: Element,
  built: Built,
  styleOf: (el: Element) => CSSStyleDeclaration,
  budget: { left: number; paid?: Element[] }
): boolean {
  if (engine !== "webkit" || built.readFor === "drawing") {
    return false;
  }
  const debt = debtOf(el, built, styleOf);
  if (debt === null) {
    return false;
  }
  if (debt === "unknown") {
    return true;
  }
  const under = countUnder(el, budget.left);
  if (under > budget.left) {
    return true;
  }
  budget.left -= under;
  budget.paid?.push(el);
  return false;
}

/** The glide's transition (3.5a.8): pushed with a document's first install, so a drawing never adds a sheet. */
let glideText = "";
/** Sets the glide's rule text, which every document's install pushes with its probe sheet. */
export const glideRule = (text: string): void => {
  glideText = text;
};

/** `<html>`'s and `<body>`'s stand-ins in a document. */
interface Stands {
  body: HTMLElement;
  root: HTMLElement;
}
const stands = new WeakMap<Document, Stands>();

/** The element whose style holds `el`'s probes: `<html>`'s or `<body>`'s stand-in for those two, which are never marked; the element itself for any other. Its leave-out and trial attributes go on it too. */
export function probeHostOf(el: Element): Element {
  const doc = el.ownerDocument;
  if (el !== doc.documentElement && el !== doc.body) {
    return el;
  }
  const pair = stands.get(doc);
  if (!pair) {
    return el;
  }
  return el === doc.documentElement ? pair.root : pair.body;
}

/** Both stand-ins under `<html>`, after `<body>`: put back where the page moved or took them out (a script that strips what it doesn't know), before a read. */
export function keepStandIns(doc: Document): void {
  const pair = stands.get(doc);
  if (!pair) {
    return;
  }
  const html = doc.documentElement;
  for (const stand of [pair.root, pair.body]) {
    if (stand.parentNode !== html || !afterBody(doc.body, stand)) {
      html.append(stand);
    }
  }
}

/** Whether `stand` follows `body` among `<html>`'s children, or no `<body>` of `<html>`'s own stands before it to be followed. */
function afterBody(body: HTMLElement | null, stand: Element): boolean {
  if (body?.parentNode !== stand.parentNode) {
    return true;
  }
  for (let at = body?.nextElementSibling; at; at = at.nextElementSibling) {
    if (at === stand) {
      return true;
    }
  }
  return false;
}

/** The stand-ins' values in build generation `generation`: `<html>`'s flow, and `<body>`'s flow with the tokens of its conditions that hold (WebKit); set where they changed. */
export function standValues(
  doc: Document,
  generation: number,
  root: string,
  body: string
): void {
  const pair = stands.get(doc);
  if (!pair) {
    return;
  }
  const name = standOf(generation);
  if (pair.root.getAttribute(name) !== root) {
    pair.root.setAttribute(name, root);
  }
  if (pair.body.getAttribute(name) !== body) {
    pair.body.setAttribute(name, body);
  }
}

const STAND_ATTRIBUTE = /^data-cawco-(?:\d+-)?s\d+$/u;

/** `sheets` taken off `root`'s adopted list where they stand, the list itself never assigned: those side by side in one splice, as each splice takes off and puts back every sheet behind it. */
function drop(root: Root, sheets: readonly CSSStyleSheet[]): void {
  if (sheets.length === 0) {
    return;
  }
  const gone = new Set(sheets);
  const list = root.adoptedStyleSheets;
  const stood = [...list];
  let end = stood.length;
  for (let at = stood.length - 1; at >= -1; at -= 1) {
    const one = stood[at];
    if (one && gone.has(one)) {
      continue;
    }
    if (end > at + 1) {
      list.splice(at + 1, end - at - 1);
    }
    end = at;
  }
}

/** Whether a rule of `rules` has WebKit restyle the whole page as its sheet goes in: any but a style rule, or an `@media` of them (StyleInvalidator.cpp `shouldDirtyAllStyle`). */
const dirtiesAll = (rules: CSSRuleList): boolean =>
  Array.from(rules).some((rule) => {
    switch (kindOf(rule)) {
      case "CSSStyleRule":
      case "CSSImportRule":
      case "CSSNamespaceRule":
        return false;
      case "CSSMediaRule":
        return dirtiesAll((rule as CSSMediaRule).cssRules);
      default:
        return true;
    }
  });

/** What `records`, changes under a document's head, do to its sheets. */
function sheetChange(records: readonly MutationRecord[]): {
  /** A `<style>` that says something a build reads came in, or its text changed: a build that stood doesn't. */
  outdates: boolean;
  /** WebKit restyles the whole page for them: a `<style>` or a stylesheet `<link>` taken out, a `<style>`'s text changed (a new sheet in its place), or one put in that does ({@link dirtiesAll}). */
  restyles: boolean;
} {
  const change = { outdates: false, restyles: false };
  const came = (style: HTMLStyleElement) => {
    const { sheet } = style;
    if (sheet) {
      change.outdates ||= tellsOf(sheet, sheet.cssRules.length);
      change.restyles ||= dirtiesAll(sheet.cssRules);
    }
  };
  for (const { addedNodes, removedNodes, target } of records) {
    const style = isA(target, "Element") ? target : target.parentElement;
    if (isA(style, "HTMLStyleElement")) {
      change.restyles = true;
      came(style);
    }
    for (const node of addedNodes) {
      if (isA(node, "HTMLStyleElement")) {
        came(node);
      }
    }
    change.restyles ||= [...removedNodes].some(
      (node) =>
        isA(node, "HTMLStyleElement") ||
        (isA(node, "HTMLLinkElement") && node.rel === "stylesheet")
    );
  }
  return change;
}

/** Every root's probe sheet: built, kept fresh, read only when fresh. */
export class Cascade {
  private readonly installs = new Map<Root, Installed>();
  private readonly building = new Map<Root, Promise<Installed | null>>();
  /** A drawing's walks ({@link Filed}). */
  private readonly walks = new Map<Root, Filed>();
  /** What a drawing's read under way asks of ({@link made}). */
  private carried: Carried | null = null;
  /** Custom properties reads met that a root's closure missed (an inline `var()`): its next build tracks them. */
  private readonly wanted = new Map<Root, Set<string>>();
  private readonly initials = new Map<Document, Element>();
  /** Each document's glide sheet, and whether it is adopted. */
  private readonly glides = new Map<
    Document,
    { adopted: boolean; sheet: CSSStyleSheet }
  >();
  /** How many times the page's rules have been edited in place ({@link edited}). */
  private edits = 0;
  /** Counted up by each disarm: a build that began before one installs nothing. */
  private epoch = 0;
  /** The last build's generation. */
  private generations = 0;

  private readonly referenceIn: (doc: Document) => ParentNode;
  /** The page's turn before a build reads its sheets, with what the page left due settled (tune-frames.ts `PageFrames.settled`): the walk's first slice pays none of it. */
  private readonly settled: () => Promise<void>;
  /** Told each time a root's sheets change by Tune's hand (a probe sheet or the glide's adopted or taken back): the page's style is due with no change a mutation tells (tune-frames.ts `PageFrames.stir`). */
  private readonly adopted: () => void;
  /** Whether its sheets are taken off as they are put away: where the engine does it narrowly ({@link DROPS_FREE}), and a drawing's in every engine, as the drawing is restyled past the read, for as long as it stands. */
  private readonly drops: boolean;
  private readonly readFor: ReadFor;
  /** What a build's tasks wait for between them: the page's turn, or a task alone for a drawing's, which no one works on: in Firefox a turn is a frame, and the fifty a build of the dashboard's sheets takes were 600 ms of the guides' first read. */
  private readonly turn: () => Promise<void>;

  constructor({
    adopted = () => undefined,
    readFor,
    referenceIn,
    settled,
  }: {
    adopted?: () => void;
    readFor: ReadFor;
    referenceIn: (doc: Document) => ParentNode;
    settled?: () => Promise<void>;
  }) {
    this.referenceIn = referenceIn;
    this.turn = readFor === "drawing" ? messageTask : nextTask;
    this.settled = settled ?? this.turn;
    this.adopted = adopted;
    this.drops = DROPS_FREE || readFor === "drawing";
    this.readFor = readFor;
  }

  /** The root's probe sheet if it stands for the root's sheets as they are now; null while it is stale, building, missing or put away. */
  fresh(root: Root): Installed | null {
    const installed = this.installs.get(root);
    if (
      !installed ||
      installed.stale ||
      !installed.adopted ||
      this.building.has(root)
    ) {
      return null;
    }
    const adopted = new Set(root.adoptedStyleSheets);
    const { built } = installed;
    if (
      installed.sheets.some((one) => !adopted.has(one)) ||
      !standsStill(built, docOf(root)) ||
      built.layerMedia.some((one) => one.list.matches !== one.matches) ||
      !this.standsFor(built, root)
    ) {
      installed.stale = true;
      return null;
    }
    return installed;
  }

  /** Whether a build, or a walk, stands for the root's sheets as they are now: from then on, for these. */
  private standsFor(
    built: { edits: number; version: Version },
    root: Root
  ): boolean {
    const now = versionOf(root);
    const same = built.edits === this.edits && sameVersion(built.version, now);
    if (same) {
      built.version = now;
    }
    return same;
  }

  /** The root's probe sheet built and installed where it isn't fresh: in tasks of their own, away from any read; adopted again as it stood where Tune turned off and its sheets still stand. */
  ensure(root: Root): Promise<Installed | null> {
    const now = this.fresh(root);
    if (now) {
      return Promise.resolve(now);
    }
    const doing = this.building.get(root);
    if (doing) {
      return doing;
    }
    const away = this.putAway(root);
    const job = (away ? this.again(away) : this.rebuild(root)).finally(() => {
      this.building.delete(root);
    });
    this.building.set(root, job);
    return job;
  }

  /** Whether a build holds what the read under way asks of: every rule that can style it, every custom property its own styles read. */
  private holds(built: Built, root: Root): boolean {
    const { carried } = this;
    const { covers } = built;
    const filed = this.walks.get(root);
    if (!(carried && covers && filed)) {
      return covers === null;
    }
    return (
      [...carried.keys].every(
        (key) => covers.keys.has(key) || !filed.byKey.has(key)
      ) && [...carried.names].every((name) => covers.names.has(name))
    );
  }

  /** The probe sheet of `root` put away as Tune turned off, where it still stands for the root's sheets and holds what is asked; null for none. */
  private putAway(root: Root): Installed | null {
    const installed = this.installs.get(root);
    return installed &&
      !installed.adopted &&
      !installed.stale &&
      this.standsFor(installed.built, root) &&
      this.holds(installed.built, root)
      ? installed
      : null;
  }

  /** A probe sheet put away ({@link putAway}) put back: its sheets pushed again where the engine took them off, its stand-ins and reference element back. */
  private async again(installed: Installed): Promise<Installed | null> {
    const { built, root, sheets } = installed;
    if (this.drops) {
      if (isA(root, "Document")) {
        this.adoptGlide(root);
      }
      if (!(await this.pushed(built, sheets))) {
        return null;
      }
    }
    this.stood(installed);
    return installed;
  }

  /** A probe sheet whose sheets are back in its root adopted again: its stand-ins and reference element back. */
  private stood(installed: Installed): void {
    const { built, root } = installed;
    const doc = docOf(root);
    if (isA(root, "Document")) {
      this.placeStandIns(doc, built.generation);
    }
    installed.initial = this.initialOf(doc);
    installed.adopted = true;
  }

  /** The probe sheets of what a drawing's read asks of built, where none put away stands for a root's rules as they are and holds it, and put away until the read ({@link standing}). */
  async made(carried: Carried): Promise<void> {
    this.carried = carried;
    await Promise.all(
      [...carried.roots]
        .filter((root) => !this.putAway(root))
        .map((root) => this.ensure(root))
    );
    this.disarm();
  }

  /** `take`'s answer with `roots`' probe sheets ({@link made}) up for it alone, in one task: nothing of them stands before or after. */
  standing<T>(roots: Iterable<Root>, take: () => T): T {
    for (const root of roots) {
      const away = this.putAway(root);
      if (away) {
        root.adoptedStyleSheets.push(...away.sheets);
        this.stood(away);
      }
    }
    try {
      return take();
    } finally {
      this.disarm();
    }
  }

  /**
   * `sheets`, a build's parts, pushed onto its root's adopted ones, {@link
   * SHEETS_A_FRAME} a frame, the last in the task the caller goes on in;
   * false where Tune turned off or the page's sheets changed between two
   * frames, those that went in taken out. The page's sheets are never read
   * after the last push: WebKit takes the pushed ones in as its sheet list
   * is asked for, 47 to 66 ms of that task on the dashboard's config route.
   */
  private async pushed(
    built: Built,
    sheets: readonly CSSStyleSheet[]
  ): Promise<boolean> {
    const { epoch } = this;
    const { root } = built;
    for (let at = 0; at < sheets.length; at += SHEETS_A_FRAME) {
      if (at > 0) {
        await nextFrame();
        if (epoch !== this.epoch || !this.standsFor(built, root)) {
          drop(root, sheets);
          return false;
        }
      }
      for (const sheet of sheets.slice(at, at + SHEETS_A_FRAME)) {
        root.adoptedStyleSheets.push(sheet);
      }
      this.adopted();
    }
    return true;
  }

  /** All kept of `doc` and its shadow roots let go, its window having left it. */
  letGoOf(doc: Document): void {
    for (const by of [this.installs, this.building, this.walks, this.wanted]) {
      for (const root of [...by.keys()]) {
        if (docOf(root) === doc) {
          by.delete(root);
        }
      }
    }
    this.initials.get(doc)?.remove();
    this.initials.delete(doc);
    this.glides.delete(doc);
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

  /** The page's rules were edited in place, their selectors or their conditions, which nothing about a sheet tells: every build is of the ones that stood before, one under way too. */
  edited(): void {
    this.edits += 1;
  }

  /** An update reached `doc` (Vite's, a navigation's CSS): every root of it with a page's constructed sheet is stale, whose text a script writes in place and nothing about the sheet tells; any other sheet's update is another sheet ({@link fresh}). */
  changed(doc: Document): void {
    for (const [root, installed] of this.installs) {
      if (
        docOf(root) === doc &&
        installed.built.version.sheets.some(
          (one) => one.file === null && one.chars < 0
        )
      ) {
        installed.stale = true;
      }
    }
  }

  /**
   * In WebKit, the older generations a document keeps adopted turned off in
   * the microtask of an observer that saw the page change its sheets in a
   * way WebKit restyles the whole page for ({@link sheetChange}: a Vite
   * update, a route's sheets with a rule in `@layer`), and those the last
   * such change turned off taken out: all of it lands in that one update.
   * The last one goes with them where the change outdates it, since nothing
   * is read of it from then on ({@link fresh}). Each is 40 to 47 MB of the
   * dashboard's page in WebKit, and one stood for as long as the page took
   * no sheet away. Turning one off costs nothing there; taking it out reads
   * every rule of the sheets that are on, 15 ms of one task with the two
   * generations that stood as Tune turned on in dev (WebKit 27.2: 21 ms for
   * 34 sheets of 1,500 rules, 10 with half of them off): so those off wait
   * for a change that finds the last one alone on, {@link OFF_WAITS} at
   * most.
   */
  dropDead(doc: Document, records: readonly MutationRecord[]): void {
    const installed = this.installs.get(doc);
    if (DROPS_FREE || !installed) {
      return;
    }
    const { outdates, restyles } = sheetChange(records);
    if (!restyles) {
      return;
    }
    const waits = installed.dead.length > 0 && installed.offFor < OFF_WAITS;
    const out = waits ? [] : installed.off;
    const gone = installed.dead;
    installed.dead = [];
    if (outdates) {
      gone.push(...installed.sheets);
      installed.sheets = [];
      installed.stale = true;
    }
    for (const sheet of gone) {
      sheet.disabled = true;
    }
    drop(doc, out);
    installed.off = waits ? [...installed.off, ...gone] : gone;
    installed.offFor = waits ? installed.offFor + 1 : 0;
    if (out.length + gone.length > 0) {
      this.adopted();
    }
  }

  /** The root's sheets walked: anew for a pick, once for as long as they stand for a drawing. */
  private async walked(root: Root): Promise<Filed | Walked> {
    const had = this.walks.get(root);
    if (had && !this.installs.get(root)?.stale && this.standsFor(had, root)) {
      return had;
    }
    const { edits } = this;
    const walked = {
      edits,
      ...(await sliced(walkSteps(root, this.readFor), undefined, this.turn)),
    };
    if (this.readFor === "pick") {
      return walked;
    }
    const filed = await sliced(filedSteps(root, walked), undefined, this.turn);
    this.walks.set(root, filed);
    return filed;
  }

  /**
   * What of `walked` a build is made of: all of it for a pick; for a
   * drawing, the rules under the keys the read under way asks of, with those
   * the build before held while it stands for the same sheets, so that states
   * read in turn share one.
   */
  private takenOf(
    root: Root,
    walked: Filed | Walked
  ): Pick<Parameters<typeof finish>[0], "covers" | "extra" | "found"> {
    const { found } = walked.walk;
    if (!("byKey" in walked)) {
      return { covers: null, extra: this.wanted.get(root) ?? [], found };
    }
    const { byKey } = walked;
    const last = this.installs.get(root);
    const before =
      last && !last.stale && this.standsFor(last.built, root)
        ? last.built
        : null;
    const both = (which: "keys" | "names") => [
      ...(before?.covers?.[which] ?? []),
      ...(this.carried?.[which] ?? []),
    ];
    const keys = new Set(
      [ANY_KEY, ...both("keys")].filter((key) => byKey.has(key))
    );
    const names = new Set(both("names"));
    const taken = new Set<Found>(
      [...keys].flatMap((key) => byKey.get(key) ?? [])
    );
    return {
      covers: { keys, names },
      extra: names,
      found: found.filter((one) => taken.has(one)),
    };
  }

  private async rebuild(root: Root): Promise<Installed | null> {
    const { epoch } = this;
    const win = windowOf(root);
    if (!win) {
      return null;
    }
    // The node the layers are asked in, put in the page before its first frame here takes what is due: put in as they were asked, that task paid the page's walk of its layers for it, 13 to 16 ms in WebKit as Tune turned on in dev with 400 rows more.
    this.outside(docOf(root));
    for (let round = 0; round < 3; round += 1) {
      // What the page left due (a save's new sheets, a menu that opened) paid in a task of its own, in WebKit its frame: a walk that began on it paid 9 to 11 ms of the page's restyle as Tune turned on with 400 rows more.
      await this.settled();
      const walked = await this.walked(root);
      const { edits, version, walk } = walked;
      // The layers' order asked once what the walk's slices left the page due is settled (in WebKit, its frame): its read of a node of Tune's restyles the page's pending style first, 5 to 11 ms in WebKit as Tune turned on with 100 and 400 rows more.
      await this.settled();
      const ranks = await this.ranksOf(docOf(root), walk);
      if (epoch !== this.epoch) {
        return null;
      }
      this.generations += 1;
      const { built, parts } = await sliced(
        finish({
          ...this.takenOf(root, walked),
          edits,
          generation: this.generations,
          ranks,
          readFor: this.readFor,
          root,
          version,
          view: win,
          walk,
        }),
        undefined,
        this.turn
      );
      const sheets: CSSStyleSheet[] = [];
      for (const part of parts) {
        await this.turn();
        const sheet = parsePart(built, part);
        if (!sheet) {
          return null;
        }
        sheets.push(sheet);
      }
      // The install reads the roots' flow: what the page has pending is its frame's, not the install's.
      if (this.readFor === "pick") {
        await nextFrame();
      }
      await this.turn();
      if (epoch !== this.epoch) {
        return null;
      }
      // Where a sheet changed while this one was built or went in: once more from the sheets as they stand.
      const installed = this.standsFor(built, root)
        ? await this.install(built, sheets)
        : null;
      if (installed || epoch !== this.epoch) {
        return installed;
      }
    }
    return null;
  }

  /** The places of a root's layers, asked of the browser in Tune's own root (tune-layers.ts); none where a sheet Tune can't read may order them. */
  private async ranksOf(
    doc: Document,
    walk: Walk
  ): Promise<Omit<Ranks, "stride">> {
    const none = { normal: new Map(), important: new Map(), unranked: null };
    if (walk.layers.length === 0) {
      return none;
    }
    const outside = this.outside(doc);
    const normal = askOrder(outside, walk.layers, false);
    // Each ask in a task of its own, the page's pending style settled before it as before the first.
    await this.settled();
    const important = askOrder(outside, walk.layers, true);
    let unranked: string | null = null;
    if (walk.unread.length > 0) {
      const names = [...new Set(walk.layers.map((one) => one.name))];
      // An imported sheet Tune can't read has no element to stand up beside the ask.
      const imported = walk.unread.length > walk.unreadLinks.length;
      if (imported || !(await declareNone(outside, walk.unreadLinks, names))) {
        unranked = "a sheet Tune can't read may order the layers";
      }
    }
    return {
      normal: new Map(normal.map((name, at) => [name, at])),
      important: new Map(important.map((name, at) => [name, at + 1])),
      unranked,
    };
  }

  /**
   * One task (in Firefox, the parts' pushes before the last a frame each:
   * {@link pushed}): the roots' flow read while style is clean; then the probes a
   * window lacks registered (only where a page tracks more custom
   * properties than the pool holds, or a document the preview didn't serve:
   * the one install that restyles the whole page, and it says so), the
   * glide pushed with a document's first install, the parts pushed, the
   * stand-ins given this generation, the containers an older generation
   * pinned let go, and the older generation's sheets spliced out where the
   * engine takes them away narrowly or kept, in WebKit, until the page
   * is restyled whole for a sheet of its own. No element of the page changes. Null where
   * Tune turned off, or the page's sheets changed, while the parts went in.
   */
  private async install(
    built: Built,
    sheets: CSSStyleSheet[]
  ): Promise<Installed | null> {
    const { root } = built;
    const win = windowOf(root);
    if (!win) {
      return null;
    }
    const doc = docOf(root);
    const flows = isA(root, "Document")
      ? {
          root: flowTokenOf(doc.documentElement),
          body: doc.body ? flowTokenOf(doc.body) : "lt",
        }
      : null;
    registerFor(win, doc, built.readFor);
    if (isA(root, "Document")) {
      this.adoptGlide(doc);
    }
    // A drawing's stand for the read alone, which puts them up itself ({@link standing}).
    if (this.readFor === "pick" && !(await this.pushed(built, sheets))) {
      return null;
    }
    const previous = this.installs.get(root);
    if (flows) {
      this.placeStandIns(doc, built.generation);
      standValues(doc, built.generation, flows.root, flows.body);
    }
    const dead: CSSStyleSheet[] = [];
    if (previous) {
      unpin(previous);
      if (!this.drops) {
        dead.push(...previous.dead, ...previous.sheets);
      } else if (previous.adopted) {
        drop(root, previous.sheets);
      }
    }
    const installed: Installed = {
      adopted: true,
      built,
      dead,
      initial: this.initialOf(doc),
      marks: new Map(),
      off: previous?.off ?? [],
      offFor: previous?.offFor ?? 0,
      pinned: new Map(),
      root,
      sheets,
      stale: false,
    };
    this.installs.set(root, installed);
    return installed;
  }

  /** The document's glide sheet, made once and pushed where it isn't adopted. */
  private adoptGlide(doc: Document): void {
    const win = doc.defaultView as (Window & typeof globalThis) | null;
    if (!(glideText && win)) {
      return;
    }
    let glide = this.glides.get(doc);
    if (!glide) {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync(glideText);
      ownSheets.add(sheet);
      glide = { adopted: false, sheet };
      this.glides.set(doc, glide);
    }
    if (!glide.adopted) {
      doc.adoptedStyleSheets.push(glide.sheet);
      glide.adopted = true;
      this.adopted();
    }
  }

  /** `<html>`'s and `<body>`'s stand-ins in place, carrying generation `generation`'s attribute alone. */
  private placeStandIns(doc: Document, generation: number): void {
    let pair = stands.get(doc);
    if (!pair) {
      const made = (tag: string): HTMLElement => {
        const el = doc.createElement(tag);
        el.setAttribute("aria-hidden", "true");
        el.style.cssText = "display:none!important";
        return el;
      };
      pair = { root: made(ROOT_STAND), body: made(BODY_STAND) };
      stands.set(doc, pair);
    }
    const name = standOf(generation);
    for (const stand of [pair.root, pair.body]) {
      for (const attribute of [...stand.getAttributeNames()]) {
        if (attribute !== name && STAND_ATTRIBUTE.test(attribute)) {
          stand.removeAttribute(attribute);
        }
      }
    }
    keepStandIns(doc);
  }

  /** The closed shadow root of Tune's own in `doc`, which no page rule reaches: where values are measured (tune-outside.ts) and the layer order is asked (tune-layers.ts). */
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
      referTo(span);
    }
    return span;
  }

  /**
   * Each size or named container of `chain` given the marks of every key it
   * carries, which it keeps until a rebuild or disarm: a style change on a
   * size container re-evaluates every container-dependent style below it
   * in Gecko, and a custom-property change on a named one walks its subtree
   * (the dashboard's `@container/shell`: 46 to 48 ms at 400 rows more in
   * Firefox 164), so a read never marks or unmarks one. Their flows are
   * read first, then every mark set, with no style read between. True when
   * it pinned one: the caller lets a frame pass before it reads, so the one
   * restyle is the browser's own step.
   */
  pin(chain: readonly Element[]): boolean {
    const due: [Element, Installed, Flow][] = [];
    const budget = { left: DEBT_BOUND };
    for (const el of chain) {
      const installed = this.installs.get(el.getRootNode() as Root);
      if (!installed?.adopted || installed.pinned.has(el)) {
        continue;
      }
      const flow = containerFlow(el);
      if (flow && !unmarkable(el, installed.built, getComputedStyle, budget)) {
        due.push([el, installed, flow]);
      }
    }
    for (const [el, installed, flow] of due) {
      installed.pinned.set(el, keepMarks(installed, el, flow));
    }
    return due.length > 0;
  }

  /** Tune turned off: every container let go, the stand-ins and the reference elements taken out, and the probe sheets taken off where the engine takes a sheet away narrowly; WebKit keeps them, so turning on again with the sheets unchanged costs nothing. A build under way installs nothing. */
  disarm(): void {
    this.epoch += 1;
    for (const [root, installed] of this.installs) {
      unpin(installed);
      if (installed.adopted && this.drops) {
        drop(root, installed.sheets);
      }
      installed.adopted = false;
    }
    if (this.drops) {
      for (const [doc, glide] of this.glides) {
        if (glide.adopted) {
          drop(doc, [glide.sheet]);
          glide.adopted = false;
        }
      }
    }
    for (const doc of this.initials.keys()) {
      const pair = stands.get(doc);
      pair?.root.remove();
      pair?.body.remove();
    }
    for (const span of this.initials.values()) {
      (span.getRootNode() as ShadowRoot).host.remove();
    }
    this.initials.clear();
  }
}

/**
 * `el` marked with each of `installed`'s keys it carries, `value` the marks'
 * value, for one more that needs them: those that stand already stay, as
 * another read's, brought to `value`. Given back with {@link letMarks}. A
 * read that ended took its marks off an element a gate had marked since:
 * the gate read it unmarked, as set by nothing, and drew it so.
 */
export function keepMarks(
  installed: Installed,
  el: Element,
  value: string
): Marks {
  const { generation, keys } = installed.built;
  const marks = installed.marks.get(el) ?? { names: [], needs: 0, value };
  const names = keysOn(el, keys).map((key) => markOf(key, generation));
  for (const name of new Set([...marks.names, ...names])) {
    if (marks.value !== value || !marks.names.includes(name)) {
      el.setAttribute(name, value);
    }
  }
  marks.names = [...new Set([...marks.names, ...names])];
  marks.needs += 1;
  marks.value = value;
  installed.marks.set(el, marks);
  return marks;
}

/** One need of `el`'s `marks` ({@link keepMarks}) over: they come off with the last. */
export function letMarks(
  installed: Installed,
  el: Element,
  marks: Marks
): void {
  marks.needs -= 1;
  if (marks.needs > 0) {
    return;
  }
  installed.marks.delete(el);
  for (const name of marks.names) {
    el.removeAttribute(name);
  }
}

/** Every container an install pinned let go. */
function unpin(installed: Installed): void {
  for (const [el, marks] of installed.pinned) {
    letMarks(installed, el, marks);
  }
  installed.pinned.clear();
}

/** Whether the classes and ids on `<html>` and `<body>` still make the build's choice of stand-in twins; a change that decided none is taken as the build's from then on. */
function standsStill(built: Built, doc: Document): boolean {
  const { stand } = built;
  if (!stand) {
    return true;
  }
  const now = standNow(doc);
  for (const side of ["root", "body"] as const) {
    const was = stand[side];
    const is = now[side];
    if (was.classes === is.classes && was.id === is.id) {
      continue;
    }
    const before = new Set(was.classes.split(CLASS_GAP));
    const after = new Set(is.classes.split(CLASS_GAP));
    const changed = [...before, ...after].filter(
      (one) => before.has(one) !== after.has(one)
    );
    if (
      changed.some((one) => stand.deciding.classes.has(one)) ||
      (was.id !== is.id &&
        (stand.deciding.ids.has(was.id) || stand.deciding.ids.has(is.id)))
    ) {
      return false;
    }
    stand[side] = is;
  }
  return true;
}

/**
 * The probes `win` lacks registered: where its document tracks more custom
 * properties than the pool holds, or the preview didn't serve it (a
 * `srcdoc` frame). Each registration restyles the whole document, so it is
 * never silent while the person works on the page; a drawing's document has
 * none registered as it loads, and the guides' first read of it does that.
 */
function registerFor(
  win: Window & typeof globalThis,
  doc: Document,
  readFor: ReadFor
): void {
  const had = registeredIn(win);
  const taken = slotsTaken();
  if (had >= taken) {
    return;
  }
  const picks = readFor === "pick";
  const made = registerProbes(
    win,
    Math.max(taken, picks && had < 0 ? POOL : 0)
  );
  if (picks && made > 0) {
    console.warn(
      had < 0
        ? `[cawco] Tune registered ${made} probe properties in ${doc.URL}, which the preview didn't serve: the page restyled once as Tune turned on`
        : `[cawco] Tune registered ${made} probe properties past the ${had} registered as ${doc.URL} loaded, for the ${taken} custom properties it tracks: the page restyled once as Tune turned on`
    );
  }
}
