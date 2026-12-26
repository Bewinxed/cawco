/**
 * Writes the dashboard's Tailwind variants (src/lib/tokens/variants.css,
 * imported by app.css after theme.css): the house's own, and one named
 * variant per attribute state the components style.
 *
 * The house's own are the media and state conditions the components repeat:
 * hover only where a fine pointer can rest (Tailwind's own is `(hover:
 * hover)`), the pointer kinds, the two schemes and reduced transparency.
 *
 * The named ones: a `[data-<attr>="<value>"]` state is `<attr>-<value>:`
 * (`state-open:`, `tone-fail:`), so a class names a state without an
 * arbitrary variant. ARIA's true states are Tailwind's own
 * (`aria-expanded:`); a false branch is `aria-expanded-false:`, and a
 * non-boolean value its pair (`aria-current-page:`). A state is a
 * candidate when a component's selector reads it, the committed file
 * already names it (its selector since moved into markup), or the lists
 * below seed it; the file holds a candidate only while a class or a
 * `@variant` rule in the tree names it, so a variant nothing uses goes. A
 * class that names a state no selector reads and the file does not hold
 * yet needs its pair in DATA_STATIC.
 *
 * The file is made formatted as `bun fmt` writes it (scripts/fmt.ts
 * `formatText`), so what is written is final.
 *
 *   bun run variants
 *   bun scripts/build-variants.ts --check   (part of `bun run check`: writes
 *     nothing, and fails when the committed file, formatted alike on this
 *     machine's bun (fmt.ts `formattedAlike`), is not what the build makes,
 *     naming each variant it would add or drop)
 */

import { Glob } from "bun";
import { formatText, formattedAlike } from "../../../scripts/fmt";
import { repoFiles } from "../../../scripts/lib/repo-files";
import { besideOf } from "../../../scripts/lib/ui-mocks";
import { FOLDS_ARRIVAL_QUERY } from "../src/lib/cawco/folds-arrival";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/src/", "design/"];

const OUT = "src/lib/tokens/variants.css";

/** What a list row says of itself while it is lit (the `row-lit` variant). */
const ROW_LIT =
  '[data-row-lit="true"], [data-highlighted], [data-command-item][data-selected]';
/** What a resting pointer alone never lights: a row that says whether it is lit, or takes no press. */
const ROW_HELD = '[data-row-lit], :disabled, [aria-disabled="true"]';
/** A row's slot under a resting pointer; one with a box of rows open in it answers by its own row (`ROW_BOX_HOVER`). */
const ROW_HOVER = `:hover:not(${ROW_HELD}, [data-row-box])`;
const ROW_BOX_HOVER = ".row-slot[data-row-box] > .row-fill:hover";
/** A slot whose row ends above its foot, so the next row never touches it: a box of rows open in it, or a note under the row (cawco/row-noted.ts). */
const ROW_APART = "[data-row-box], [data-row-noted]";

/** The components, and the shared sheets beside them (spawn/ns-theme.css): every selector a state is read in. */
const SOURCES = new Glob("src/lib/**/*.{svelte,css}");
const ROUTES = new Glob("src/routes/**/*.svelte");
/** Every file a class or a `@variant` rule can name a variant in. */
const USES = new Glob("src/**/*.{svelte,ts,js,css}");
/**
 * A variant a class writes, `name:` or `name/group:`, with the utility or
 * the next variant straight after it (a declaration's or a sentence's colon
 * takes a space), and not an arbitrary property's (`[box-sizing:…]`) or a
 * container's name (`@max-sm/stop-tray:`).
 */
