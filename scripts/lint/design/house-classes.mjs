// The house's class rules: a class the system has a single way to write,
// refused where it is written another way, each with the way it is written
// (the decisions ledger, design/ledger/lint-rules.md). Each finds its class
// on a class site as the other design rules read them (classes.mjs
// `sitesOf`: a tag's class list, a `cn`/`tv` call), whatever its variants.
//
// - house/hit-area: a control's tap area is @regular-ppl/hitbox, sized by
//   the house's rule (design.css, its import: "owner's pick 2026-11-24, kept
//   on his answer of the same day, 'Package, sized by our rule'"): `hitbox`
//   with `pointer-coarse:hitbox:touch-area` under a finger and
//   `pointer-fine:hitbox:pointer-area` under a mouse. The house's own
//   `touch-hit`, `touch-hit-always` and `pointer-hit`, a second `::after`
//   of their own, are gone (scripts/codemods/hit-area.ts).
// - house/focus-by-recipe: in feature code, a focus drawn by hand (an
//   outline, ring, border, shadow or fill under `focus:`, `focus-visible:`
//   or `focus-within:`). Focus is the recipe's (the owner's picks,
//   2026-11-24): the coral edge and its halo (`focus-halo`, and
//   `focus-halo-within` on a card a covering link opens), a row's fill
//   (`focus-fill`, `focus-fill-within`), a text field's caret
//   (scripts/codemods/focus-to-recipe.ts).
// - house/rhythm-steps: a padding, margin, gap or space on Tailwind's
//   number scale (`gap-2`, `py-2.5`). A distance says how two things are
//   related (DESIGN.md, System, Space): `inside`, `items`, `groups`,
//   `sections`, or a surface's `inset`; a length that is none of them is a
//   token named for what it is.
// - house/icon-no-scale: an icon never scales, not even through a swap: a
//   swap cross-fades or turns in place at full size (the owner, 2026-12-10,
//   ask_f205b1e4: "icons never scale, not even during a swap"). On an icon
//   (an icon component, or an svg a box aims a class at), a `scale-*`, a
//   transition that names `scale`, or an animation whose keyframes scale is
//   refused; a mirror for a right-to-left page (`rtl:-scale-x-100`) keeps
//   its size and passes.
// - house/type-role: in feature code, text takes its role from what it does
//   (DESIGN.md, Colour, focus and type: `type-meta`, `type-code`,
//   `type-body`, `type-label`, `type-title`, `type-kpi`), each with its own
//   size and line; the owner, 2026-11-23: "10 trillion tokens and 10
//   trillion text sizes, this is incoherence of the incoherent". A bare
//   size (`text-sm`, `text-base`, `text-lg`, `text-xl`) and a line off the
//   type scale (`leading-sm`, `leading-base`, `leading-lg`, `leading-code`,
//   a number or an arbitrary value) are refused. A line box sized to a box a
//   token names (`leading-icon-20`, `leading-control-sm`) is layout, not a
//   type step, and passes, as do `leading-none` and `leading-0`.
// - house/one-corner-system: one library for every nested radius,
//   tailwind-super-corners (the owner's pick 2026-11-24, "use this for
//   all", design.css; the design-system-audit page's "super-corners, ends
//   marked": "Our corner helpers deleted"). The house's own corner helpers
//   (`concentric-*`, `r-outer-*`, `r-inset-*`, `r-join-*`) are refused, and
//   so is a radius worked out by hand (`rounded-(--x)`, `rounded-[…]`) but
//   for a radius the component measures at run time (measured.mjs) and
//   `rounded-inherit`'s own word. `rounded-full` is the house's fifth
//   radius, `rounded-pill`.
// - house/status-role: status hues mean state, label hues mean identity
//   (theme.css: the status roles `danger`, `caution`, `needs`, `success`,
//   `live`; the labels `label-<hue>`). A colour named by its legacy hue
//   (`text-red`, `bg-green`, `var(--color-orange)`) says neither, so it is
//   refused: a state takes its role, an identity (a stage, a project, a
//   chip's kind, a change's added and removed lines) its label.
// - house/z-layer: the page stacks on its four layers (DESIGN.md, System:
//   `bar`, `sheet`, `float`, `top`) and the orders theme.css names beside
//   them (`--layer-dock`, `--layer-flight`, …). A `z-<n>` of 10 or more, or
//   a z worked out where it is set (`style:--z="calc(…)"`, a `zIndex` or
//   `z-index` of a `calc()`), is refused; a small local order (`z-1` …
//   `z-9`) inside one component's own stacking context stands.
// - house/no-border-over-lift: an edge is a ring over a contact shadow,
//   never a border over a shadow (the decisions ledger, L6; theme.css's edge
//   rule). One class string that draws a border colour (`border-ui`) beside
//   a lifted or shadowed recipe (`lift`, `recess`, `surface*`, `edge-*`,
//   `control*`, `pick-key`, `tip`, a `shadow-*` other than `shadow-none`) is
//   refused, under the same variant; its edge is a ring (`inset-ring`). A
//   control's transparent border and a hairline rule with no shadow pass.
// - house/no-hand-ground: a piece takes its ground from where it stands (the
//   decisions ledger, L3; the owner, 2026-12-03: "it needs to be THE SAME
//   LEVEL so it's the same color"; 2026-12-10: "why are we still
//   handrolling"). In feature code a resting ground painted by hand is
//   refused: the page's ground roles (`bg-bg`, `bg-bg-2`, at any share) and
//   the ladder's ground read by hand (`bg-(--ground)`,
//   `bg-(--surface-ground)`). A recess is the kit's Well, a card its
//   Elevated, a ground its surface already paints is no class at all, and
//   what must hide what lies under it on its own level (a page's root over
//   the body, a sticky head, a fade's backing) is `ground-here` (theme.css).
//   A ground a state scopes is house/no-hand-control-layer's.
// - house/no-hand-control-layer: a control's layers are the control
//   surface's (theme.css `control`; the decisions ledger, M4). In feature
//   code a `bg-*` under `hover:`, `active:`, `can-hover:` or `pressed`, an
//   `active:scale-*`, and a ground a state scopes (a state variant, a branch
//   a condition picks, a class directive) are refused.
// - house/no-recipe-outside-kit: feature code names no surface utility
//   (e3f4a9f604; the decisions ledger, L4). In feature code the ladder's
//   and the controls' recipes named by hand (`lift`, `recess`, `surface*`,
//   `edge-*`, `steps-*`, `control*`, …) are refused: it mounts the kit part
//   that draws them.
// - house/fold-room: every box that clips down the page keeps room under
//   what it holds for a lift there (tokens.css `--fold-reach`), or a
//   lifted piece at its foot has its shadow cut at the fold. Its foot is
//   `kit-edge-fade-block`'s or `fold-room-<step>` (design.css), which keep
//   that floor; a padding that sets the foot (`pb-*`, `pbe-*`, `py-*`,
//   `p-*`) and a clip with no foot said are refused, but for one whose
//   content is flat (`fold-flat`, cut words, text or media), and so is
//   `overflow-clip-margin`.
// - house/clip-both-axes: a box clips both axes (`overflow-clip`), or
//   scrolls. One that clips a single axis is refused, but for a line of
//   text: until WebKit bug 330142's fix is in the oldest Safari the product
//   meets, what is composited in it is drawn up to a point off. The CSS half
//   is Biome's (scripts/lint/clip-both-axes.grit).
// - house/overscroll-by-kit: a scroller's overscroll is the kit's
//   (design.css `overflow-auto` and its like): the outermost box holds the
//   drag that reaches its end, and one inside another scroller hands it on.
//   An `overscroll-*` written by hand is refused: one that contains swallowed
//   every wheel over a nested box with nothing to scroll (a comment's thread,
//   the owner, 2026-12-22). `overscroll-x-none` passes: a column that never
//   pans sideways (ui/sidebar SidebarContent) says so.
import fs from "node:fs";
import path from "node:path";
import { sitesOf } from "./classes.mjs";
import { iconImports, isIcon } from "./icon-size.mjs";
import { MEASURED } from "./measured.mjs";
import { DASHBOARD, eachNode, parentOf } from "./model.mjs";
import { declarationsOf, splitVariants } from "./tailwind.mjs";

