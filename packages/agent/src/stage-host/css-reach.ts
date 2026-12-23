/**
 * What a stylesheet does past the component it was written for (core
 * stage-build.ts `BuiltSheet`), read off its compiled text: a decision page
 * draws options beside one another in one document, where a sheet one option
 * loads reaches the others too.
 *
 * A selector is held to its component by what it names of it: a class, an
 * id, an attribute of its own (`data-v-1a2b3c`, `data-sonner-toast`) or a
 * custom element's tag, anywhere in it but on the root or the body. Those are
 * its marks. One with none (`button`, `*`, `:root`, `body.wide`) reaches
 * whatever stands in the document. One that sets custom properties alone
 * reaches what reads them ({@link hitsOf}).
 *
 * postcss reads a sheet's rules, nested ones as CSS writes them now
 * (`.wide &`), which css-tree gives up on; css-tree reads their selectors.
 */
import { type CssNode, parse } from "css-tree/dist/csstree.esm";
import postcss, {
  type AtRule,
  type ChildNode,
  type Container,
  type Declaration,
} from "postcss";

/** The marks one selector needs an element to stand among; empty for one that reaches any. */
export type Marks = ReadonlySet<string>;

const BARE: Marks = new Set();
/** What every option's body wears whichever its component (canvas body.ts `wearScheme`), and what an app's root says its scheme by: marks of none. */
const SCHEME =
  /^(?:\.(?:dark|light)|\[data-(?:theme|mode|color-scheme|color-mode)(?:=.*)?\])$/u;
/** The pseudo-classes that match by any one of the selectors they hold. */
const ANY_OF = new Set(["is", "where", "matches", "-webkit-any", "-moz-any"]);
/** How many ways one selector's lists may multiply into, past which it is taken to reach. Our bound: a written selector has a handful, and a theme's spacing is read by every utility there is. */
const WAYS_MOST = 4096;

const joined = (a: Marks, b: Marks): Marks =>
  a.size === 0 ? b : new Set([...a, ...b]);

/** Each of `these` with each of `those`. */
const crossed = (these: readonly Marks[], those: readonly Marks[]): Marks[] =>
  these.length * those.length > WAYS_MOST
    ? [BARE]
    : these.flatMap((one) => those.map((other) => joined(one, other)));

const childrenOf = (node: CssNode): CssNode[] =>
  "children" in node && node.children ? [...node.children] : [];

/** An attribute the project names itself, as its mark; null for the platform's (`type`, `hidden`, `aria-*`). */
function attributeMark(
  node: Extract<CssNode, { type: "AttributeSelector" }>
): string | null {
  const name = node.name.name.toLowerCase();
  if (!name.includes("-") || name.startsWith("aria-")) {
    return null;
  }
  const { value } = node;
  if (!value) {
    return `[${name}]`;
  }
  return `[${name}=${value.type === "String" ? value.value : value.name}]`;
}

const ESCAPED = /\\(?:([0-9a-f]{1,6})\s?|(.))/giu;
/** An identifier as it reads, its escapes undone: the class Tailwind writes `.bg-\(--brand\)`. */
const plain = (name: string): string =>
  name.replaceAll(ESCAPED, (_, hex?: string, one?: string) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : (one ?? "")
  );

/** The mark a simple selector gives by itself; null for one that gives none. */
function markOf(node: CssNode): string | null {
  let mark: string | null = null;
  if (node.type === "ClassSelector") {
    mark = `.${plain(node.name)}`;
  } else if (node.type === "IdSelector") {
    mark = `#${plain(node.name)}`;
  } else if (node.type === "AttributeSelector") {
    mark = attributeMark(node);
  } else if (node.type === "TypeSelector" && node.name.includes("-")) {
    mark = node.name.toLowerCase();
  }
  return mark && SCHEME.test(mark) ? null : mark;
}

const isRoot = (node: CssNode): boolean =>
  (node.type === "TypeSelector" &&
    ["html", "body"].includes(node.name.toLowerCase())) ||
  (node.type === "PseudoClassSelector" && node.name.toLowerCase() === "root");

/** The compounds of `selector`, split at its combinators. */
function compoundsOf(selector: CssNode): CssNode[][] {
  const compounds: CssNode[][] = [[]];
  for (const node of childrenOf(selector)) {
    if (node.type === "Combinator") {
      compounds.push([]);
    } else {
      compounds.at(-1)?.push(node);
    }
  }
  return compounds;
}

/** A simple selector's name, lower case; empty for one with none of its own. */
const nameOf = (node: CssNode): string =>
  "name" in node && typeof node.name === "string"
    ? node.name.toLowerCase()
    : "";