const CLASS_VARIANT =
  /(?<![\w[/@-])([a-z][a-z0-9-]*)(?:\/[\w-]+)?:(?=[\w[(*&!@-])/gu;
/** A variant a stylesheet's `@variant name { … }` applies. */
const AT_VARIANT = /@variant\s+([a-z][a-z0-9-]*)/gu;
/** A prefix that takes a variant's name after it. */
const PREFIX = /^(?:group|peer|not|in|has)-/u;
/** A component's stylesheet, where `name:` is a declaration. */
const STYLE = /<style\b[^>]*>[\s\S]*?<\/style>/gu;
const PAIR = /\[(data|aria)-([a-z-]+)=["']?([a-z0-9-]+)["']?\]/gu;
/** A variant the committed file names, however a printer spaced it. */
const WRITTEN =
  /@custom-variant\s+[a-z0-9-]+\s*\(\s*&\[(data|aria)-([a-z-]+)=["']?([a-z0-9-]+)["']?\]\s*\)\s*;/gu;
/** Tailwind's own boolean ARIA variants, each `[aria-x="true"]`. */
const ARIA_STATIC = [
  "busy",
  "checked",
  "disabled",
  "expanded",
  "hidden",
  "pressed",
  "readonly",
  "required",
  "selected",
];
/**
 * State pairs a component reads only through a variant's name: written after
 * the source rule that named the selector was converted away (main's
 * NeedsCard `.row[data-kind="tailnet"] > .want`, read as `group-kind-tailnet/row:`).
 */
const DATA_STATIC: { attr: string; value: string }[] = [
  { attr: "kind", value: "tailnet" },
  // Flat tabs on a bar (fluid-tabs Tabs `data-variant`, read as
  // `in-variant-flat:`): their chosen segment a soft fill, no lift.
  { attr: "variant", value: "flat" },
  // A fleet watch notice's row says its why whole (NeedsRow `data-kind`,
  // read as `group-kind-watch/row:`).
  { attr: "kind", value: "watch" },
  // Files' list of artifacts, its floor one row or two (FilesList
  // `data-artifacts-floor`, read as `artifacts-floor-one:`), and its
  // attachments'.
  { attr: "artifacts-floor", value: "one" },
  { attr: "artifacts-floor", value: "two" },
  { attr: "attachments-floor", value: "one" },
  { attr: "attachments-floor", value: "two" },
  // A skeleton's wait (SkeletonOf `data-busy`, read as `group-busy-true/sk:`
  // and `group-busy-false/sk:`): its spoken name is a status inside it,
  // which an `aria-busy` region would hold back.
  { attr: "busy", value: "true" },
  { attr: "busy", value: "false" },
];

const HOUSE = `/* Hover only where a pointer can rest on it: a fine pointer that hovers.
   Tailwind's own asks (hover: hover) alone. group-hover: and peer-hover:
   follow it. */
@custom-variant hover {
  @media (hover: hover) and (pointer: fine) {
    &:hover {
      @slot;
    }
  }
}

/* Anything else that only a resting pointer may show. */
@custom-variant can-hover {
  @media (hover: hover) and (pointer: fine) {
    @slot;
  }
}

@custom-variant no-hover {
  @media not ((hover: hover) and (pointer: fine)) {
    @slot;
  }
}

/* A primary input that cannot hover at all (a finger), whatever else is
   attached: (hover: none), where no-hover: also takes a coarse pointer
   that can hover. */
@custom-variant hover-none {
  @media (hover: none) {
    @slot;
  }
}

@custom-variant coarse {
  @media (pointer: coarse) {
    @slot;
  }
}

@custom-variant fine {
  @media (pointer: fine) {
    @slot;
  }
}

/* shadcn-svelte's state variants, as its stylesheet (shadcn-svelte/tailwind.css,
   no longer imported) writes them, and where it stood: before the theme
   switch. Each matches the kit's two ways of saying a state, at no
   specificity of its own, so a state never outweighs hover: or focus:.
   Both ways stand in one :where(): two selectors under the variant became
   :is(a, b) under a second one (data-open:hover:), which Blink files
   under no key, so it tests them on every element it restyles. */
@custom-variant data-open {
  &:where([data-state="open"], [data-open]:not([data-open="false"])) {
    @slot;
  }
}

/* A control whose own layer stands open: a trigger whose menu, popover,
   dialog or list is showing says \`aria-expanded="true"\` (bits-ui sets it
   on every trigger), and a control that shows and hides a rail says its
   own \`data-open\`. Never \`data-state="open"\`: bits-ui puts its root's
   state on every part (a dialog's Close, the items of an open menu), so a
   control inside an open layer would wear the open wash. \`data-open:\`
   stays the layers' own state (their enter and exit). */
@custom-variant shows-layer {
  &:where([aria-expanded="true"], [data-open]:not([data-open="false"])) {
    @slot;
  }
}

@custom-variant data-closed {
  &:where([data-state="closed"], [data-closed]:not([data-closed="false"])) {
    @slot;
  }
}

@custom-variant data-checked {
  &:where([data-state="checked"], [data-checked]:not([data-checked="false"])) {
    @slot;
  }
}

@custom-variant data-unchecked {
  &:where([data-state="unchecked"], [data-unchecked]:not([data-unchecked="false"])) {
    @slot;
  }
}

@custom-variant data-disabled {
  &:where([data-disabled="true"], [data-disabled]:not([data-disabled="false"])) {
    @slot;
  }
}

@custom-variant data-active {
  &:where([data-state="active"], [data-active]:not([data-active="false"])) {
    @slot;
  }
}

@custom-variant data-horizontal {
  &:where([data-orientation="horizontal"]) {
    @slot;
  }
}

/* The theme class is the one switch (lib/theme.svelte.ts); a part of the
   page drawn in the other scheme says so with \`data-scheme\` (the design
   graph's stage), and what stands in it takes that scheme's look. */
@custom-variant dark (&:where(.dark, .dark *, [data-scheme="dark"], [data-scheme="dark"] *):not(:where([data-scheme="light"], [data-scheme="light"] *)));
@custom-variant light (&:where(:root:not(.dark), :root:not(.dark) *, [data-scheme="light"], [data-scheme="light"] *):not(:where([data-scheme="dark"], [data-scheme="dark"] *)));

/* A control under a held press. \`:active\`, and \`[data-pressed]\` from the
   kit menu Trigger (dropdown-menu-trigger.svelte): its menu opens on the
   press and takes the focus into itself, and Chromium drops \`:active\` with
   it a frame in, so the press never painted. */
@custom-variant pressed (&:is(:active, [data-pressed]));

/* A control that opens a list, a menu or a card: bits-ui writes
   \`aria-haspopup\` on each trigger. It never scales under a press (design.css
   holds its \`--press-scale\` at 1); a kit Button that is one tints instead. */
@custom-variant opens-layer (&:where([aria-haspopup]:not([aria-haspopup="false"])));

@custom-variant reduced-transparency {
  @media (prefers-reduced-transparency: reduce) {
    @slot;
  }
}

/* A fluid tab held down by its own hit (components/ui/fluid-tabs TabItem):
   the press tints the whole segment, its trailing controls included; a
   press on a trailing control leaves it be. The hit is the tab's own child,
   and asked for as one: a press flips \`:active\` on every element up to the
   root, and a descendant asked for sent each of them up its ancestors to
   find the tab (tab-return 1c's press). */
@custom-variant hit-pressed (&:has(> [data-slot="hit"]:active:not(:disabled, [aria-disabled="true"])));

/* A primary input that can hover, whatever its pointer: (hover: hover)
   alone, the pair of hover-none (can-hover also asks for a fine pointer). */
@custom-variant hover-hover {
  @media (hover: hover) {
    @slot;
  }
}

/* A list row that is lit (design.css \`row-fill\`). By its own word, or
   that of the slot it takes its corners from (\`row-slot\`,
   \`row-corners\`; never a menu's row opened from inside the slot): its list's selected row
   (\`data-row-lit="true"\`), or the row the arrow keys or the pointer last
   reached, as bits-ui says it (\`data-highlighted\`, a command item's
   \`data-selected\`). Else by a resting pointer, on the row or anywhere in
   its slot (the controls over its end). A row that says \`data-row-lit\` is
   never lit by the pointer alone: a list its keys lead says "false" on every
   other row, so a pointer left standing on one while the keys walk on
   lights no second. */
@custom-variant row-lit {
  &:is(${ROW_LIT}),
  .row-slot:is(${ROW_LIT}) &:is(.row-corners) {
    @slot;
  }
  @media (hover: hover) and (pointer: fine) {
    &:hover:not(${ROW_HELD}, .row-slot[data-row-lit="false"] .row-corners),
    .row-slot${ROW_HOVER} &:is(.row-corners):not(${ROW_HELD}) {
      @slot;
    }
  }
}
/* A lit row right over another lit one, and one right under (design.css
   \`row-slot\`). The upper asks by a \`:has(+ …)\` of its own, the lower by the
   sibling before it, so no \`:has()\` leaves its subject
   (has-subject-check.ts). A slot with a box of more rows open in it
   (\`data-row-box\`) is hovered by its own row alone, and touches no row
   after it; nor does one with a note under its row (\`data-row-noted\`). */
@custom-variant row-over-lit {
  &:is(${ROW_LIT}):not(${ROW_APART}):has(+ .row-slot:is(${ROW_LIT})) {
    @slot;
  }
  @media (hover: hover) and (pointer: fine) {
    &:is(${ROW_LIT}, ${ROW_HOVER}):not(${ROW_APART}):has(+ .row-slot:is(${ROW_LIT}, ${ROW_HOVER}), + ${ROW_BOX_HOVER}) {
      @slot;
    }
  }
}
@custom-variant row-under-lit {
  .row-slot:is(${ROW_LIT}):not(${ROW_APART}) + &:is(${ROW_LIT}) {
    @slot;
  }
  @media (hover: hover) and (pointer: fine) {
    .row-slot:is(${ROW_LIT}, ${ROW_HOVER}):not(${ROW_APART}) + &:is(${ROW_LIT}, ${ROW_HOVER}, [data-row-box]:has(> .row-fill:hover)) {
      @slot;
    }
  }
}

/* Where hover: is not: no pointer on it, or none that can rest (a finger's
   tap leaves \`:hover\` on what it touched). */
@custom-variant unhovered {
  &:not(:hover) {
    @slot;
  }
  @media not ((hover: hover) and (pointer: fine)) {
    &:hover {
      @slot;
    }
  }
}

/* A row whose link is held down (config SectionRow). */
@custom-variant has-link-active (&:has([data-link]:active));

/* Not hidden by its \`hidden\` attribute (a pane head's fitted controls). */
@custom-variant unhidden (&:not([hidden]));

/* A control standing in a bar's glass group (BarGlass, \`data-glass\`): a
   kit part there takes the glass's contour, a capsule concentric with the
   capsule it stands in (The Concentric Rule), not its own fixed corner.
   What opens from the glass in its markup (a card, a menu, a list, a
   dialog) stands outside it, and a glass in that holds its own items:
   the nearest of them says which (theme.css \`--in-glass\`). */
@custom-variant glass-item (@container style(--in-glass: yes));

/* A window too short for the Files lists' full floors, and one tall enough:
   560px of height. */
@custom-variant short-window {
  @media (height < 560px) {
    @slot;
  }
}
@custom-variant tall-window {
  @media (height >= 560px) {
    @slot;
  }
}

/* The app's narrow line and its other side (is-mobile.svelte.ts
   \`NARROW_QUERY\`): under 900px wide, or a touch screen held upright. What
   the server draws before any script stands on one side or the other by
   these, so it is right at any width from the first paint
   (platform/screen-line.svelte.ts). */
@custom-variant narrow {
  @media (width < 900px), (pointer: coarse) and (orientation: portrait) {
    @slot;
  }
}
@custom-variant wide {
  @media (width >= 900px) and (not (pointer: coarse)), (width >= 900px) and (orientation: landscape) {
    @slot;
  }
}

/* A screen that folds what waited on the person to its bar as a
   conversation arrives (SessionPane \`foldsOnArrival\`: a phone's, a touch
   screen with no hover under the phone breakpoint). The server knows no
   screen: what it draws of a question that waited stands on one side or
   the other by this, until the page knows (composer-stack.svelte.ts
   \`arriving\`, StackPile \`foldsPlaces\`). */
@custom-variant folds-arrival {
  @media ${FOLDS_ARRIVAL_QUERY} {
    @slot;
  }
}
/* What stands on the composer because a question that waited stands on its
   stack, drawn by the server (\`="arriving"\`, ComposerStack \`arrivingAlone\`):
   true on every screen but one that folds the question to its bar
   (\`folds-arrival\`), where nothing stands. Its pill's ground (\`grown\`, the
   stack's \`stack-up\`), and the tray row stepping aside for it (\`aside\`). */
@custom-variant grown {
  &[data-grown]:not([data-grown="arriving"]) {
    @slot;
  }
  @media not (${FOLDS_ARRIVAL_QUERY}) {
    &[data-grown="arriving"] {
      @slot;
    }
  }
}
@custom-variant stack-up {
  &[data-up]:not([data-up="arriving"]) {
    @slot;
  }
  @media not (${FOLDS_ARRIVAL_QUERY}) {
    &[data-up="arriving"] {
      @slot;
    }
  }
}
/* An ask's card's parts are up (Prompt, ParkedPrompt \`data-prompt-shown\`):
   \`="desk"\` while the server's page stands, up on every screen but one
   that folds the question that waited to its bar (\`folds-arrival\`). */
@custom-variant prompt-shown {
  &:where([data-prompt-shown]:not([data-prompt-shown="desk"]) *) {
    @slot;
  }
  @media not (${FOLDS_ARRIVAL_QUERY}) {
    &:where([data-prompt-shown="desk"] *) {
      @slot;
    }
  }
}
@custom-variant aside {
  &[data-aside]:not([data-aside="arriving"]) {
    @slot;
  }
  @media not (${FOLDS_ARRIVAL_QUERY}) {
    &[data-aside="arriving"] {
      @slot;
    }
  }
}

/* A conversation's group takes its side surface as the sheet, not the
   split beside it (layout-policy.svelte.ts \`sideDrawer\`): a fine pointer's
   group under 900px; a coarse pointer's under the phone breakpoint, or on a
   screen under it. By the group's own width (PaneLeaf \`@container/leaf\`), so
   what the server draws before a pane is measured (Split \`drawerFirst\`)
   stands on the side the measured pane will. */
@custom-variant side-drawer {
  @media not (pointer: coarse) {
    @container leaf (width < 900px) {
      @slot;
    }
  }
  @media (pointer: coarse) {
    @container leaf (width < 640px) {
      @slot;
    }
  }
  @media (pointer: coarse) and (width < 640px) {
    @slot;
  }
}

/* The shell's bar floats over the page (Shell \`under\`): said once the page
   has asked its lines (\`data-under\`), and while the server's paint stands
   for each side apart, the bar being another thing on each: the wide
   screen's, hosting the tabs or not (\`data-under-wide\`); the drawer's,
   under 900px, floating over a conversation (\`data-under-drawer\`); and a
   touch screen held upright at 900px or more, which hosts no tabs
   (\`data-under-upright\`). */
@custom-variant under {
  &[data-under] {
    @slot;
  }
  @media (width >= 900px) and (not (pointer: coarse)), (width >= 900px) and (orientation: landscape) {
    &[data-under-wide] {
      @slot;
    }
  }
  @media (width < 900px) {
    &[data-under-drawer] {
      @slot;
    }
  }
  @media (width >= 900px) and (pointer: coarse) and (orientation: portrait) {
    &[data-under-upright] {
      @slot;
    }
  }
}

/* Under a theme switch (theme.svelte.ts marks the root): app.css stops the
   elements' transitions; a pseudo-element names it where it is styled. */
@custom-variant theme-flip (:root[data-theme-flip] &);

/* A <summary>'s marker in WebKit, which draws it as its own pseudo-element
   (Tailwind's \`marker:\` is ::marker). */
@custom-variant details-marker (&::-webkit-details-marker);

/* A tab in a strip while one of its tabs is dragged to a new place
   (tab-drag.svelte.ts sets \`data-reordering\` on the track). */
@custom-variant reordering (:where([data-slot="ff-tabs-list"][data-reordering]) > &);

/* Inside the session details card while it glides to another tab (PaneTabs
   sets \`data-morph\` on the card). */
@custom-variant details-gliding (&:where([data-session-details-popover][data-morph] *));

/* The rendered markdown under a wrapper that cannot pass Markdown's \`.prose\`
   root a class (ToolProse): the root, its blocks, its headings, a heading
   after the first block and a list item after the first. Each carries the
   wrapper and \`.prose\`, so it outranks the plugin's own rules
   (typography.config.ts) in the same layer by weight. */
@custom-variant prose-root (& .prose);
@custom-variant prose-heading (& .prose :is(h1, h2, h3, h4, h5, h6):not(:where([class~="not-prose"], [class~="not-prose"] *)));
@custom-variant prose-block-heading (& .prose > :is(h1, h2, h3, h4):where(:not(:first-child)));
@custom-variant prose-item (& .prose li:where(:not(:first-child)));

/* Inline code in the rendered markdown, on the \`.prose\` root that names it
   (ui/markdown \`PROSE\`): a code span outside a fence, as the plugin's own
   \`prose-code\` reaches every code element and leaves a \`.not-prose\`
   subtree alone. Its subject names \`code\` itself, so the surface ladder
   keys \`prose-chip:recess\` to it (core ladder-steps.ts \`keyed\`). */
@custom-variant prose-chip (& :where(code:not(pre > code)):not(:where([class~="not-prose"], [class~="not-prose"] *)));`;

/** Names Tailwind or the house already give a variant, or begin a functional one. */
const RESERVED =
  /^(row-lit|row-over-lit|row-under-lit|hover|can-hover|no-hover|hover-none|coarse|fine|dark|light|pressed|reduced-transparency|hit-pressed|hover-hover|unhovered|has-link-active|unhidden|glass-item|short-window|tall-window|narrow|wide|folds-arrival|grown|stack-up|prompt-shown|aside|side-drawer|under|details-marker|reordering|details-gliding|prose-root|prose-heading|prose-block-heading|prose-item|prose-chip|theme-flip|node-focus-visible|focus-within|focus-visible|placeholder-shown|read-only|in-range|out-of-range|user-valid|user-invalid|motion-safe|motion-reduce|contrast-more|contrast-less|forced-colors|inverted-colors|pointer-.*|any-pointer-.*|details-content|(group|peer|has|not|in|data|supports|max|min|nth|nth-last|nth-of-type|nth-last-of-type)-.*)$/u;

interface Pair {
  attr: string;
  kind: "data" | "aria";
  value: string;
}

/**
 * A value as a variant name spells it: a leading minus as `minus-`, so
 * `data-delta="-1"` is `delta-minus-1:`, not `delta--1:`, which Biome
 * 2.6.2's Tailwind class parser rejects ("Expected a value but instead
 * found '-'").
 */
const valueName = (value: string): string =>
  value.startsWith("-") ? `minus-${value.slice(1)}` : value;
const variantName = ({ kind, attr, value }: Pair) =>
  kind === "data"
    ? `${attr}-${valueName(value)}`
    : `aria-${attr}-${valueName(value)}`;
const selector = ({ kind, attr, value }: Pair) =>
  `&[${kind}-${attr}="${value}"]`;

/** The pairs one component's selectors read; an ARIA true state stands for its false branch. */
const pairsIn = (text: string): Pair[] =>
  [...text.matchAll(PAIR)].map(([, kind, attr, value]) =>
    kind === "aria" && value === "true"
      ? { kind: "aria", attr, value: "false" }
      : { kind: kind as Pair["kind"], attr, value }
  );

/** The dashboard's files one of `globs` names, a mock file by its place beside its component. */
const filesOf = (...globs: Glob[]): string[] =>
  repoFiles(["src"], process.cwd()).filter((path) =>
    globs.some((glob) => glob.match(besideOf(path)))
  );

/** The pairs the tree's selectors read. */
async function treePairs(): Promise<Pair[]> {
  const paths = filesOf(SOURCES, ROUTES).filter(
    (path) => !path.startsWith("src/lib/tokens/")
  );
  const texts = await Promise.all(paths.map((path) => Bun.file(path).text()));
  return texts.flatMap(pairsIn);
}

/**
 * Every variant name a class or a `@variant` rule in the tree writes:
 * `tone-fail:`, and under a prefix that takes a variant after it
 * (`group-tone-fail/row:`, `peer-`, `not-`, `in-`, `has-`), the name
 * after each prefix too. In a stylesheet only `@variant` names one.
 */
async function usedNames(): Promise<Set<string>> {
  const paths = filesOf(USES).filter((path) => path !== OUT);
  const used = new Set<string>();
  for (const path of paths) {
    const text = await Bun.file(path).text();
    const markup = path.endsWith(".css") ? "" : text.replace(STYLE, "");
    for (const [, written = ""] of [
      ...markup.matchAll(CLASS_VARIANT),
      ...text.matchAll(AT_VARIANT),
    ]) {
      for (let name = written; name !== ""; name = name.replace(PREFIX, "")) {
        used.add(name);
        if (!PREFIX.test(name)) {
          break;
        }
      }
    }
  }
  return used;
}

/** The pairs the file already names: kept while something names them. */
async function writtenPairs(): Promise<Pair[]> {
  const file = Bun.file(OUT);
  if (!(await file.exists())) {
    return [];
  }
  const text = await file.text();
  return [...text.matchAll(WRITTEN)].map(([, kind, attr, value]) => ({
    kind: kind as Pair["kind"],
    attr,
    value,
  }));
}

const pairs = new Map<string, Pair>();
const add = (pair: Pair) => {
  const name = variantName(pair);
  const before = pairs.get(name);
  if (before && selector(before) !== selector(pair)) {
    throw new Error(
      `${selector(before)} and ${selector(pair)} would both be ${name}:`
    );
  }
  if (RESERVED.test(name)) {
    throw new Error(
      `${selector(pair)} would be ${name}:, a name Tailwind or the house already gives`
    );
  }
  pairs.set(name, pair);
};
for (const attr of ARIA_STATIC) {
  add({ kind: "aria", attr, value: "false" });
}
for (const { attr, value } of DATA_STATIC) {
  add({ kind: "data", attr, value });
}
const [written, read, used] = await Promise.all([
  writtenPairs(),
  treePairs(),
  usedNames(),
]);
for (const pair of [...written, ...read]) {
  add(pair);
}
for (const name of pairs.keys()) {
  if (!used.has(name)) {
    pairs.delete(name);
  }
}

const named = [...pairs]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, pair]) => `@custom-variant ${name} (${selector(pair)});`);
const made = await formatText(
  OUT,
  [
    "/* Generated by `bun run variants` (scripts/build-variants.ts). Do not edit:",
    "   change the script, or the selectors in the components, and rebuild. */",
    "",
    HOUSE,
    "",
    '/* One per attribute state a component styles: [data-tone="fail"] is',
    '   tone-fail:, [aria-expanded="false"] is aria-expanded-false:. */',
    ...named,
    "",
  ].join("\n")
);
if (process.argv.includes("--check")) {
  const committed = await Bun.file(OUT).text();
  if (await formattedAlike(OUT, committed, made)) {
    console.log(
      `variants: ${pairs.size} named variants, as the committed file says them`
    );
    process.exit(0);
  }
  const lines = (text: string) => new Set(text.split("\n"));
  const [was, now] = [lines(committed), lines(made)];
  const changed = [
    ...[...now].filter((l) => !was.has(l)).map((l) => `  + ${l}`),
    ...[...was].filter((l) => !now.has(l)).map((l) => `  - ${l}`),
  ];
  console.error(
    `variants: ${OUT} is unlike what the build makes (run bun run variants):\n${changed.join("\n") || "  (whitespace or order)"}`
  );
  process.exit(1);
}
await Bun.write(OUT, made);
console.log(`variants.css: ${pairs.size} named variants`);