/** Each class on a class site whose base `refuse` names, with its message. */
const classesWhere = (refuse) => (model) => {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const message = refuse(splitVariants(entry.name).base, entry, site);
      if (message) {
        findings.push({ start: entry.start, end: entry.end, message });
      }
    }
  }
  return findings;
};

/** A padding that sets a box's block end, whatever else it sets. */
const FOOT_PADDING = /^(?:p|py|pb|pbe)-/u;
/**
 * An overflow that clips down the page, so its foot is a fold: one that
 * scrolls or clips both ways or down (`overflow-hidden`, `overflow-y-auto`,
 * `overflow-clip`), and one said across alone that scrolls or hides
 * (`overflow-x-auto`, `-scroll`, `-hidden`), whose down axis computes to
 * auto. `overflow-x-clip` leaves the down axis visible.
 */
export const FOLDS =
  /^overflow(?:-y)?-(?:auto|scroll|hidden|clip)$|^overflow-x-(?:auto|scroll|hidden)$/u;
/** What keeps a clip's foot clear of its lift: the house's block scroller, its foot said as `fold-room-*`, or the fold's room past it (`fold-bleed`). */
const KEEPS_FOOT = /^(?:kit-edge-fade-block|fold-room-.+|fold-bleed)$/u;
/** A clip that cuts its words at its edge: what it holds is text. */
const CUTS_WORDS = /^(?:truncate|text-ellipsis|line-clamp-.+)$/u;
/** Elements that hold text alone. */
const TEXT_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "label"]);
/** Whether a box's `axis` scrolls or is hidden, by its own class or by both axes'. */
const closesAxis = (bases, axis) =>
  bases.some((base) =>
    [
      `overflow-${axis}-auto`,
      `overflow-${axis}-scroll`,
      `overflow-${axis}-hidden`,
      "overflow-auto",
      "overflow-scroll",
      "overflow-hidden",
      "overflow-clip",
    ].includes(base)
  );
