import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge, validators } from "tailwind-merge";
import { withSuperCorners } from "tailwind-super-corners/tw-merge";
import { createTV } from "tailwind-variants/lite";
import theme from "./tokens/theme.css?raw";

/** The keys a namespace of the token theme holds (`12px` → `items`). */
const keys = (ns: string): string[] =>
  [...theme.matchAll(new RegExp(`^\\s*--${ns}-([a-z0-9-]+):`, "gmu"))].map(
    ([, key]) => key
  );
/** The names of the theme's `@utility <prefix>-<name>` rules. */
const utilities = (prefix: string): string[] =>
  [
    ...theme.matchAll(
      new RegExp(`^@utility ${prefix}-([a-z0-9-]+) \\{`, "gmu")
    ),
  ].map(([, name]) => name);
const durations = keys("duration");
/** What a `font` shorthand class resets: every font longhand group, and the other shorthands. */
const fontResets = [
  "type-role",
  "font-shorthand",
  "font-family",
  "font-features",
  "font-size",
  "font-stretch",
  "font-style",
  "font-weight",
  "fvn-normal",
  "fvn-ordinal",
  "fvn-slashed-zero",
  "fvn-figure",
  "fvn-spacing",
  "fvn-fraction",
  "leading",
] as const;
/** A value written in brackets or parentheses (`clip-path-(--clip)`). */
const arbitrary = [validators.isArbitraryVariable, validators.isArbitraryValue];

/**
 * tailwind-merge keeps the later of two classes that set the same thing, so
 * it has to know what each of the theme's names sets. Read from the theme
 * itself: a key it did not know would be kept beside its rival (`p-groups`
 * and `p-inside` both, the order in the stylesheet deciding), and a name it
 * misread would drop a class (`type-label` read as a colour drops the colour
 * beside it; `text-sm` too). `text-<role>` is a font size, as the
 * role it sets is.
 */
const twMergeConfig = {
  extend: {
    theme: {
      text: keys("text"),
      spacing: keys("spacing"),
      radius: keys("radius"),
      shadow: keys("shadow"),
      "drop-shadow": keys("drop-shadow"),
      blur: keys("blur"),
      leading: keys("leading"),
      tracking: keys("tracking"),
      ease: keys("ease"),
      font: keys("font").filter((key) => !key.startsWith("weight-")),
      "font-weight": keys("font-weight"),
      breakpoint: keys("breakpoint"),
      container: keys("container"),
      animate: keys("animate"),
    },
    classGroups: {
      "font-size": ["text-input-floor"],
      // Every `@utility bg-*` in theme.css paints a background image (a
      // background colour is a token, `bg-<role>`): an image utility written
      // anywhere else is read as a colour and drops the colour beside it.
      "bg-image": [{ bg: utilities("bg") }],
      // The theme's transition utilities, and app.css's `transition-off`.
      transition: [{ transition: [...utilities("transition"), "off"] }],
      animate: ["sheet-fade", "animate-fade-out", "animate-rise-in"],
      content: [{ content: ["data-n", "placeholder"] }],
      "grid-rows": [{ "grid-rows": ["shut", "open"] }],
      "grid-cols": [{ "grid-cols": ["fluid-auto"] }, "rows-grid", "row-cells"],
      "auto-rows": [{ "auto-rows": ["line", "band", "band-phone"] }],
      "animation-duration": [{ "anim-dur": durations }],
      "animation-delay": [{ "anim-delay": durations }],
      "type-role": [{ type: utilities("type") }],
      // app.css's per-side shorthands, one group to a side, which
      // tailwind-merge would otherwise read as that side's colour and drop
      // beside the side's real colour. They sort after every border utility,
      // so they stand beside them.
      "border-none-b": ["border-b-none"],
      "border-none-l": ["border-l-none"],
      "border-none-r": ["border-r-none"],
      // app.css's `outline: none` and `background` shorthands, a group each
      // (`outline-off` would be read as an outline colour). They stand beside
      // the longhands' utilities, and the sheet's order decides: `background-*`
      // sorts after every `bg-*`, `outline-off` before Tailwind's outline
      // longhands.
      "outline-off": ["outline-off"],
      "background-shorthand": [{ background: [validators.isAny] }],
      // app.css's utilities for declarations Tailwind writes none for. Those
      // that set a property tailwind-merge has a group for join it, so they
      // replace a rival as it would; the rest are a group each.
      rounded: ["rounded-inherit"],
      "glass-row": ["glass-row"],
      "font-family": ["font-family-inherit"],
      gap: ["gap-inherit", "mark-inside"],
      p: ["p-rows"],
      // The inset ladder (theme.css): a later step replaces an earlier one,
      // and a row on its surface's inset sets its own width and sides.
      "steps-in": [{ "steps-in": ["", "page", "float"] }],
      "row-inset": ["row-inset"],
      pe: ["pe-to-measure"],
      "color-scheme": ["scheme-inherit"],
      "max-h": ["max-h-inherit"],
      // design.css's safe-area pads and width: each sets what its side's
      // group sets, so a later pad replaces it.
      px: [{ "px-safe": ["", validators.isAny] }],
      pr: [{ "pr-safe": [validators.isAny] }],
      "max-w": [{ "max-w-safe": [validators.isInteger] }],
      "align-items": ["items-box-start", "items-box-end", "items-unsafe-end"],
      "justify-content": ["justify-box-end"],
      "justify-self": ["justify-self-box-start"],
      "align-content": ["content-unsafe-end"],
      "bg-color": ["bg-suggest-tint"],
      "font-shorthand": ["font-inherit"],
      "line-clamp-undo": ["line-clamp-undo"],
      "translate-raw": [{ "translate-raw": arbitrary }],
      "clip-margin": [{ "clip-margin": [validators.isAny] }],
      "overflow-anchor": ["anchor-none"],
      "head-fade-scroller": ["head-fade-scroller"],
      // Recipes: each sets its own custom properties.
      "pane-tab-pads": ["pane-tab-pads"],
      "divider-chevron": ["divider-chevron"],
      // tailwind-merge's `break` group holds `break-words`, which Tailwind 4
      // writes as overflow-wrap: word-break's value is a group of its own.
      "word-break-word": ["break-word"],
      "animation-play-state": ["animation-paused"],
      "inks-strong": ["inks-strong"],
      "tap-highlight": ["tap-highlight-none"],
      "touch-callout": ["touch-callout-none"],
      "content-visibility": ["content-visibility-hidden"],
      "head-fade-scope": ["head-fade-scope"],
      "writing-mode": ["writing-vertical-rl"],
      direction: ["dir-rtl"],
      "clip-path": [
        { "clip-path": arbitrary },
        "clip-block-start",
        "clip-block-end",
      ],
      "grid-areas": [{ "grid-areas": arbitrary }],
      "line-clamp-std": [{ "line-clamp-std": [validators.isInteger] }],
      "ring-ground": [{ "ring-ground": [validators.isAny] }],
      // The custom-property setters, one group to a property.
      "hit-gap-x": [{ "hit-gap-x": [validators.isAny] }],
      "hit-gap-y": [{ "hit-gap-y": arbitrary }],
      "rail-step": [{ "rail-step": arbitrary }],
      "fade-inset-end": [{ "fade-inset-end": arbitrary }],
      // A mark box's block padding, by a step or by its control's height
      // (design.css `mark-box`): either sets `--mark-py`, so the later wins.
      "mark-py": [
        { "mark-py": [validators.isAny], "mark-h": [validators.isAny] },
      ],
      // A mark box's glyph size, a step of the icon scale (design.css
      // `mark-size-*`): a later step replaces an earlier one (a 24px
      // square's 16 over its glyph-only size's 20, ui/button).
      "mark-size": [{ "mark-size": [validators.isAny] }],
    },
    // A `font` shorthand class (a type role, `font-inherit`) resets every
    // font longhand, so it replaces an earlier class that set one, as a
    // later `font:` declaration did (`type-meta` on a Badge drops its
    // `type-label leading-none`). A longhand class after it is kept: it
    // sorts after the shorthand and wins (scripts/role-order.ts).
    conflictingClassGroups: {
      // A glass row says its own corner and pad to tailwind-super-corners
      // (design.css `glass-row`), so it replaces a recipe's corner and pad.
      "glass-row": ["rounded", "p"] as const,
      "row-inset": ["w", "mx", "ms", "me", "px", "ps", "pe"] as const,
      "type-role": [...fontResets],
      "font-shorthand": [...fontResets],
    },
  },
};