/** Whether `node` matches nothing in a page's own tree, but in a shadow root's (`:host`, `::slotted`). */
const inShadow = (node: CssNode): boolean =>
  nameOf(node) === "slotted" ||
  (node.type === "PseudoClassSelector" && nameOf(node).startsWith("host"));

/** `ways` once simple selector `node` stands among them: each with its mark, or with each way of the selectors it holds. */
function narrowed(ways: Marks[], node: CssNode, onRoot: boolean): Marks[] {
  if (
    node.type === "PseudoClassSelector" &&
    (ANY_OF.has(nameOf(node)) || nameOf(node) === "has")
  ) {
    return crossed(ways, childrenOf(node).flatMap(waysOfList));
  }
  const mark = onRoot ? null : markOf(node);
  return mark ? ways.map((one) => joined(one, new Set([mark]))) : ways;
}

/** Each way an element comes to match `selector`, as the marks it takes; none for one that matches nothing in a page's own tree. */
function waysOf(selector: CssNode): Marks[] {
  let ways: Marks[] = [BARE];
  for (const compound of compoundsOf(selector)) {
    if (compound.some(inShadow)) {
      return [];
    }
    const onRoot = compound.some(isRoot);
    for (const node of compound) {
      ways = narrowed(ways, node, onRoot);
    }
  }
  return ways;
}

/** The ways of each selector of a list; one the parser couldn't read reaches. */
const waysOfList = (list: CssNode): Marks[] =>
  list.type === "SelectorList" ? childrenOf(list).flatMap(waysOf) : [BARE];

/** `selectors` as they are written, read as {@link waysOfList} reads them. */
function waysIn(selectors: string): Marks[] {
  try {
    return waysOfList(parse(selectors, { context: "selectorList" }));
  } catch {
    return [BARE];
  }
}