/** Elements that hold text or media alone, never a lifted piece. */
const FLAT_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "label",
  "pre",
  "code",
  "textarea",
  "img",
  "video",
  "audio",
  "canvas",
  "svg",
  "picture",
  "iframe",
]);
/** A margin past a clip by `overflow-clip-margin`, which no browser the house ships to draws as written. */
const CLIP_MARGIN = /^(?:clip-margin-.+|\[overflow-clip-margin:.*\])$/u;

/**
 * The classes that style one element: a tag's whole class list, or one
 * string of a recipe or helper (a recipe's strings may style different
 * elements, its slots and its variants).
 */
export function elementGroups(model) {
  return sitesOf(model, { follow: false }).flatMap((site) =>
    site.tag
      ? [{ entries: site.entries, tag: site.tag.name ?? null }]
      : stringsOf(model, site).map((entries) => ({ entries, tag: null }))
  );
}

/** Whether a clip's content can never hold a lifted piece: it says so (`fold-flat`), cuts its words, or is text or media. */
export const holdsFlat = (group, bases) =>
  bases.some((base) => base === "fold-flat" || CUTS_WORDS.test(base)) ||
  (group.tag !== null && FLAT_TAGS.has(group.tag));

/** Each class that sets a margin past its clip (`overflow-clip-margin`), refused. */
const clipMargins = (bases) =>
  bases
    .filter(({ base }) => CLIP_MARGIN.test(base))
    .map(({ entry }) => ({
      start: entry.start,
      end: entry.end,
      message: `"${entry.name}" sets overflow-clip-margin: Chrome computes one written with calc() to 0px and Safari has none, so nothing passes the clip. Give the clip padding and pull it back by a negative margin as far, or \`fold-room-*\` at its foot.`,
    }));

/**
 * house/fold-room: every box that clips down the page (a scroller, an
 * `overflow-hidden` or `-clip` box, a sideways scroller, whose down axis
 * computes to auto) keeps room under what it holds for the lift of what
 * stands in it (tokens.css `--fold-reach`), so a lifted piece at its foot
 * keeps its shadow at the fold. Its foot is the house's block scroller's
 * (`kit-edge-fade-block`) or `fold-room-<step>`, which keep that floor; a
 * padding that sets the foot (`pb-*`, `pbe-*`, `py-*`, `p-*`) stands over
 * it and is refused, as is a clip that says no foot at all. A clip whose
 * content is flat says `fold-flat` (design.css) and keeps its own step; one
 * that cuts its words (`truncate`, `text-ellipsis`, `line-clamp-*`) or is
 * text or media (FLAT_TAGS) passes as it is. A margin past the clip by
 * `overflow-clip-margin` is refused: Chrome computes it to 0px written
 * with calc() and Safari has none.
 */
export function foldRooms(model) {
  const findings = [];
  for (const group of elementGroups(model)) {
    const bases = group.entries.map((entry) => ({
      entry,
      base: splitVariants(entry.name).base,
    }));
    findings.push(...clipMargins(bases));
    const folds = bases
      .filter(({ base }) => FOLDS.test(base))
      .map(({ entry }) => entry);
    const kit = bases.some(({ base }) => base === "kit-edge-fade-block");
    if (!(folds.length > 0 || kit)) {
      continue;
    }
    if (
      holdsFlat(
        group,
        bases.map(({ base }) => base)
      )
    ) {
      continue;
    }
    for (const { entry, base } of bases) {
      if (FOOT_PADDING.test(base)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" pads a clip's foot over the room a lift needs there (tokens.css \`--fold-reach\`), so a lifted piece at its foot has its shadow cut at the fold. Say the foot as \`fold-room-<step>\`, which keeps that room (\`fold-room-0\` for none past it), and the other sides on their own (\`px-*\`, \`pt-*\`); a clip whose content is flat says \`fold-flat\` and keeps its padding.`,
        });
      }
    }
    if (!bases.some(({ base }) => KEEPS_FOOT.test(base))) {
      for (const entry of folds) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" clips with no room at its foot for a lift there (tokens.css \`--fold-reach\`), so a lifted piece at its foot has its shadow cut at the fold. Say its foot as \`fold-room-<step>\` (\`fold-room-0\` for the fold's room alone; \`fold-bleed\` for a box that sizes to what it holds), or \`fold-flat\` where no lift stands at its foot (rows, words, a picture, a pane a scroller fills).`,
        });
      }
    }
  }
  return findings;
}

/** A clip on one axis, the other named by {@link OTHER_AXIS}. */
const ONE_AXIS_CLIP = /^overflow-(x|y)-clip$/u;
const OTHER_AXIS = { x: "y", y: "x" };
/** What the box holds is a line of text, which nothing composites. */
const ONE_LINE = /^whitespace-nowrap$/u;
/**
 * house/clip-both-axes: a box that clips one axis and leaves the other open.
 * WebKit draws such a clip 2^25px long on the open axis, and a composited
 * layer in it (a transform or an opacity that moves, a `will-change`, a
 * sticky or scrolling box) at 2^24px down it, where a float steps by 2px:
 * drawn up to a point off what it stands beside (bug 330142, seen on iOS
 * 27.3 as a gap between the composer and its cards). An axis that scrolls or
 * hides computes the clip beside it to `hidden`, so it closes both.
 */
