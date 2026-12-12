// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/grounds-everywhere.ts [--dry]`: every ground left
 * painted by hand after grounds-to-ladder.ts (house/no-hand-ground and its
 * stylesheet twin, no-hand-ground.grit; the decisions ledger, L3) goes onto
 * the surface ladder: the kit's and the board's grounds, the dot cuts, the
 * fades' stops, the knockout inks, and the page's ground roles read in
 * style blocks, inline styles, scripts and the libraries' theming
 * variables. Each site is read in its component and its parent and sorted
 * in design/ledger/person-reads.md ("Grounds the kit, the board, the sheets
 * and the strings painted by hand"); the table below applies that list.
 *
 *   here      the ground where it stands (`ground-here`, `var(--ground)`):
 *             a root over the body, a flat piece on its own level, a fade's
 *             or a sticky part's backing
 *   below     a step down (`ground-below`, `var(--ground-down)`): a well, a
 *             groove, an edgeless tag told from its ground by its fill
 *   above     a step up (`ground-above`, `var(--ground-up)`): a lifted
 *             piece's face, a control, a page drawn in a well
 *   float     two up (`var(--ground-float)`): a float that draws its own
 *             body (a toast, a flight, a library's popup)
 *   cut       a dot's or a swatch's cut ring in the ground it stands on
 *             (`ring-ground-here`, `ring-offset-ground-here`)
 *   knockout  a glyph cut through its fill to the ground under it
 *             (`text-ground-here`)
 *   restated  the class goes: its parent already paints that ground
 *   screen    the document's own edge colours (screen-edges.ts writes them
 *             beside html's and body's backgrounds: `--screen-raised`,
 *             `--screen-recess`)
 *
 * Each entry names the text it replaces and how many times it stands in its
 * file; a file that holds it no times has been applied already and is
 * passed over, any other count fails the run. Safe to run twice. `--dry`
 * writes the diff to $TMPDIR/outputs/dry/grounds-everywhere.diff and
 * changes nothing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/repo-files";

const DASHBOARD = join(ROOT, "apps/dashboard");

type Kind =
  | "here"
  | "below"
  | "above"
  | "float"
  | "cut"
  | "knockout"
  | "restated"
  | "screen";

interface Site {
  file: string;
  find: string;
  kind: Kind;
  n?: number;
  to: string;
}

const site = (
  file: string,
  find: string,
  to: string,
  kind: Kind,
  n = 1
): Site => ({ file, find, to, kind, n });

const UI = "src/lib/components/ui";
const BOARD = "src/lib/design-board";
const CAWCO = "src/lib/cawco";

const SITES: Site[] = [
  // Feature code.
  site(
    `${CAWCO}/PresenceMenu.svelte`,
    "ring-dot-cut ring-bg ",
    "ring-dot-cut ring-ground-here ",
    "cut"
  ),
  site(
    `${CAWCO}/preview/PinDot.svelte`,
    'ring-dot-cut ring-bg"',
    'ring-dot-cut ring-ground-here"',
    "cut"
  ),
  site(
    `${CAWCO}/accounts/figure.ts`,
    "ring-2 ring-bg-2",
    "ring-2 ring-ground-here",
    "cut",
    2
  ),
  site(
    `${CAWCO}/Shell.svelte`,
    "max-desk:data-floating:from-(--ground) max-desk:data-floating:to-(--ground)",
    "max-desk:data-floating:from-ground-here max-desk:data-floating:to-ground-here",
    "here"
  ),
  site(
    `${CAWCO}/TreeMark.svelte`,
    "flex-none text-bg data-bare:text-tx-2",
    "flex-none text-ground-here data-bare:text-tx-2",
    "knockout"
  ),
  site(
    `${CAWCO}/decides/MemberFace.svelte`,
    '"bg-(--face) text-bg"',
    '"bg-(--face) text-ground-here"',
    "knockout"
  ),
  site(
    `${CAWCO}/UsageMeter.svelte`,
    'style:--ring-ground="var(--color-bg)"',
    'style:--ring-ground="var(--ground)"',
    "here"
  ),
  site(
    `${CAWCO}/spawn/AccountChip.svelte`,
    'style:--ring-ground="var(--color-bg)"',
    'style:--ring-ground="var(--ground)"',
    "here"
  ),
  site(
    `${CAWCO}/accounts/Swatches.svelte`,
    "0 0 0 2px var(--swatch-ground, var(--color-bg)),",
    "0 0 0 2px var(--ground),",
    "cut"
  ),
  site(
    `${CAWCO}/caw-settings/CawHero.svelte`,
    "from-transparent to-(--surface-ground) to-70%",
    "from-transparent to-ground-above to-70%",
    "above"
  ),
  site(
    `${CAWCO}/config/StickyFoot.svelte`,
    "before:from-transparent before:to-(--surface-ground)",
    "before:from-ground-clear before:to-ground-here",
    "here"
  ),
  site(
    `${CAWCO}/home/UpdateCard.svelte`,
    "before:from-transparent before:to-bg ",
    "before:from-ground-clear before:to-ground-here ",
    "here"
  ),
  site(
    `${CAWCO}/home/Home.svelte`,
    "linear-gradient(transparent, var(--color-bg-2) var(--spacing-space-4))",
    "linear-gradient(var(--ground-clear), var(--ground) var(--spacing-space-4))",
    "here"
  ),
  site(
    "src/lib/components/features/DiffModal.svelte",
    'style:--diffs-bg-separator-override="var(--color-bg-2)"',
    'style:--diffs-bg-separator-override="var(--ground-down)"',
    "below"
  ),
  site(
    `${CAWCO}/graph/ColourPicker.svelte`,
    "rounded-pill border-2 border-bg ",
    "rounded-pill border-2 border-ground-above ",
    "above"
  ),
  site(
    `${CAWCO}/preview/PinFloat.svelte`,
    'class="fill-bg"',
    'class="fill-ground-float"',
    "float"
  ),
  site(
    `${CAWCO}/preview/pane-close.svelte.ts`,
    'background: "var(--color-bg)",',
    'background: "var(--ground-float)",',
    "float"
  ),
  site(
    `${CAWCO}/spawn/EffortPips.svelte`,
    "rounded-sm bg-(--ground-down) p-space-1",
    "rounded-sm ground-below p-space-1",
    "below"
  ),
  site(
    `${CAWCO}/spawn/EffortPips.svelte`,
    "rounded-sm bg-(--ground-up) px-space-2",
    "rounded-sm ground-above px-space-2",
    "above"
  ),
  site(
    `${CAWCO}/graph/tune/TuneInkPicker.svelte`,
    "ring-2 ring-accent ring-offset-1 ring-offset-bg-2",
    "ring-2 ring-accent ring-offset-1 ring-offset-ground-here",
    "cut"
  ),
  site(
    `${CAWCO}/graph/tune/TuneStrokePicker.svelte`,
    "ring-offset-1 ring-offset-bg",
    "ring-offset-1 ring-offset-ground-here",
    "cut",
    2
  ),

  // The kit.
  site(
    `${UI}/badge/badge.svelte`,
    "type-label text-bg tabular-nums data-[look=attn]:bg-bg-2",
    "type-label text-ground-here tabular-nums data-[look=attn]:ground-below",
    "knockout"
  ),
  site(
    `${UI}/badge/badge.svelte`,
    "data-[look=held]:bg-bg ",
    "data-[look=held]:ground-here ",
    "here"
  ),
  site(
    `${UI}/badge/badge.svelte`,
    'meta: "bg-bg-2 font-normal text-tx-2"',
    'meta: "ground-below font-normal text-tx-2"',
    "below"
  ),
  site(
    `${UI}/bar-glass/bar-glass.svelte`,
    "before:bg-(--ground-up) before:clip-join",
    "before:ground-above before:clip-join",
    "above"
  ),
  site(
    `${UI}/bar-glass/bar-glass-frame.svelte`,
    "min-h-(--frame-h) bg-bg-2 pbe-space-8",
    "min-h-(--frame-h) pbe-space-8",
    "restated"
  ),
  site(
    `${UI}/bar-glass/bar-group-frame.svelte`,
    "w-(--frame-w) bg-bg-2 pbe-space-8",
    "w-(--frame-w) pbe-space-8",
    "restated"
  ),
  site(
    `${UI}/bar-glass/bar-group-frame.svelte`,
    "gap-space-1 bg-bg pe-space-3",
    "gap-space-1 ground-here pe-space-3",
    "here"
  ),
  site(
    `${UI}/bar-glass/bar-head-frame.svelte`,
    "contain-layout bg-bg-2 pbe-space-8",
    "contain-layout pbe-space-8",
    "restated"
  ),
  site(
    `${UI}/bar-glass/bar-head-frame.svelte`,
    "gap-space-1 bg-bg pe-space-3",
    "gap-space-1 ground-here pe-space-3",
    "here"
  ),
  site(
    `${UI}/bar-glass/bar-menu-frame.svelte`,
    "contain-layout bg-bg-2 p-space-3",
    "contain-layout p-space-3",
    "restated"
  ),
  site(
    `${UI}/bar-glass/bar-menu-frame.svelte`,
    "rounded-lg bg-bg edge-flat",
    "rounded-lg ground-here edge-flat",
    "here"
  ),
  site(
    `${UI}/bento/bento-frame.svelte`,
    "max-w-full bg-bg p-space-4",
    "max-w-full ground-here p-space-4",
    "here"
  ),
  site(
    `${UI}/carousel/carousel-frame.svelte`,
    "rounded-lg bg-bg-2",
    "rounded-lg ground-below",
    "below"
  ),
  site(
    `${UI}/chip/variants.ts`,
    "mark-box h-space-6 bg-bg-2 type-meta",
    "mark-box h-space-6 ground-below type-meta",
    "below"
  ),
  site(
    `${UI}/chip/variants.ts`,
    " data-fail:bg-bg-2 data-fail:text-danger",
    " data-fail:text-danger",
    "restated"
  ),
  site(
    `${UI}/command/command-frame.svelte`,
    "rounded-lg bg-bg edge-flat",
    "rounded-lg ground-here edge-flat",
    "here"
  ),
  site(
    `${UI}/dialog/dialog-content.svelte`,
    'tint="bg-(--surface-ground)"',
    'tint="ground-here"',
    "here"
  ),
  site(
    `${UI}/sheet/sheet-content.svelte`,
    'tint="bg-(--surface-ground)"',
    'tint="ground-here"',
    "here"
  ),
  site(
    `${UI}/drawer/drawer-content.svelte`,
    'tint="bg-(--ground)"',
    'tint="ground-here"',
    "here"
  ),
  site(
    `${UI}/scroll-edge/head-fade.svelte`,
    'tint = "bg-(--ground)",',
    'tint = "ground-here",',
    "here"
  ),
  site(
    `${UI}/drawer/drawer-fixture.svelte`,
    'overflow-clip bg-bg"',
    'overflow-clip ground-here"',
    "here"
  ),
  site(
    `${UI}/elevated/elevated-frame.svelte`,
    "gap-space-3 bg-bg p-space-4",
    "gap-space-3 ground-here p-space-4",
    "here"
  ),
  site(
    `${UI}/elevated/floats-frame.svelte`,
    "flex-col bg-(--ground) p-space-6",
    "flex-col ground-here p-space-6",
    "here"
  ),
  site(
    `${UI}/empty/empty-state-frame.svelte`,
    'max-w-full bg-bg-2"',
    'max-w-full"',
    "restated"
  ),
  site(
    `${UI}/fluid-tabs/fluid-tabs-frame.svelte`,
    "flex bg-bg p-space-4",
    "flex ground-here p-space-4",
    "here"
  ),
  site(
    `${UI}/fluid-tabs/strips.ts`,
    "[&_[data-slot=ff-tab]]:bg-(--ground-down)",
    "[&_[data-slot=ff-tab]]:ground-below",
    "below"
  ),
  site(
    `${UI}/hang-card/hang-card.svelte`,
    "[--hang-surface:var(--color-bg-2)]",
    "[--hang-surface:var(--ground-down)]",
    "below"
  ),
  site(
    `${UI}/icon-tile/variants.ts`,
    "data-ink:bg-tx data-ink:text-bg ",
    "data-ink:bg-tx data-ink:text-ground-here ",
    "knockout"
  ),
  site(
    `${UI}/ladder-root/ladder-root.svelte`,
    "overflow-hidden bg-(--ground)`",
    "overflow-hidden ground-here`",
    "here"
  ),
  site(
    `${UI}/live-dot/live-dot.svelte`,
    "ring-dot-cut ring-bg ",
    "ring-dot-cut ring-ground-here ",
    "cut"
  ),
  site(
    `${UI}/popover/popover-content.svelte`,
    '"new-session": "ns-theme bg-bg-2"',
    '"new-session": "ns-theme"',
    "restated"
  ),
  site(
    `${UI}/qr-code/qr-code.svelte`,
    "scheme-light bg-bg text-tx edge-flow",
    "scheme-light ground-above text-tx edge-flow",
    "above"
  ),
  site(
    `${UI}/row/row-frame.svelte`,
    "rounded-lg bg-bg px-space-3",
    "rounded-lg ground-here px-space-3",
    "here"
  ),
  site(
    `${UI}/screen-frame/screen-frame-frame.svelte`,
    "place-items-center bg-bg-2 p-space-6",
    "place-items-center p-space-6",
    "restated"
  ),
  site(
    `${UI}/screen-frame/screen-frame-frame.svelte`,
    '<BarFloat tint="bg-bg">',
    '<BarFloat tint="ground-here">',
    "here"
  ),
  site(
    `${UI}/screen-frame/screen-frame.svelte`,
    'overflow-clip bg-bg"',
    'overflow-clip ground-here"',
    "here"
  ),
  site(
    `${UI}/select/select-scroll-down-button.svelte`,
    "justify-center bg-bg py-space-1",
    "justify-center ground-here py-space-1",
    "here"
  ),
  site(
    `${UI}/select/select-scroll-up-button.svelte`,
    "justify-center bg-bg py-space-1",
    "justify-center ground-here py-space-1",
    "here"
  ),
  site(
    `${UI}/sidebar/sidebar-menu-badge.svelte`,
    'live: "bg-bg-2 text-live data-blocked:bg-bg-2 data-blocked:text-caution"',
    'live: "ground-below text-live data-blocked:text-caution"',
    "below"
  ),
  site(
    `${UI}/sidebar/sidebar-menu-button.svelte`,
    'outline: "bg-bg edge-flat',
    'outline: "ground-here edge-flat',
    "here"
  ),
  site(
    `${UI}/skeleton/fixtures/skeleton-pieces.svelte`,
    "rounded-lg bg-bg ",
    "rounded-lg ground-here ",
    "here",
    4
  ),
  site(
    `${UI}/sonner/sonner.svelte`,
    "--normal-bg: var(--color-bg);",
    "--normal-bg: var(--ground-float);",
    "float"
  ),
  site(
    `${UI}/table/table-cell.svelte`,
    "group-state-open:bg-bg-2",
    "group-state-open:ground-below",
    "below",
    2
  ),
  site(
    `${UI}/table/table-head.svelte`,
    "h-control-sm bg-bg-2 text-tx-2",
    "h-control-sm ground-below text-tx-2",
    "below"
  ),
  site(
    `${UI}/table/table-row.svelte`,
    "data-[state=selected]:bg-bg-2",
    "data-[state=selected]:ground-below",
    "below"
  ),
  site(
    `${UI}/table/table-row.svelte`,
    'band: "border-0 bg-bg-2"',
    'band: "border-0 ground-below"',
    "below"
  ),
  site(
    `${UI}/table/table-row.svelte`,
    '"border-b-none bg-bg [',
    '"border-b-none ground-below [',
    "below"
  ),
  site(
    `${UI}/well/well-frame.svelte`,
    "gap-space-3 bg-bg p-space-4",
    "gap-space-3 ground-here p-space-4",
    "here"
  ),

  // The board.
  site(
    `${BOARD}/Colour.svelte`,
    'rounded-lg ring ring-ui bg-bg"',
    'rounded-lg ring ring-ui ground-here"',
    "here"
  ),
  site(
    `${BOARD}/Colour.svelte`,
    "border-ui border-t bg-bg-2 p-space-4",
    "border-ui border-t ground-below p-space-4",
    "below"
  ),
  site(
    `${BOARD}/Colour.svelte`,
    "bg-2: a well, a sidebar, a code block",
    "ground-below: a well, a code block, a groove",
    "below"
  ),
  site(
    `${BOARD}/Colour.svelte`,
    "rounded-sm ring ring-ui bg-bg px-space-2",
    "rounded-sm ring ring-ui ground-here px-space-2",
    "here"
  ),
  site(
    `${BOARD}/DesignBoard.svelte`,
    "gap-space-3 bg-bg p-space-4 text-tx",
    "gap-space-3 p-space-4 text-tx",
    "restated"
  ),
  site(
    `${BOARD}/DesignBoard.svelte`,
    'class="flex h-dvh bg-bg text-tx"',
    'class="flex h-dvh ground-here text-tx"',
    "here"
  ),
  site(
    `${BOARD}/DesignBoard.svelte`,
    "border-ui bg-bg px-space-6",
    "border-ui ground-here px-space-6",
    "here"
  ),
  site(
    `${BOARD}/Foundation.svelte`,
    '"block size-16 bg-bg",',
    '"block size-16 ground-here",',
    "here"
  ),
  site(
    `${BOARD}/parts/ask-part.svelte`,
    "overflow-clip bg-(--ground) contain-layout",
    "overflow-clip ground-here contain-layout",
    "here"
  ),
  site(
    `${BOARD}/parts/ask-transcript-part.svelte`,
    'level-pane min-w-0 bg-(--ground)"',
    'level-pane min-w-0 ground-here"',
    "here"
  ),
  site(
    `${BOARD}/parts/ask-transcript-part.svelte`,
    "gap-space-4 bg-(--ground) py-space-4",
    "gap-space-4 ground-here py-space-4",
    "here"
  ),
  site(
    `${BOARD}/parts/composer-part.svelte`,
    "min-w-0 overflow-clip bg-(--ground) px-space-4",
    "min-w-0 overflow-clip ground-here px-space-4",
    "here"
  ),
  site(
    `${BOARD}/parts/composer-recall-part.svelte`,
    "overflow-clip bg-(--ground) contain-layout",
    "overflow-clip ground-here contain-layout",
    "here"
  ),
  site(
    `${BOARD}/parts/glass-controls-part.svelte`,
    "gap-space-4 bg-bg-2 p-space-4",
    "gap-space-4 ground-below p-space-4",
    "below"
  ),
  site(
    `${BOARD}/parts/glass-controls-part.svelte`,
    "gap-space-2 bg-bg p-space-6 pt-(--side-room)",
    "gap-space-2 ground-here p-space-6 pt-(--side-room)",
    "here",
    2
  ),
  site(
    `${BOARD}/parts/glass-controls-part.svelte`,
    "rounded-sm bg-bg-2 px-bar-inset",
    "rounded-sm ground-below px-bar-inset",
    "below"
  ),
  site(
    `${BOARD}/parts/home-empty-part.svelte`,
    "overscroll-contain bg-(--ground) contain-layout",
    "overscroll-contain ground-here contain-layout",
    "here"
  ),
  site(
    `${BOARD}/parts/home-part.svelte`,
    "overscroll-contain bg-(--ground) contain-layout",
    "overscroll-contain ground-here contain-layout",
    "here"
  ),
  site(
    `${BOARD}/parts/home-shapes/PricingHeroStandIn.svelte`,
    "gap-space-3 bg-bg p-space-4",
    "gap-space-3 ground-above p-space-4",
    "above"
  ),
  site(
    `${BOARD}/parts/inline-chips-part.svelte`,
    "gap-y-space-3 bg-(--ground) p-space-6",
    "gap-y-space-3 ground-here p-space-6",
    "here"
  ),
  site(
    `${BOARD}/parts/new-session-frame.svelte`,
    "w-full bg-bg-2 p-space-4",
    "w-full p-space-4",
    "restated"
  ),
  site(
    `${BOARD}/parts/PartFrame.svelte`,
    "gap-space-3 bg-bg py-space-4",
    "gap-space-3 ground-here py-space-4",
    "here"
  ),
  site(
    `${BOARD}/parts/tabs-part.svelte`,
    'flex-col bg-(--ground)"',
    'flex-col ground-here"',
    "here"
  ),
  site(
    `${BOARD}/parts/tabs-part.svelte`,
    'h-space-8 bg-(--ground)"',
    'h-space-8 ground-here"',
    "here"
  ),
  site(
    `${BOARD}/parts/transcript-part.svelte`,
    "overflow-hidden bg-(--ground) contain-layout",
    "overflow-hidden ground-here contain-layout",
    "here"
  ),
  ...["checked", "crowded", "pulls", "queued"].map((one) =>
    site(
      `${BOARD}/parts/tray-${one}-part.svelte`,
      "overflow-clip bg-bg contain-layout",
      "overflow-clip ground-here contain-layout",
      "here"
    )
  ),
  site(
    `${BOARD}/parts/tray-part.svelte`,
    "overflow-clip bg-bg contain-layout",
    "overflow-clip ground-here contain-layout",
    "here"
  ),

  // The sheets: each library's theming variables and the house's own rules.
  site(
    "src/app.css",
    "--crepe-color-background: var(--color-bg-2);",
    "--crepe-color-background: transparent;",
    "restated"
  ),
  site(
    "src/app.css",
    "--crepe-color-surface: var(--color-bg);",
    "--crepe-color-surface: var(--ground-float);",
    "float"
  ),
  site(
    "src/app.css",
    "--crepe-color-surface-low: var(--color-bg-2);",
    "--crepe-color-surface-low: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "--crepe-color-on-inverse: var(--color-bg);",
    "--crepe-color-on-inverse: var(--ground);",
    "knockout"
  ),
  site(
    "src/app.css",
    "--crepe-color-inline-area: var(--color-bg-2);",
    "--crepe-color-inline-area: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    '  [data-slot="crepe-host"] .milkdown .cm-gutters {\n    background: var(--color-bg-2);',
    '  [data-slot="crepe-host"] .milkdown .cm-gutters {\n    background: var(--ground);',
    "here"
  ),
  site(
    "src/app.css",
    "@apply border-ui-2 bg-(--surface-ground) text-tx-2",
    "@apply border-ui-2 bg-(--normal-bg) text-tx-2",
    "here"
  ),
  site(
    "src/app.css",
    "--edge-top-under: var(--color-bg);\n    --edge-bottom-under: var(--color-bg-2);",
    "--edge-top-under: var(--screen-raised);\n    --edge-bottom-under: var(--screen-recess);",
    "screen"
  ),
  site(
    "src/app.css",
    "    --edge-top-under: var(--color-bg-2);\n",
    "    --edge-top-under: var(--screen-recess);\n",
    "screen"
  ),
  site(
    "src/app.css",
    "      --edge-top-under: var(--color-bg);\n",
    "      --edge-top-under: var(--screen-raised);\n",
    "screen"
  ),
  site(
    "src/app.css",
    "--edge-bottom-background: var(--color-bg);",
    "--edge-bottom-background: var(--screen-raised);",
    "screen",
    3
  ),
  site(
    "src/app.css",
    "--edge-top-background: var(--color-bg);",
    "--edge-top-background: var(--screen-raised);",
    "screen",
    2
  ),
  site(
    "src/app.css",
    "--tw-prose-pre-bg: var(--color-bg-2);",
    "--tw-prose-pre-bg: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "--ec-bg-color: var(--color-bg);",
    "--ec-bg-color: var(--ground-up);",
    "above"
  ),
  site(
    "src/app.css",
    "--ec-color-100: var(--color-bg-2);",
    "--ec-color-100: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "--ec-color-50: var(--color-bg-2);",
    "--ec-color-50: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "--ec-button-bg-color: var(--color-bg);",
    "--ec-button-bg-color: var(--ground-up);",
    "above"
  ),
  site(
    "src/app.css",
    "--ec-today-bg-color: var(--color-bg-2);",
    "--ec-today-bg-color: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "--ec-event-bg-color: var(--color-bg);",
    "--ec-event-bg-color: var(--ground-float);",
    "float"
  ),
  site(
    "src/app.css",
    "--ec-bg-event-color: var(--color-bg-2);",
    "--ec-bg-event-color: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "--ec-popup-bg-color: var(--color-bg);",
    "--ec-popup-bg-color: var(--ground-float);",
    "float"
  ),
  site(
    "src/app.css",
    "border-radius: var(--radius-lg);\n      background: var(--color-bg);\n      @apply edge-flow;",
    "border-radius: var(--radius-lg);\n      background: var(--ground-up);\n      @apply edge-flow;",
    "above"
  ),
  site(
    "src/app.css",
    "& .ec-event.chip-set {\n      background: var(--color-bg);",
    "& .ec-event.chip-set {\n      background: var(--ground-up);",
    "above"
  ),
  site(
    "src/app.css",
    "& .ec-event.chip-done {\n      background: var(--color-bg-2);",
    "& .ec-event.chip-done {\n      background: var(--ground-down);",
    "below"
  ),
  site(
    "src/app.css",
    "& .ec-event.chip-attn {\n      background: var(--color-bg-2);",
    "& .ec-event.chip-attn {\n      background: var(--ground-down);",
    "below"
  ),
  site(
    "src/design.css",
    "border-radius: var(--radius-pill);\n      background: var(--color-bg-2);",
    "border-radius: var(--radius-pill);\n      background: var(--ground-down);",
    "below",
    2
  ),
  site(
    "src/design.css",
    "var(--ring-ground, var(--color-bg))",
    "var(--ring-ground, var(--ground))",
    "here",
    2
  ),
  site(
    "src/design.css",
    "35% {\n    background-color: var(--color-bg-2);",
    "35% {\n    background-color: var(--ground-down);",
    "below"
  ),
  site(
    "src/design.css",
    "var(--color-bg-2) 0 25%,\n      var(--color-bg) 0 50%",
    "var(--ground-down) 0 25%,\n      var(--ground-up) 0 50%",
    "below"
  ),
  site(
    "src/lib/tokens/libraries.css",
    "--code-syntax-background: var(--color-bg-2);",
    "--code-syntax-background: var(--ground-down);",
    "below"
  ),
  site(
    "src/lib/tokens/libraries.css",
    "--pele-bg: var(--color-bg);",
    "--pele-bg: var(--ground);",
    "here"
  ),
  site(
    "src/lib/tokens/libraries.css",
    "--pele-surface: var(--color-bg);",
    "--pele-surface: var(--ground-up);",
    "above"
  ),
  site(
    "src/lib/tokens/libraries.css",
    "--pele-surface-alt: var(--color-bg-2);",
    "--pele-surface-alt: var(--ground-down);",
    "below"
  ),
  site(
    `${CAWCO}/lightbox/photoswipe.css`,
    "--pswp-bg: oklch(from var(--color-bg) l c h / 0.72);",
    "--pswp-bg: var(--glass);",
    "here"
  ),
  site(
    `${CAWCO}/lightbox/photoswipe.css`,
    "--pswp-placeholder-bg: var(--color-bg-2);",
    "--pswp-placeholder-bg: var(--ground-down);",
    "below"
  ),
  site(
    `${CAWCO}/lightbox/photoswipe.css`,
    "border-radius: var(--radius-sm);\n      background: var(--color-bg);\n      color: var(--color-tx);",
    "border-radius: var(--radius-sm);\n      background: var(--ground-up);\n      color: var(--color-tx);",
    "above"
  ),
  site(
    `${CAWCO}/lightbox/photoswipe.css`,
    "border-radius: var(--radius-sm);\n      background: var(--color-bg);\n      font-size",
    "border-radius: var(--radius-sm);\n      background: var(--ground-up);\n      font-size",
    "above"
  ),
  site(
    `${CAWCO}/lightbox/photoswipe.css`,
    "background: var(--color-bg-2);\n      color: var(--color-tx-2);",
    "background: var(--ground-down);\n      color: var(--color-tx-2);",
    "below"
  ),
  site(
    `${CAWCO}/lightbox/photoswipe.css`,
    "border-radius: var(--radius-sm);\n      background: var(--color-bg);\n\n",
    "border-radius: var(--radius-sm);\n      background: var(--ground);\n\n",
    "here"
  ),
  site(
    `${CAWCO}/decisions/host/host.css`,
    "background-color: var(--color-bg-2);",
    "background-color: var(--ground-down);",
    "below"
  ),
  site(
    "src/lib/tokens/theme.css",
    "--control-fill: var(--color-bg-2);",
    "--control-fill: var(--ground-down);",
    "below"
  ),
  site(
    "src/lib/tokens/theme.css",
    "oklch(from var(--color-bg) l c h / 0.22)",
    "oklch(from var(--ground) l c h / 0.22)",
    "here"
  ),
  site(
    "src/lib/tokens/theme.css",
    "var(--color-accent) var(--tint),\n    var(--color-bg)\n",
    "var(--color-accent) var(--tint),\n    var(--ground)\n",
    "here"
  ),
  site(
    "src/lib/tokens/theme.css",
    "    var(--color-bg) 72%,\n    var(--edge-top-under)",
    "    var(--screen-raised) 72%,\n    var(--edge-top-under)",
    "screen"
  ),
  site(
    "src/lib/tokens/theme.css",
    "    var(--color-bg) 72%,\n    var(--edge-bottom-under)",
    "    var(--screen-raised) 72%,\n    var(--edge-bottom-under)",
    "screen"
  ),
];

const isDry = process.argv.includes("--dry");
const byFile = new Map<string, Site[]>();
for (const one of SITES) {
  byFile.set(one.file, [...(byFile.get(one.file) ?? []), one]);
}

const problems: string[] = [];
/** Sites not found: applied already, or (on a first run) read wrong. */
const unmatched: string[] = [];
const diffs: string[] = [];
const tally = new Map<Kind, number>();
let applied = 0;
for (const [file, sites] of byFile) {
  const path = join(DASHBOARD, file);
  const before = readFileSync(path, "utf8");
  let text = before;
  for (const one of sites) {
    const count = text.split(one.find).length - 1;
    if (count === 0) {
      unmatched.push(`${file}: "${one.find}"`);
      continue;
    }
    if (count !== one.n) {
      problems.push(
        `${file}: "${one.find}" stands ${count} times, the list says ${one.n}`
      );
      continue;
    }
    text = text.split(one.find).join(one.to);
    applied += count;
    tally.set(one.kind, (tally.get(one.kind) ?? 0) + count);
  }
  if (text === before) {
    continue;
  }
  if (isDry) {
    const scratch = join(process.env.TMPDIR ?? "/tmp", "grounds-everywhere");
    mkdirSync(scratch, { recursive: true });
    const after = join(scratch, file.replaceAll("/", "__"));
    writeFileSync(after, text);
    const diff = Bun.spawnSync(
      [
        "diff",
        "-u",
        "--label",
        `a/${file}`,
        "--label",
        `b/${file}`,
        path,
        after,
      ],
      { env: process.env, stdout: "pipe" }
    );
    diffs.push(diff.stdout.toString());
  } else {
    writeFileSync(path, text);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
if (isDry) {
  const out = join(process.env.TMPDIR ?? "/tmp", "outputs/dry");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "grounds-everywhere.diff"), diffs.join(""));
}
if (unmatched.length > 0) {
  console.log(`passed over (not found):\n${unmatched.join("\n")}`);
}
console.log(
  `grounds-everywhere${isDry ? " (dry)" : ""}: ${applied} sites in ${byFile.size} files: ${[
    ...tally,
  ]
    .map(([kind, n]) => `${kind} ${n}`)
    .join(", ")}`
);