/**
 * The page's one class merger, `cn`'s and every `tv` recipe's: the theme's
 * names read above, and tailwind-super-corners' groups (its tailwind-merge
 * plugin), so a later corner class replaces an earlier one (`rounded-sm`
 * after `sc-concentric-xs`, `sc-t-concentric-xs` after `rounded-t-sm`).
 */
const twMerge = extendTailwindMerge<
  | "glass-row"
  | "steps-in"
  | "row-inset"
  | "animation-duration"
  | "animation-delay"
  | "type-role"
  | "border-none-t"
  | "border-none-b"
  | "border-none-l"
  | "border-none-r"
  | "border-none-s"
  | "border-style-t"
  | "outline-off"
  | "background-shorthand"
  | "font-shorthand"
  | "line-clamp-undo"
  | "translate-raw"
  | "clip-margin"
  | "overflow-anchor"
  | "head-fade-scroller"
  | "pane-tab-pads"
  | "divider-chevron"
  | "word-break-word"
  | "animation-play-state"
  | "inks-strong"
  | "tap-highlight"
  | "touch-callout"
  | "content-visibility"
  | "contain-intrinsic-size"
  | "head-fade-scope"
  | "writing-mode"
  | "direction"
  | "clip-path"
  | "grid-areas"
  | "line-clamp-std"
  | "ring-ground"
  | "hit-gap-x"
  | "hit-gap-y"
  | "rail-step"
  | "fade-inset-end"
  | "mark-py"
  | "mark-size"
>(twMergeConfig, withSuperCorners);

/**
 * `tv` for kit recipes. tailwind-variants' lite entry ships no merger of its
 * own and calls the one it is given, so a recipe's classes resolve as `cn`
 * resolves them, through one lookup table on the page.
 */
export const tv = createTV({ twMerge });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// biome-ignore lint/suspicious/noExplicitAny: structural check for a `child` prop of any shape, not its type
export type WithoutChild<T> = T extends { child?: any } ? Omit<T, "child"> : T;
// biome-ignore lint/suspicious/noExplicitAny: structural check for a `children` prop of any shape, not its type
export type WithoutChildren<T> = T extends { children?: any }
  ? Omit<T, "children">
  : T;
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & {
  ref?: U | null;
};