export function oneAxisClips(model) {
  const findings = [];
  for (const group of elementGroups(model)) {
    const bases = group.entries.map((entry) => splitVariants(entry.name).base);
    const text =
      (group.tag !== null && TEXT_TAGS.has(group.tag)) ||
      bases.some((base) => CUTS_WORDS.test(base) || ONE_LINE.test(base));
    if (text) {
      continue;
    }
    for (const [at, entry] of group.entries.entries()) {
      const axis = ONE_AXIS_CLIP.exec(bases[at])?.[1];
      const closed =
        axis &&
        bases.some((base) => base === `overflow-${OTHER_AXIS[axis]}-clip`);
      if (!axis || closed || closesAxis(bases, OTHER_AXIS[axis])) {
        continue;
      }
      findings.push({
        start: entry.start,
        end: entry.end,
        message: `"${entry.name}" clips one axis and leaves the other open: WebKit draws what is composited in such a box up to a point off (WebKit bug 330142, webkit.org/b/330142). Clip both (\`overflow-clip\`), and where something must pass the axis that was open, give the box padding there and pull it back by a negative margin as far, or \`fold-bleed\` at its foot. A line of text passes as it is (\`truncate\`, \`text-ellipsis\`, \`whitespace-nowrap\`).`,
      });
    }
  }
  return findings;
}

const OVERSCROLL = /^overscroll-(?!x-none$)/u;

/** house/overscroll-by-kit: a scroller's overscroll said by hand, over the kit's own rule. */
export const overscrollByHand = classesWhere((base) =>
  OVERSCROLL.test(base)
    ? `"${base}" says a scroller's overscroll by hand. The kit's \`overflow-auto\`, \`overflow-y-auto\` and \`overflow-x-auto\` say it (design.css): the outermost scroller holds a drag at its end, and one inside another hands it on, where a box that contains with nothing to scroll swallows the wheel. Take the class off.`
    : null
);

const OLD_HIT = new Set(["touch-hit", "touch-hit-always", "pointer-hit"]);

/** house/hit-area: the house's own tap-area utilities, where the package draws the area. */
export const hitAreas = classesWhere((base) =>
  OLD_HIT.has(base)
    ? `"${base}" draws a tap area of its own. A control's area is the hitbox package's, sized by the house's rule: \`hitbox pointer-coarse:hitbox:touch-area\` under a finger, \`pointer-fine:hitbox:pointer-area\` under a mouse (\`hitbox hitbox:touch-area\` at every pointer).`
    : null
);

/** The kit, the token sheets and the board's foundations, which draw the system itself. */
const SYSTEM = /^src\/lib\/(?:components\/ui|tokens|design-board)\//u;
/** Whether a file is feature code: under src/, outside what draws the system. */
export const isFeature = (file) => !SYSTEM.test(file);

const FOCUS_VARIANT = /^(?:focus|focus-visible|focus-within)$/u;
const FOCUS_DRAWS = /^-?(?:outline|ring|border|shadow|bg)(?:-|$)/u;

const drawsFocus = (base, entry) => {
  const { variants } = splitVariants(entry.name);
  return variants.some((v) => FOCUS_VARIANT.test(v)) && FOCUS_DRAWS.test(base)
    ? `"${entry.name}" draws a focus by hand. Focus is the recipe's: the coral edge and its halo (\`focus-halo\`, \`focus-halo-within\` on a card a covering link opens), or a row's fill (\`focus-fill\`); a text field shows its caret (the owner's picks, 2026-11-24).`
    : null;
};

const BARE_SIZE = /^text-(?:sm|base|lg|xl)$/u;
const SCALE_LINE =
  /^leading-(?:sm|base|lg|code|[1-9]\d*(?:\.\d+)?|\[[^\]]*\]|\(--[^)]*\))$/u;

const offRole = (base) => {
  if (BARE_SIZE.test(base)) {
    return `"${base}" sets a size of its own. Text takes its role from what it does (\`type-meta\`, \`type-code\`, \`type-body\`, \`type-label\`, \`type-title\`, \`type-kpi\`), with the role's own size and line.`;
  }
  if (SCALE_LINE.test(base)) {
    return `"${base}" sets a line of its own. A role carries its own line (\`type-code\` 13/20, \`type-meta\` 13 on its line); text takes its role and nothing beside it.`;
  }
  return null;
};

/** house/type-role: a bare text size or a line off a role, in feature code. */
export const typeOffRole = (model, { file = "" } = {}) =>
  isFeature(file) ? classesWhere(offRole)(model) : [];

