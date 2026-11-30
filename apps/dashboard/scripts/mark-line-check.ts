/**
 * `bun run mark-line:check` (part of `bun run check`): every row that sets
 * words beside a mark is a mark line (app.css, DESIGN.md The Mark Line
 * Rule), its words are elements, and its boxes say so. A mark is an icon, a
 * glyph, an avatar, a status dot or a keycap. Centring a mark beside a line
 * box puts it on the line box's middle, which is not the words' middle
 * (the sans face's ascent and descent sit unevenly about its x-height, and Blink
 * floors the half-leading: 0.3px off in Blink, 1.25px in WebKit and Gecko
 * at 13px). The mark line trims each run of words to its x-height band so
 * the centring lands on the words' middle, and that reaches only an
 * element: bare text beside a mark is an anonymous box no property reaches.
 *
 * The kit's boxes that lead with a mark (a button, a badge, a chip, a menu
 * item: design.css `mark-box`) trim nothing: their words keep their line
 * boxes, whose middle is their capitals' middle in Geist, and their marks
 * stand on the first line by their own margins. A row on one of them needs
 * none of what follows but the box itself.
 *
 * For each element or component in a `.svelte` file whose children (through
 * `{#if}`, `{#each}` and `{#key}`) hold a mark and words:
 *  - the row is a mark box (it carries `mark-box`, or is a kit primitive or
 *    a kit part given a look that is one: BOX_PRIMITIVES, BOX_LOOKS, and the
 *    recipes `chipVariants` and `menuItemVariants`), or a mark line: it
 *    carries one of the recipe's classes (`mark-line`, `rail-line`), or a
 *    kit recipe whose base draws it (`sectionHeadVariants`), or it is a kit
 *    primitive that draws the recipe in its own class (PRIMITIVES), or a
 *    kit part given a look that draws it (LOOKS);
 *    A row whose marks are each a `mark-icon` (the mark box's rule for a
 *    mark, set on a cell inside a box) needs neither;
 *  - on a mark line, the words are not bare text or a `{value}` beside the
 *    mark: wrap them.
 * And on every mark line, each child is one the recipe can tell: words (an
 * element holding text, which it trims), what it leaves alone (an svg, an
 * img, an icon component, the kit's cells), or a box that says so with
 * `data-box` (a mark's tile, a chevron's cell, a pill, and a control or
 * cell holding nothing but marks, such as an icon-only button or link). The
 * kit's button given an icon and no label says it on its own root. A
 * component that is none of these takes `data-box` (it passes it to its
 * root) or stands in a `<span data-box>`. An unmarked box would take the
 * words' padding and grow.
 *
 * Words the recipe trims never scroll: a run on a mark line (or marked
 * `.mark-text`) that truncates clips with `overflow: clip`, not `hidden`,
 * `auto` or Tailwind's `truncate`, because Gecko does not trim a scroll
 * container and the run would take the recipe's padding on top of its line.
 *
 * A run the recipe trims (a mark line's words, a `.mark-text`, what a words
 * component draws at its top) is a block container, never flex, grid or
 * table by a utility in any variant or by its component's styles: the trim
 * reaches none of those (CSS Inline 3), so the run keeps its whole line and
 * takes the recipe's padding on top of it.
 *
 * A mark component (`…Mark`, `…Face`, `…Dot`) says `data-box` on its own
 * root, or draws an svg.
 *
 * A mark that is not beside the words (stacked above them, or the row is
 * not centred on one cross axis) is said in a comment directly above it:
 *
 *     <!-- mark-line: the glyph stands above the title -->
 *
 * Every failure prints `file:line  <tag>  what`.
 *
 *   bun apps/dashboard/scripts/mark-line-check.ts [file…]   (no files: every .svelte under src/)
 */

import { parse } from "svelte/compiler";
import { runSvelteCheck } from "./svelte-sources";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/src/"];