const CUSTOM_PROPERTY = /--[\w-]+/gu;
/** Each custom property a value reads. */
const READ = /\bvar\(\s*(--[\w-]+)/gu;
/** An at-rule that gives the document's one holder of a name what it holds. */
const NAMES = new Set([
  "counter-style",
  "font-palette-values",
  "function",
  "keyframes",
  "position-try",
  "property",
]);
const VENDOR = /^-(?:webkit|moz|ms|o)-/u;
const QUOTES = /["']/gu;
const SCOPE_ROOT = /^\((.*?)\)(?:\s*to\b.*)?$/su;

/** A rule's declaration that reads custom property `of`: where it hits, and the custom property it sets, if it sets one. */
interface Reader {
  of: string;
  sets: string | null;
  ways: readonly Marks[];
}

/** A stylesheet as it is read. */
export interface SheetReach {
  layers: string[];
  /** The marks it speaks of, and every custom property it sets or reads. */
  marks: Set<string>;
  /** What it gives each name it defines. */
  names: Map<string, string[]>;
  readers: Reader[];
  /** The marks each of its rules needs; for one bare of marks that sets custom properties alone, those properties. */
  ways: Marks[];
}

/** What a rule with selectors `ways` needs, setting `props`: one bare of marks that sets custom properties alone, those. */
function needs(ways: readonly Marks[], props: readonly string[]): Marks[] {
  const custom = props.every((one) => one.startsWith("--"));
  return ways.flatMap((one): Marks[] =>
    one.size === 0 && custom ? props.map((name) => new Set([name])) : [one]
  );
}

/** What holds the rules of at-rule `node`, itself in `held`'s: a scope's root's selectors among them. */
function heldIn(
  node: AtRule,
  held: readonly Marks[] | null
): readonly Marks[] | null {
  const root =
    node.name.toLowerCase() === "scope" &&
    SCOPE_ROOT.exec(node.params.trim())?.[1];
  if (!root) {
    return held;
  }
  const own = waysIn(root);
  return held ? crossed(held, own) : own;
}

/** At-rule `node` read into `into`: what it names; whether what it holds is rules still to be read. */
function readAt(node: AtRule, into: SheetReach): boolean {
  const name = node.name.toLowerCase().replace(VENDOR, "");
  if (name === "import") {
    // Another address's sheet, which the build never read.
    into.ways.push(BARE);
    return false;
  }
  if (name === "font-face") {
    let family = "";
    node.walkDecls("font-family", (one) => {
      family = one.value.replaceAll(QUOTES, "").trim().toLowerCase();
    });
    const key = `font ${family}`;
    into.names.set(key, [...(into.names.get(key) ?? []), node.toString()]);
    return false;
  }
  if (NAMES.has(name)) {
    into.names.set(`${name} ${node.params}`, [node.toString()]);
    return false;
  }
  if (name === "layer") {
    for (const one of node.params.split(",")) {
      const [layer = ""] = one.trim().split(".");
      if (layer && !into.layers.includes(layer)) {
        into.layers.push(layer);
      }
    }
  }
  return true;
}

/** Each custom property declaration `node` reads, under selectors `ways`. */
const readersIn = (
  { prop, value }: Declaration,
  ways: readonly Marks[]
): Reader[] =>
  [...value.matchAll(READ)].map(([, of = ""]) => ({
    of,
    sets: prop.startsWith("--") ? prop : null,
    ways,
  }));

/** What `block` holds read into `into`: its rules, and what it declares itself for the selectors that hold it. */
function readBlock(
  block: Container<ChildNode>,
  into: SheetReach,
  held: readonly Marks[] | null
): void {
  const props: string[] = [];
  for (const node of block.nodes ?? []) {
    if (node.type === "decl") {
      props.push(node.prop);
      into.readers.push(...readersIn(node, held ?? [BARE]));
    } else if (node.type === "rule") {
      const own = waysIn(node.selector);
      // A nested rule's element stands among its parent's marks as well.
      readBlock(node, into, held ? crossed(held, own) : own);
    } else if (node.type === "atrule" && readAt(node, into)) {
      readBlock(node, into, heldIn(node, held));
    }
  }
  if (held && props.length > 0) {
    into.ways.push(...needs(held, props));
  }
}

/** Compiled sheet `css`, read. One postcss can't parse is taken to reach. */
export function readSheet(css: string): SheetReach {
  const into: SheetReach = {
    layers: [],
    marks: new Set(css.match(CUSTOM_PROPERTY)),
    names: new Map(),
    readers: [],
    ways: [],
  };
  try {
    const root = postcss.parse(css);
    readBlock(root, into, null);
    root.walkRules((rule) => {
      for (const way of waysIn(rule.selector)) {
        for (const mark of way) {
          into.marks.add(mark);
        }
      }
    });
  } catch {
    into.ways.push(BARE);
  }
  return into;
}

/** The sets of `ways` no other of them stands in: a rule that needs `.card .row` hits nothing one that needs `.card` doesn't. */
function least(ways: readonly Marks[]): Marks[] {
  const kept: Marks[] = [];
  for (const one of ways.toSorted((a, b) => a.size - b.size)) {
    if (!kept.some((had) => had.isSubsetOf(one))) {
      kept.push(one);
    }
  }
  return kept;
}

/**
 * Where setting each custom property for the whole document tells, over
 * `readers`: on what says its name, and on each rule that reads it, through
 * whatever custom property it is read into (`--ink: var(--brand)`). Each is
 * worked out once, a big sheet's properties standing on one another in
 * long chains; one read into itself adds nothing.
 */
function tellsOver(
  readers: ReadonlyMap<string, readonly Reader[]>
): (of: string) => readonly Marks[] {
  const known = new Map<string, readonly Marks[]>();
  const tells = (of: string): readonly Marks[] => {
    const had = known.get(of);
    if (had) {
      return had;
    }
    known.set(of, []);
    const found = least([
      new Set([of]),
      ...(readers.get(of) ?? []).flatMap(({ sets, ways }) =>
        sets ? crossed(ways, tells(sets)) : [...ways]
      ),
    ]);
    known.set(of, found);
    return found;
  };
  return tells;
}

/** The custom property a rule bare of marks sets for the whole document, where `way` is one's; null for any other. */
const documentWide = (way: Marks): string | null => {
  const [only = ""] = way;
  return way.size === 1 && only.startsWith("--") ? only : null;
};

/**
 * The marks each rule of `sheet` hits by, in a document whose every option
 * stands on `ground`, the sheets they all load: a rule that sets a custom
 * property for the whole document hits what reads it there.
 */
export function hitsOf(
  sheet: SheetReach,
  ground: readonly SheetReach[]
): Marks[] {
  const tells = tellsOver(
    Map.groupBy(
      [...ground, sheet].flatMap((one) => one.readers),
      ({ of }) => of
    )
  );
  return least(
    sheet.ways.flatMap((way) => {
      const property = documentWide(way);
      return property ? tells(property) : [way];
    })
  );
}

/** The marks each rule of an app's own `sheet` hits another app's drawing by: any there is, once one of its rules is bare of marks or sets a custom property for the whole document. */
export const hitsAbroad = (sheet: SheetReach): Marks[] =>
  sheet.ways.some((way) => way.size === 0 || documentWide(way) !== null)
    ? [BARE]
    : least(sheet.ways);

/** Which of `rules`, each a rule's text, hit any element there is, as one hash of them; "" for none. */
export function hashOfReaching(
  rules: readonly string[],
  hash: (text: string) => string
): string {
  const reaching = rules.filter((rule) =>
    readSheet(rule).ways.some((marks) => marks.size === 0)
  );
  return reaching.length > 0
    ? hash([...new Set(reaching)].toSorted().join("\n"))
    : "";
}