const HELPER = /^(?:concentric(?:-.+)?|r-(?:outer|inset|join)-.+)$/u;
const FULL = /^rounded(?:-[a-z]{1,2})?-full$/u;
const HAND_RADIUS =
  /^rounded(?:-[a-z]{1,2})?-(?:\[([^\]]*)\]|\((--[\w-]+)\))$/u;

const THEME = path.join(DASHBOARD, "src/lib/tokens/theme.css");
const RADIUS_TOKEN = /^\s*--radius-([\w-]+)\s*:\s*([^;]+);/gmu;
/**
 * A radius worked out by hand: a pad taken off a radius (the inner-corner
 * maths tailwind-super-corners does), or a component's own slot read as
 * one (`var(--shape)`, a one-word custom property a part sets on itself).
 * The same test as scripts/lint/concentric-by-library.grit, which holds
 * every stylesheet Biome reads; theme.css is none of them.
 */
const HAND_RADIUS_VALUE =
  /var\(\s*--radius-[\w-]+\s*\)\s*-\s|var\(\s*--[a-z]+\s*\)/u;
const TOKEN_RADIUS = /^rounded(?:-[a-z]{1,2})?-([\w-]+)$/u;
let handTokens;
/** The theme's radius tokens worked out by hand, by name. */
const handRadiusTokens = () => {
  if (!handTokens) {
    handTokens = new Set();
    const text = fs.readFileSync(THEME, "utf8");
    for (const [, name, value] of text.matchAll(RADIUS_TOKEN)) {
      if (HAND_RADIUS_VALUE.test(value)) {
        handTokens.add(name);
      }
    }
  }
  return handTokens;
};

/** house/one-corner-system: a corner helper of the house's, or a radius by hand. */
export const cornersOffSystem = (model, { file = "" } = {}) => {
  const measured = new Set(MEASURED[file] ?? []);
  return classesWhere((base) => {
    const token = TOKEN_RADIUS.exec(base)?.[1];
    if (token && handRadiusTokens().has(token)) {
      return `"${base}" reads --radius-${token}, a radius theme.css works out by hand. A nested corner is tailwind-super-corners': the container says its corner and pad (\`rounded-*\`, \`p-*\`), and what it holds takes \`sc-concentric\`.`;
    }
    if (HELPER.test(base)) {
      return `"${base}" is the house's own corner helper. Every nested radius is tailwind-super-corners': a container says its corner and pad as \`rounded-*\` and \`p-*\` say them, what it holds takes \`sc-concentric-<radius>\` (\`sc-t-\`, \`sc-l-\` for a side), and an item in a glass row takes \`glass-at\`.`;
    }
    if (FULL.test(base)) {
      return `"${base}" is no radius of the house's. A round end is \`rounded-pill\`.`;
    }
    const hand = HAND_RADIUS.exec(base);
    if (hand && !measured.has(hand[2]) && hand[1] !== "inherit") {
      return `"${base}" works a radius out by hand. A radius is one of the house's five (\`rounded-xs\` … \`rounded-pill\`), concentric through tailwind-super-corners (\`sc-concentric-<radius>\`); a radius measured at run time is named in measured.mjs.`;
    }
    if (hand && hand[1] === "inherit") {
      return `"${base}": the house writes it \`rounded-inherit\`.`;
    }
    return null;
  })(model);
};

const HUE = "(?:red|orange|yellow|green|cyan|blue|purple)";
const HUE_CLASS = new RegExp(
  `(?<=^|[\\s"'\`:{(])-?(?:text|bg|border(?:-[a-z]{1,2})?|ring|inset-ring|fill|stroke|outline|decoration|from|to|via|caret|accent|shadow)-${HUE}(?:/\\d+)?(?=$|[\\s"'\`}),])`,
  "gu"
);
const HUE_VAR = new RegExp(`var\\(--color-${HUE}\\)`, "gu");
const HUE_MESSAGE =
  "names a colour by its old hue, which says neither a state nor an identity. A state takes its role (`danger`, `caution`, `needs`, `success`, `live`); an identity (a stage, a project, a chip's kind, a change's lines) its label (`label-<hue>`, its wash `label-<hue>-tint`).";

/**
 * house/status-role: a colour named by its legacy hue, as a class wherever
 * the file writes one (a class list, a recipe's string, a map of classes)
 * or as a variable.
 */
export function statusHues(model) {
  const findings = [];
  for (const re of [HUE_CLASS, HUE_VAR]) {
    for (const m of model.text.matchAll(re)) {
      findings.push({
        start: m.index,
        end: m.index + m[0].length,
        message: `"${m[0]}" ${HUE_MESSAGE}`,
      });
    }
  }
  return findings;
}