const ALLOW = /^\s*mark-line:\s*\S/u;
const SPLIT = /[^\w-]+/u;
const CLASS_PREFIX = /^class=/u;
const CLASS_NAME = /^\{([A-Z][A-Z0-9_]*)\}$/u;
/** The recipe's utilities (app.css, the mark line). */
const RECIPE = /(?:^|[\s"'`{[,])(?:mark-line|rail-line)(?=$|[\s"'`},\]])/u;
/** Kit recipes whose base draws the mark line (ui/section-header). */
const RECIPE_CALL = /\bsectionHeadVariants\(/u;
/** The mark box's utility (design.css). */
const BOX_RECIPE = /(?:^|[\s"'`{[,])mark-box(?=$|[\s"'`},\]])/u;
/** Kit recipes that are mark boxes (ui/chip, ui/menu-item). */
const BOX_RECIPE_CALL = /\b(?:chipVariants|menuItemVariants)\(/u;
/**
 * Kit parts that draw the mark line for some of their looks: the prop and
 * the values that do (`true`: any value).
 */
const LOOKS: Record<string, Record<string, readonly string[] | true>> = {
  "Collapsible.Trigger": { look: ["head", "note", "fold"] },
  "Dialog.Title": { lead: ["glyph"] },
};
/** Kit parts that are mark boxes for some of their looks, as LOOKS. */
const BOX_LOOKS: Record<string, Record<string, readonly string[] | true>> = {
  BarItem: { form: ["title", "words"] },
  "DropdownMenu.Trigger": {
    face: ["title", "count"],
    size: true,
    variant: true,
  },
  "Popover.Trigger": { look: ["chip", "state", "meter"] },
};
/** Kit primitives whose own class draws the recipe. */
const PRIMITIVES = new Set(["Sidebar.MenuButton", "Sidebar.MenuSubButton"]);
/** Kit primitives that are mark boxes. */
const BOX_PRIMITIVES = new Set([
  "Badge",
  "Button",
  "Command.Item",
  "ContextMenu.CheckboxItem",
  "ContextMenu.Item",
  "ContextMenu.RadioItem",
  "ContextMenu.SubTrigger",
  "DropdownMenu.CheckboxItem",
  "DropdownMenu.Item",
  "DropdownMenu.RadioItem",
  "DropdownMenu.SubTrigger",
  "Select.Item",
  "Toggle",
  "ToggleGroup.Item",
]);
/** A declaration that makes a scroll container, which Gecko does not trim. */
const SCROLLS =
  /(?:^|[;{\s])overflow(?:-x|-y|-inline|-block)?\s*:\s*(?:hidden|auto|scroll)\b/u;
/** Tailwind utilities that make one. */
const SCROLL_TOKEN =
  /^(?:truncate|overflow(?:-[xy])?-(?:hidden|auto|scroll))$/u;
/**
 * A declaration that makes an element a flex, grid or table container,
 * which text-box-trim does not reach (CSS Inline 3: "this property does
 * not apply to, or propagate through, flex, grid, or table formatting
 * contexts").
 */
const LAYS_OUT =
  /(?:^|[;{\s])display\s*:\s*(?:(?:block|inline)\s+)?(?:inline-)?(?:flex|grid|table)\b/u;
/** Tailwind utilities that make one, in any variant (`has-data-reason:inline-flex` splits to `inline-flex`). */
const LAYS_OUT_TOKEN = /^(?:inline-)?(?:flex|grid|table)$/u;
/**
 * The files of the components that draw words into a mark line
 * (WORDS_COMPONENT): each element at their top is a run the recipe trims.
 */
const WORDS_FILE =
  /(?:^|\/)(?:pending-content|morph-text|JumpMatch|menu-shortcut)\.svelte$/u;
const STYLE = /<style\b[^>]*>([\s\S]*?)<\/style>/u;
const RULE = /([^{}]*)\{([^{}]*)\}/gu;
/** Components that draw a mark: icons, glyphs, avatars, rings, dots. */
const MARK_COMPONENT =
  /^(?:Icon[A-Z]\w*|LiveIcon|Spinner|Sprite|TaskRing|UsageRing|ProviderLogo|Glyph|action\.icon|\w*(?:Mark|Face|Glyph|Avatar|Dot))$/u;
/** Elements the kit and its rows use as a mark's cell. A button's icon slot
    is an `.icon-swap`; a keycap is a Kbd that says `data-box`. */
const MARK_CLASS =
  /^(?:rail-cell|icon-swap|mark-cell|mark-icon|dot|mark|glyph|icon|ic)$/u;
/** What the recipe leaves alone by class (app.css). */
const LEFT_ALONE_CLASS = /^(?:rail-cell|icon-swap|mark-cell|mark-icon)$/u;
/** Components whose root is an svg, which the recipe leaves alone. */
const SVG_COMPONENT =
  /^(?:Icon[A-Z]\w*|LiveIcon|Spinner|TaskRing|UsageRing|ProviderLogo|Glyph|Check|action\.icon)$/u;
/** Components that say data-box on their own root (a mark line of their own). */
const BOX_COMPONENT = /^(?:AccountName)$/u;
/** Components that draw only the child they are given. */
const WRAPPER_COMPONENT =
  /^(?:Tip|Tooltip\.Root|Tooltip\.Trigger|Popover\.Root|Popover\.Trigger)$/u;
/** Components that draw words, which the recipe trims. */
const WORDS_COMPONENT =
  /^(?:MorphText|JumpMatch|PendingContent|DropdownMenu\.Shortcut|ContextMenu\.Shortcut)$/u;

interface Node {
  alternate?: { nodes: Node[] } | null;
  attributes?: Node[];
  body?: { nodes: Node[] };
  consequent?: { nodes: Node[] };
  data?: string;
  end: number;
  fragment?: { nodes: Node[] };
  name?: string;
  start: number;
  type: string;
  [key: string]: unknown;
}

export interface Hit {
  file: string;
  line: number;
  tag: string;
  what: string;
}

/** The node's children as the DOM will hold them: blocks flattened. */
function children(nodes: Node[] | undefined): Node[] {
  const out: Node[] = [];
  for (const node of nodes ?? []) {
    if (node.type === "IfBlock") {
      out.push(
        ...children(node.consequent?.nodes),
        ...children(node.alternate?.nodes)
      );
    } else if (node.type === "EachBlock" || node.type === "KeyBlock") {
      out.push(...children(node.body?.nodes));
    } else {
      out.push(node);
    }
  }
  return out;
}

const isElement = (node: Node): boolean =>
  node.type === "RegularElement" || node.type === "SvelteElement";
const isBare = (node: Node): boolean =>
  (node.type === "Text" && Boolean(node.data?.trim())) ||
  node.type === "ExpressionTag";
const visible = (node: Node): boolean =>
  !(node.type === "Text" && !node.data?.trim()) && node.type !== "Comment";
const hasAttribute = (node: Node, name: string): boolean =>
  (node.attributes ?? []).some(
    (a) => a.type === "Attribute" && a.name === name
  );

function classText(node: Node, source: string): string {
  return (node.attributes ?? [])
    .filter(
      (a) =>
        (a.type === "Attribute" && a.name === "class") ||
        a.type === "ClassDirective"
    )
    .map((a) =>
      a.type === "ClassDirective"
        ? ` ${a.name} `
        : namedClass(
            source.slice(a.start, a.end).replace(CLASS_PREFIX, ""),
            source
          )
    )
    .join(" ");
}

/** `class={NAME}`, where the file writes `const NAME = …;`, as that value's words: a row's recipe in a constant is the row's (the attachment chip's ✕ stood 4.17px low unseen). */
function namedClass(written: string, source: string): string {
  const name = written.match(CLASS_NAME)?.[1];
  const value =
    name && source.match(new RegExp(`const ${name} =([\\s\\S]*?);`, "u"))?.[1];
  return value || written;
}

function classes(node: Node, source: string): string[] {
  return classText(node, source).split(SPLIT).filter(Boolean);
}

function isMark(node: Node, source: string): boolean {
  if (node.type === "Component") {
    return MARK_COMPONENT.test(node.name ?? "");
  }
  if (!isElement(node)) {
    return false;
  }
  if (node.name === "svg" || node.name === "img") {
    return true;
  }
  if (classes(node, source).some((c) => MARK_CLASS.test(c))) {
    return true;
  }
  // A cell that holds nothing but a mark is that mark.
  const inside = children(node.fragment?.nodes).filter(visible);
  return inside.length > 0 && inside.every((n) => isMark(n, source));
}

function isWords(node: Node, source: string): boolean {
  if (isBare(node)) {
    return true;
  }
  if (node.type === "Component") {
    return WORDS_COMPONENT.test(node.name ?? "");
  }
  return (
    isElement(node) &&
    !isMark(node, source) &&
    // Words a screen reader alone hears stand beside nothing.
    !classes(node, source).includes("sr-only") &&
    children(node.fragment?.nodes).some(holdsWords)
  );
}

/** A direct child that is words: bare text or a component that draws words. */
const holdsWords = (node: Node): boolean =>
  isBare(node) ||
  (node.type === "Component" && WORDS_COMPONENT.test(node.name ?? ""));

/**
 * The kit's button given an icon and no label: it holds only its icon slot,
 * and says `data-box` on its own root (ui/button).
 */
const iconOnlyButton = (node: Node): boolean =>
  node.type === "Component" &&
  node.name === "Button" &&
  hasAttribute(node, "icon") &&
  !hasAttribute(node, "label") &&
  children(node.fragment?.nodes).filter(visible).length === 0;

/** Whether the recipe can tell what a mark line's child is (see the header). */
function told(node: Node, source: string): boolean {
  if (!visible(node) || isBare(node)) {
    return true;
  }
  if (hasAttribute(node, "data-box") || iconOnlyButton(node)) {
    return true;
  }
  if (node.type === "Component") {
    // A mark component draws an svg or says data-box on its own root; a
    // wrapper (a tooltip) draws its child, which is checked where written.
    return (
      WRAPPER_COMPONENT.test(node.name ?? "") ||
      BOX_COMPONENT.test(node.name ?? "") ||
      MARK_COMPONENT.test(node.name ?? "") ||
      SVG_COMPONENT.test(node.name ?? "") ||
      WORDS_COMPONENT.test(node.name ?? "") ||
      classes(node, source).some((c) => LEFT_ALONE_CLASS.test(c))
    );
  }
  if (!isElement(node)) {
    // `{@render …}`, `{@html …}`: what they draw is checked where it is written.
    return true;
  }
  return (
    node.name === "svg" ||
    node.name === "img" ||
    classes(node, source).some(
      (c) => LEFT_ALONE_CLASS.test(c) || c === "mark-text"
    ) ||
    children(node.fragment?.nodes).some(holdsWords)
  );
}

/** The declarations of every rule in a stylesheet whose selector names `.name`. */
function rulesFor(css: string, name: string): string[] {
  const named = new RegExp(`\\.${RegExp.escape(name)}(?![\\w-])`, "u");
  return [...css.matchAll(RULE)]
    .filter((m) => named.test(m[1] ?? ""))
    .map((m) => m[2] ?? "");
}

/** Whether an element is a scroll container by a utility or its component's styles. */
function scrolls(node: Node, source: string, css: string): boolean {
  const names = classes(node, source);
  return (
    names.some((c) => SCROLL_TOKEN.test(c)) ||
    names.some((c) => rulesFor(css, c).some((body) => SCROLLS.test(body)))
  );
}

/** Whether an element is a flex, grid or table container by a utility or its component's styles. */
function laysOut(node: Node, source: string, css: string): boolean {
  const names = classes(node, source);
  return (
    names.some((c) => LAYS_OUT_TOKEN.test(c)) ||
    names.some((c) => rulesFor(css, c).some((body) => LAYS_OUT.test(body)))
  );
}

/** Whether the recipe leaves an element alone: an svg, an img, a kit cell, a box that says so. */
const leftAlone = (node: Node, source: string): boolean =>
  node.name === "svg" ||
  node.name === "img" ||
  hasAttribute(node, "data-box") ||
  classes(node, source).some((c) => LEFT_ALONE_CLASS.test(c));

/** Whether the comment directly above `siblings[index]` says why it is no mark line. */
function allowedAt(siblings: Node[], index: number): boolean {
  for (let i = index - 1; i >= 0; i -= 1) {
    const prev = siblings[i] as Node;
    if (prev.type === "Text" && !prev.data?.trim()) {
      continue;
    }
    return prev.type === "Comment" && ALLOW.test(prev.data ?? "");
  }
  return false;
}

/** One file's reading: its source, its styles, and where its hits go. */
interface Reading {
  css: string;
  file: string;
  hits: Hit[];
  /** Components imported from the icon barrel or the icon package (`#lib/icons.js`, `@cawco/icons`, its marks), by the name the file gives each: each renders an svg. */
  icons: Set<string>;
  source: string;
}

/** An import from the icon barrel or the icon package: its specifiers. */
const ICON_IMPORT =
  /import\s*\{([^}]*)\}\s*from\s*["'](?:#lib\/icons(?:\.js)?|\$lib\/icons(?:\.js)?|@cawco\/icons(?:\/marks)?)["']/gu;
/** One specifier's local name: `A as B` is `B`. */
const LOCAL_NAME = /(?:\w+\s+as\s+)?(\w+)\s*$/u;

/** The local names `source` imports from the icon barrel or the icon package. */
const iconNames = (source: string): Set<string> =>
  new Set(
    [...source.matchAll(ICON_IMPORT)].flatMap((found) =>
      (found[1] ?? "")
        .split(",")
        .map((spec) => spec.trim().match(LOCAL_NAME)?.[1] ?? "")
        .filter(Boolean)
    )
  );

const lineOf = (r: Reading, at: number): number =>
  r.source.slice(0, at).split("\n").length;
/** The text of an attribute's value as written, or null when it is absent. */
function attributeText(
  node: Node,
  name: string,
  source: string
): string | null {
  const found = (node.attributes ?? []).find(
    (a) => a.type === "Attribute" && a.name === name
  );
  if (!found) {
    return null;
  }
  return source
    .slice(found.start, found.end)
    .replace(`${name}=`, "")
    .replace(/^["'{]|["'}]$/gu, "");
}

/** Whether a kit part is given one of `table`'s looks. */
function given(
  table: Record<string, Record<string, readonly string[] | true>>,
  node: Node,
  source: string
): boolean {
  const looks = table[node.name ?? ""];
  if (node.type !== "Component" || !looks) {
    return false;
  }
  return Object.entries(looks).some(([prop, values]) => {
    const value = attributeText(node, prop, source);
    return value !== null && (values === true || values.includes(value));
  });
}

/** A row on the trim recipe: a mark line. */
const isLine = (r: Reading, node: Node): boolean =>
  RECIPE.test(` ${classText(node, r.source)} `) ||
  RECIPE_CALL.test(classText(node, r.source)) ||
  (node.type === "Component" && PRIMITIVES.has(node.name ?? "")) ||
  given(LOOKS, node, r.source);
/** A mark box: it trims nothing, so its words and boxes ask nothing. */
const isBox = (r: Reading, node: Node): boolean =>
  BOX_RECIPE.test(` ${classText(node, r.source)} `) ||
  BOX_RECIPE_CALL.test(classText(node, r.source)) ||
  (node.type === "Component" && BOX_PRIMITIVES.has(node.name ?? "")) ||
  given(BOX_LOOKS, node, r.source);
const hit = (r: Reading, node: Node, what: string): void => {
  r.hits.push({
    file: r.file,
    line: lineOf(r, node.start),
    tag: `<${node.name}>`,
    what,
  });
};

/** Words beside a mark stand on a mark box, or are elements on a mark line. */
function checkBeside(r: Reading, node: Node, kids: Node[]): void {
  // A mark box, or a row whose marks each place themselves on the first
  // line (`mark-icon`, the mark box's rule for a mark).
  const placed = kids
    .filter((k) => isMark(k, r.source))
    .every((k) => classes(k, r.source).includes("mark-icon"));
  if (isBox(r, node) || placed) {
    return;
  }
  if (kids.some(isBare)) {
    hit(r, node, "bare words beside a mark: wrap them in an element");
  }
  if (!isLine(r, node)) {
    hit(
      r,
      node,
      'words beside a mark on a row that is neither a mark box nor a mark line: give a box of its own room class="mark-box", a row in a line class="mark-line"'
    );
  }
}

/** Every child of a mark line that the recipe cannot tell apart says data-box. */
function checkBoxes(r: Reading, kids: Node[]): void {
  for (const kid of kids.filter(
    (k) => !(told(k, r.source) || r.icons.has(k.name ?? ""))
  )) {
    hit(r, kid, "a box on a mark line that does not say so: add data-box");
  }
}

/** Trimmed words never scroll: Gecko does not trim a scroll container. */
function checkScroll(r: Reading, node: Node, kids: Node[]): void {
  const trimmed = isLine(r, node)
    ? kids.filter(
        (k) =>
          isElement(k) &&
          !hasAttribute(k, "data-box") &&
          children(k.fragment?.nodes).some(isBare)
      )
    : [];
  if (classes(node, r.source).includes("mark-text")) {
    trimmed.push(node);
  }
  for (const kid of trimmed.filter((k) => scrolls(k, r.source, r.css))) {
    hit(
      r,
      kid,
      "words on a mark line that scroll (overflow hidden, auto or truncate): clip them with overflow: clip, which Gecko trims"
    );
  }
}

/**
 * A run the recipe trims is a block container: text-box-trim does not
 * reach a flex, grid or table container, which keeps its whole line and
 * takes the recipe's padding on top of it (a Text states swap grid given
 * the recipe stood 33px around its 20px line).
 */
function checkLaysOut(r: Reading, runs: Node[]): void {
  for (const run of runs.filter((k) => laysOut(k, r.source, r.css))) {
    hit(
      r,
      run,
      "a run the mark line trims lays out as flex, grid or table, which text-box-trim does not reach: it keeps its whole line and the recipe's padding on top. Set its words in a block (the layout inside it), or say data-box where it is a box or a row of its own"
    );
  }
}

/** The runs on `node` the recipe trims: its words on a mark line, and itself as `.mark-text`. */
function runsOf(r: Reading, node: Node, kids: Node[]): Node[] {
  const runs = isLine(r, node)
    ? kids.filter((k) => isElement(k) && !leftAlone(k, r.source))
    : [];
  if (isElement(node) && classes(node, r.source).includes("mark-text")) {
    runs.push(node);
  }
  return runs;
}

function inspect(
  r: Reading,
  node: Node,
  siblings: Node[],
  index: number
): void {
  const kids = children(node.fragment?.nodes);
  const beside =
    kids.some((k) => isMark(k, r.source)) &&
    kids.some((k) => isWords(k, r.source));
  if (beside && !allowedAt(siblings, index)) {
    checkBeside(r, node, kids);
  }
  if (isLine(r, node)) {
    checkBoxes(r, kids);
  }
  checkScroll(r, node, kids);
  checkLaysOut(r, runsOf(r, node, kids));
}

/** A node's child nodes, each with the sibling list it sits in. */
function childLists(node: Node): Node[][] {
  const lists: Node[][] = [];
  for (const key of Object.keys(node)) {
    if (key === "parent" || key === "attributes") {
      continue;
    }
    const value = node[key] as unknown;
    if (Array.isArray(value)) {
      lists.push(
        value.filter(
          (child): child is Node =>
            Boolean(child) && typeof child === "object" && "type" in child
        )
      );
    } else if (value && typeof value === "object") {
      const { nodes, type } = value as { nodes?: Node[]; type?: string };
      if (type) {
        lists.push([value as Node]);
      } else if (Array.isArray(nodes)) {
        lists.push(nodes);
      }
    }
  }
  return lists;
}

function visit(r: Reading, node: Node, siblings: Node[], index: number): void {
  if (node.fragment?.nodes && (isElement(node) || node.type === "Component")) {
    inspect(r, node, siblings, index);
  }
  for (const list of childLists(node)) {
    list.forEach((child, i) => {
      visit(r, child, list, i);
    });
  }
}

export function check(file: string, source: string): Hit[] {
  const ast = parse(source, { modern: true }) as unknown as {
    fragment: { nodes: Node[] };
  };
  const r: Reading = {
    css: STYLE.exec(source)?.[1] ?? "",
    file,
    hits: [],
    icons: iconNames(source),
    source,
  };
  const top = ast.fragment.nodes;
  top.forEach((node, i) => {
    visit(r, node, top, i);
  });
  // A component that draws words into a mark line: what it draws at its top is trimmed there.
  if (WORDS_FILE.test(file)) {
    checkLaysOut(
      r,
      children(top).filter((k) => isElement(k) && !leftAlone(k, source))
    );
  }
  return r.hits;
}

if (import.meta.main) {
  runSvelteCheck({
    find: check,
    said: (one) => `${one.tag}  ${one.what}`,
    failed: (count) =>
      `mark-line:check: ${count} row(s) set words beside a mark that neither the mark box nor the mark line can place. Give a box with room of its own class="mark-box" (or a kit primitive that is one); give a row in a line the recipe (class="mark-line", or a kit primitive that draws it), put its words in elements, and mark a box on the line with data-box; where the mark is not beside the words, say so with <!-- mark-line: why --> directly above the row (apps/dashboard/scripts/mark-line-check.ts; DESIGN.md, Alignment: a mark sits nearer its text than anything else).`,
    passed: (files) =>
      `mark-line:check: ${files} file(s), every mark beside words stands on a mark box or on a mark line with its words in elements`,
  });
}