const HIGH_Z = /^-?z-(?:\d{2,}|\[[^\]]*\])$/u;
const Z_SUM =
  /(?:style:--z[\w-]*=|zIndex\s*[:=]\s*|z-index:\s*)["'`{]*calc\(/gu;

/** house/z-layer: a high z by hand, or a z worked out where it is set. */
export function zByHand(model) {
  const findings = classesWhere((base) =>
    HIGH_Z.test(base)
      ? `"${base}" stacks by hand. The page stacks on its layers: \`z-(--layer-bar)\`, \`--layer-sheet\`, \`--layer-float\`, \`--layer-top\`, or an order theme.css names beside them (\`--layer-dock\`, \`--layer-flight\`, …); a local order inside one component stays under 10.`
      : null
  )(model);
  for (const m of model.text.matchAll(Z_SUM)) {
    findings.push({
      start: m.index,
      end: m.index + m[0].length,
      message:
        "A z worked out where it is set. Name the order once in theme.css beside the four layers (`--layer-<what stands there>`) and read it (`z-(--layer-…)`, `var(--layer-…)`).",
    });
  }
  return findings;
}

const LIFTED =
  /^(?:lift(?:-.+)?|recess|code-well|surface(?:-.+)?|edge-.+|control(?:-.+)?|pick-key|tip|shadow-(?!none$).+)$/u;
const BORDER_INK =
  /^border(?:-[xytrblse]{1,2})?-(?!transparent$|current$|none$|solid$|dashed$|dotted$|double$|hidden$|\d|\[|\()[a-z][\w-]*(?:\/\d+)?$/u;
const QUOTE = /["'`]/u;

/** A site's classes string by string: a recipe's variants are strings of their own. */
function stringsOf(model, site) {
  const strings = [];
  let last = null;
  for (const entry of site.entries) {
    if (!last || QUOTE.test(model.text.slice(last.end, entry.start))) {
      strings.push([]);
    }
    strings.at(-1).push(entry);
    last = entry;
  }
  return strings;
}

/** One string's classes grouped by their variants, each with its base. */
function byVariant(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const { base, variants } = splitVariants(entry.name);
    const key = variants.join(":");
    groups.set(key, [...(groups.get(key) ?? []), { entry, base }]);
  }
  return [...groups.values()];
}

/**
 * house/no-border-over-lift: a border colour beside a lifted or shadowed
 * recipe in one class string, under one variant.
 */
export function bordersOverLift(model) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    const groups = stringsOf(model, site).flatMap(byVariant);
    for (const group of groups.filter((g) =>
      g.some(({ base }) => LIFTED.test(base))
    )) {
      for (const { entry } of group.filter(({ base }) =>
        BORDER_INK.test(base)
      )) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" draws a border over a shadow. An edge is a ring over a contact shadow (the decisions ledger, L6): \`inset-ring inset-ring-<ink>\`, or the recipe's own edge.`,
        });
      }
    }
  }
  return findings;
}

/** A utility that paints a colour: a ground, a ring, a fade's stop, an ink. */
const PAINTS =
  "(?:bg|ring|inset-ring|ring-offset|outline|border(?:-[xytrblse]|-[bi][se])?|divide|from|via|to|fill|stroke|text|shadow|inset-shadow|caret|accent|decoration|placeholder)";
/** The ladder's grounds by their custom properties (tokens.css, each level's rule). */
const LADDER_GROUNDS =
  "--(?:ground(?:-(?:up|down|float|clear))?|surface-ground|glass(?:-up)?)";
/**
 * A ground painted by hand: the page's ground roles in any utility that
 * paints (`bg-bg`, `ring-bg-2`, `to-bg/72`), the ladder's grounds read
 * through an arbitrary value (`bg-(--ground)`, `to-(--surface-ground)`,
 * `bg-[var(--ground-up)]`), and the ladder's colour tokens as a fill, which
 * the ground utilities paint (`bg-ground-here`).
 */
const HAND_GROUND = new RegExp(
  `^(?:${PAINTS}-bg(?:-2)?|${PAINTS}-(?:\\((?:color:)?${LADDER_GROUNDS}\\)|\\[(?:color:)?var\\(${LADDER_GROUNDS}\\)\\])|bg-ground-[a-z]+)(?:\\/\\S+)?$`,
  "u"
);
/** The page's ground roles read in a style or a script: `var(--color-bg)`, `"--color-bg-2"`. */
const GROUND_ROLE_READ = /--color-bg(?:-2)?(?![\w-])/gu;
const STRINGS = new Set(["Literal", "TemplateElement", "Text"]);

/**
 * Variants that say where a page is drawn (its width, its scheme, its
 * pointer, its motion, its direction) or which of its boxes is painted (a
 * pseudo-element: a fade's `before:`), never what state a piece is in.
 */
const CONTEXT_VARIANT =
  /^(?:before|after|backdrop|marker|placeholder|file|selection|first-letter|first-line|(?:max-|min-)?(?:sm|md|lg|xl|2xl|desk|phone|narrow|wide|tablet)|@.*|\[.*\]|dark|light|print|motion-safe|motion-reduce|rtl|ltr|coarse|fine|(?:any-)?pointer-(?:coarse|fine|none)|portrait|landscape|contrast-(?:more|less)|(?:not-)?forced-colors|theme-flip)$/u;

/** Whether a string node stands in a branch a condition picks (`a ? b : c`, `a && b`, an `if`). */
function chosenByCondition(model, node) {
  let child = node;
  for (let at = parentOf(model, node); at; at = parentOf(model, at)) {
    if (
      (at.type === "ConditionalExpression" && child !== at.test) ||
      (at.type === "LogicalExpression" && child === at.right) ||
      (at.type === "IfStatement" && child !== at.test) ||
      at.type === "SwitchCase"
    ) {
      return true;
    }
    child = at;
  }
  return false;
}

/** The string node of the file's source that holds `at`, or null. */
function stringAt(model, at) {
  if (!model.strings) {
    model.strings = [];
    eachNode(model, (node) => {
      if (STRINGS.has(node.type) && typeof node.start === "number") {
        model.strings.push(node);
      }
    });
    model.strings.sort((a, b) => a.start - b.start || b.end - a.end);
  }
  let found = null;
  for (const node of model.strings) {
    if (node.start > at) {
      break;
    }
    if (at < node.end) {
      found = node;
    }
  }
  return found;
}

/** The token sheets, which declare the ladder and the roles it is worked from. */
const TOKENS = /^src\/lib\/tokens\//u;

/**
 * Every ground a file paints by hand, as the class reader reads its classes
 * (classes.mjs `sitesOf`: a class list, a fade's `tint`, a helper's
 * returned string, a map of classes, a snippet's argument), each marked by
 * whether a state scopes it: a state variant (`hover:`, `data-[…]:`,
 * `group-state-open:`), a branch a condition picks, a class directive; and
 * the page's ground roles read in any string the file writes (an inline
 * style, a style directive, a script's style object). Every file but the
 * token sheets: the kit and the board's specimens take their grounds from
 * the ladder as feature code does.
 */
function groundsOf(model, { file = "" } = {}) {
  if (TOKENS.test(file)) {
    return [];
  }
  const found = new Map();
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const { base, variants } = splitVariants(entry.name);
      if (!HAND_GROUND.test(base) || found.has(entry.start)) {
        continue;
      }
      const at = stringAt(model, entry.start);
      const state =
        Boolean(entry.directive) ||
        variants.some((v) => !CONTEXT_VARIANT.test(v)) ||
        Boolean(at && chosenByCondition(model, at));
      found.set(entry.start, {
        start: entry.start,
        end: entry.end,
        name: entry.name,
        state,
      });
    }
  }
  stringAt(model, 0);
  for (const node of model.strings) {
    const text = model.text.slice(node.start, node.end);
    for (const m of text.matchAll(GROUND_ROLE_READ)) {
      const start = node.start + m.index;
      if (!found.has(start)) {
        found.set(start, {
          start,
          end: start + m[0].length,
          name: m[0],
          state: false,
        });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

/**
 * house/no-hand-ground: a ground painted by hand, anywhere but the token
 * sheets: the page's ground roles (`bg-bg`, `ring-bg-2`, `to-bg`,
 * `var(--color-bg)`) and the ladder's grounds read by hand
 * (`bg-(--ground)`, `to-(--surface-ground)`). In feature code a ground a
 * state scopes is a control's layer, house/no-hand-control-layer's; in the
 * kit and the board it is this rule's.
 */
export const handGrounds = (model, options) =>
  groundsOf(model, options)
    .filter((g) => !(g.state && isFeature(options?.file ?? "")))
    .map(({ start, end, name }) => ({
      start,
      end,
      message: name.startsWith("--")
        ? `"${name}" reads the page's ground role by hand. A ground is the surface ladder's where it stands (the decisions ledger, L3): \`var(--ground)\` here, \`var(--ground-down)\` a step down, \`var(--ground-up)\` a step up, \`var(--ground-clear)\` a fade's clear end; a library's sheet takes them through its own theming variables.`
        : `"${name}" paints a ground by hand. A piece takes its ground from where it stands (the decisions ledger, L3): a recess is the kit's Well, a card its Elevated, a ground its surface already paints takes no class; what must hide what lies under it on its own level is \`ground-here\` (\`ground-below\` a well's beside it, \`ground-above\` a lifted piece's), a ring or a fade's stop \`ring-ground-here\`, \`from-ground-clear to-ground-here\`.`,
    }));

const LAYER_VARIANT = /^(?:hover|active|can-hover|pressed)$/u;

/**
 * house/no-hand-control-layer: in feature code, a hover or a press drawn by
 * hand (a `bg-*` under `hover:`, `active:`, `can-hover:` or `pressed`, an
 * `active:scale-*`) and a ground a state scopes (house/no-hand-ground's
 * `state`). A control's layers are the control surface's (theme.css
 * `control`: "A control writes none of these itself"; the decisions
 * ledger, M4).
 */
export function controlLayers(model, { file = "" } = {}) {
  if (!isFeature(file)) {
    return [];
  }
  const found = new Map();
  for (const g of groundsOf(model, { file }).filter((x) => x.state)) {
    found.set(g.start, {
      start: g.start,
      end: g.end,
      message: `"${g.name}" paints a ground by a state, by hand. A state's layer is its control's (theme.css \`control\`, a row's \`row-fill\`; the decisions ledger, M4): the piece takes the kit part that draws that state.`,
    });
  }
  const layers = classesWhere((base, entry) => {
    const { variants } = splitVariants(entry.name);
    const layer = variants.some((v) => LAYER_VARIANT.test(v));
    const press = variants.includes("active") && SCALE.test(base);
    return (layer && base.startsWith("bg-")) || press
      ? `"${entry.name}" draws a hover or a press by hand. A hover or a press is the control surface's layer (theme.css \`control\`; the decisions ledger, M4): a button takes the kit's Button or \`control\` look, a row \`row-fill\` (design.css).`
      : null;
  })(model);
  for (const f of layers) {
    found.set(f.start, f);
  }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

const KIT_RECIPE =
  /^(?:surface(?:-flow|-step|-arrowed)?|lift(?:-tint|-solid|-ink)?|recess|code-well|glass-ground|tip|pick-key|edge-(?:flat|sunk|field|flow|float|ring)|steps-(?:up|down|float)|control(?:-[a-z]+(?:-[a-z]+)*)?)$/u;

/**
 * house/no-recipe-outside-kit: in feature code, a ladder or control recipe
 * named by hand. Feature code mounts the kit's parts (Elevated, Well,
 * Button, Input, Badge) and names no surface utility (e3f4a9f604; the
 * decisions ledger, L4).
 */
export const recipesOutsideKit = (model, { file = "" } = {}) =>
  isFeature(file)
    ? classesWhere((base, entry) =>
        KIT_RECIPE.test(base)
          ? `"${entry.name}" names a kit recipe by hand. Feature code names no surface utility (e3f4a9f604): it mounts the kit part that draws it (Elevated or Well for a surface, Button or Input for a control, Badge for a lifted status).`
          : null
      )(model)
    : [];

/** house/focus-by-recipe: a focus drawn by hand in feature code. */
export const focusByHand = (model, { file = "" } = {}) =>
  isFeature(file) ? classesWhere(drawsFocus)(model) : [];

const NUMBER_STEP =
  /^-?(?:p[xytrblse]?|ps|pe|pbs|pbe|m[xytrblse]?|ms|me|mbs|mbe|gap(?:-[xy])?|space-[xy])-(\d+(?:\.\d+)?)$/u;

/** house/rhythm-steps: a padding, margin, gap or space on Tailwind's number scale. */
export const rhythmOffSteps = classesWhere((base) => {
  const m = NUMBER_STEP.exec(base);
  return m && m[1] !== "0"
    ? `"${base}" sets a distance by its number. A distance says how two things are related (DESIGN.md, System, Space): \`inside\` one element, between \`items\`, between \`groups\`, between \`sections\`; a surface's padding is its \`inset\` (\`p-inset\`).`
    : null;
});

const SCALE = /^-?scale(?:-[xyz])?-.+$/u;
const SCALE_TRANSITION = /^transition-\[[^\]]*\bscale\b[^\]]*\]$/u;
const MIRROR = /^-scale-x-100$/u;

const SCALES = /\bscale\b/u;
const KEYFRAMES = /@keyframes\s+([\w-]+)\s*\{/gu;

const WORDS = /[\s,]+/u;
const SHEETS = ["src/design.css", "src/app.css", "src/lib/tokens/theme.css"];

/** A block's text from its opening brace: its braces balanced. */
function blockAt(text, open) {
  let depth = 0;
  for (let end = open; end < text.length; end += 1) {
    if (text[end] === "{") {
      depth += 1;
    } else if (text[end] === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(open, end);
      }
    }
  }
  return text.slice(open);
}

/** The keyframes the house's sheets declare that scale, by name. */
const scalingKeyframes = new Set(
  SHEETS.flatMap((sheet) => {
    const text = fs.readFileSync(path.join(DASHBOARD, sheet), "utf8");
    return [...text.matchAll(KEYFRAMES)]
      .filter((m) => SCALES.test(blockAt(text, m.index + m[0].length - 1)))
      .map((m) => m[1]);
  })
);

/** Whether an animation utility runs keyframes that scale what it runs on. */
const animationScales = (name) =>
  declarationsOf(name).some((d) =>
    String(d.value ?? "")
      .split(WORDS)
      .some((word) => scalingKeyframes.has(word))
  );

/** house/icon-no-scale: a scale on an icon, set, transitioned or animated. */
export function iconScales(model) {
  const imported = iconImports(model);
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    const onIcon = isIcon(site.tag, imported);
    for (const entry of site.entries) {
      const { base, variants } = splitVariants(entry.name);
      if (!(onIcon || variants.some((v) => v.includes("svg")))) {
        continue;
      }
      const mirror = MIRROR.test(base) && variants.includes("rtl");
      const scales =
        (SCALE.test(base) && !mirror) ||
        SCALE_TRANSITION.test(base) ||
        (base.startsWith("animate-") && animationScales(base));
      if (scales) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" scales an icon. An icon keeps its size, through a swap too: it cross-fades or turns in place at full size (a chevron's fold turns, \`rotate-180\`).`,
        });
      }
    }
  }
  return findings;
}
