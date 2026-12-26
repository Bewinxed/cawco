// The design rules as Golar runs them (golar.config.ts), with the options
// the dashboard ran them under ESLint (its ESLint config at the
// move): which rules a file gets, and each one's allow lists. A file is named
// by its path from apps/dashboard, as the ESLint config named it.
import path from "node:path";
import { defineRule } from "golar/unstable";
import { clickStops } from "./click-stop.mjs";
import { clipWithMove } from "./clip-move.mjs";
import { devHooks } from "./dev-hooks.mjs";
import { isFeatureCode } from "./feature-code.mjs";
import { glassesInBoxes } from "./glass-in-box.mjs";
import { groupNotNeedsAncestor } from "./group-not.mjs";
import { arbitraryLengths, colorShares, levelsByHand } from "./hand-rolled.mjs";
import {
  bordersOverLift,
  controlLayers,
  cornersOffSystem,
  focusByHand,
  foldRooms,
  handGrounds,
  hitAreas,
  iconScales,
  oneAxisClips,
  overscrollByHand,
  recipesOutsideKit,
  rhythmOffSteps,
  statusHues,
  typeOffRole,
  zByHand,
} from "./house-classes.mjs";
import { barButtons, kbdByHand, nativePicks } from "./house-elements.mjs";
import { iconCuts } from "./icon-cut.mjs";
import { iconSizes } from "./icon-size.mjs";
import { keyedPositions } from "./keyed-position.mjs";
import { framesByHand } from "./lone-frame.mjs";
import { MEASURED } from "./measured.mjs";
import { DASHBOARD, ignored, listedAs, modelOf, reportAt } from "./model.mjs";
import { monoInCodeRole } from "./mono-face.mjs";
import { chipsByHand } from "./one-chip.mjs";
import { onePrimary } from "./one-primary.mjs";
import { questionWords } from "./question-words.mjs";
import { rawMotion } from "./raw-motion.mjs";
import { rawClassValues } from "./raw-values.mjs";
import { renderDomReads } from "./render-dom.mjs";
import {
  dimensionBindings,
  rawDurationReads,
  scrollIntoViews,
} from "./restricted.mjs";
import { scriptRuns } from "./script-run.mjs";
import { separatorGlyphs } from "./separators.mjs";
import {
  arbitraryValues,
  inlineStyles,
  rawSvgColors,
  restyle,
  staticClasses,
  styleSums,
  unknownClasses,
} from "./shadcn.mjs";
import { shadowsFromLadder, shadowsInScriptCss } from "./shadows.mjs";
import { skipHidesByClip } from "./skip-hide.mjs";
import { spreadKeepsClass } from "./spread-keeps-class.mjs";
import { startingTracks } from "./starting-track.mjs";
import { svgImages } from "./svg-image.mjs";
import { teardownOwnState } from "./teardown-own-state.mjs";
import { readsContexts, toolingContexts } from "./tooling-context.mjs";
import { tooltipProviderAtRoot } from "./tooltip-provider.mjs";
import { typedPropertyReads } from "./typed-property-read.mjs";

const KIT = "src/lib/components/ui/";
/** The dashboard's own components, which the hand-rolled value rules hold with the kit. */
const COMPONENTS = "src/lib/cawco/";
/** The lint rules' planted mistakes, as a dashboard path names them. */
const LINT_FIXTURES = "../../scripts/lint/fixtures/";
/** The token sheets, which declare what the rules hold everything else to. */
const TOKENS = "src/lib/tokens/";
/** The hand-rolled value rules' planted mistakes, read as the strictest place (the kit). */
const FIXTURES = "../../scripts/lint/fixtures/design/planted-hand-rolled";

/** The motion helpers that write the curves out (house/no-raw-motion). */
const MOTION_HELPERS = new Set([
  "src/lib/platform/motion/curves.svelte.ts",
  "src/lib/platform/motion/rows.svelte.ts",
]);

/**
 * What a caller may write on a kit part: where it stands, never how it
 * looks. Every look (colour, type, padding, radius, border, shadow,
 * transition, a press) is a variant of the part itself
 * (src/lib/components/ui), so the same role draws the same everywhere
 * (DESIGN.md, Components). Entries are shadcn/lint class groups or class
 * names ("Class group … Values in that group", "Class or pattern … An exact
 * class or wildcard pattern",
 * https://github.com/shadcn-ui/lint/blob/main/docs/rules.md#contracts).
 * `layout` is not used: that category also holds display, overflow, cursor,
 * whitespace, transforms and text alignment, which change a part's look.
 */
const PLACEMENT = [
  // Its margin, from the parts beside it.
  ...["m", "mx", "my", "ms", "me", "mbs", "mbe", "mt", "mr", "mb", "ml"],
  // Its share of a flex row or a grid, and its place in the track.
  ...["basis", "grow", "shrink", "order", "flex-1", "flex-auto", "flex-none"],
  ...["flex-initial", "align-self", "justify-self", "place-self"],
  ...["self-box-*", "justify-self-box-*"],
  ...["col-start-end", "col-start", "col-end"],
  ...["row-start-end", "row-start", "row-end"],
  // Its position and inset in its container, and its stacking.
  ...["position", "inset", "inset-x", "inset-y", "start", "end"],
  ...["inset-bs", "inset-be", "top", "right", "bottom", "left", "z"],
  // Its width constraints.
  ...["w", "min-w", "max-w", "inline-size", "min-inline-size"],
  "max-inline-size",
  // Markers that style nothing themselves: a group or peer named for a
  // descendant or sibling to read (each entry matches the marker and its
  // `/<name>`, tailwind.mjs `isMarkerClass`), and the hit area, a transparent
  // box round the part that draws nothing (the hitbox package, sized by the
  // house's rule: DESIGN.md, The 44 Touch Rule, The 24 Pointer Rule).
  ...["group", "peer", "hitbox", "touch-area", "pointer-area"],
];

// A value that changes while its element is mounted is written inline as
// the standard property main (282054d12) wrote it, in each file below: a
// custom property changing on an element restyles its whole subtree in
// Blink (it is inherited), a standard inline property restyles the element
// alone. So for these files the rule's own advice ("use CSS custom
// properties for dynamic values") is what it may not have; `allow`
// "Exempts CSS properties from inline-style checks"
// (https://raw.githubusercontent.com/shadcn-ui/lint/main/docs/rules/no-inline-styles.md),
// file by file, only the properties that file writes inline at main.
const INLINE_STYLES = {
  "src/lib/cawco/ContextMeter.svelte": ["background-color", "width"],
  "src/lib/cawco/HoverPanel.svelte": ["block-size", "inline-size"],
  "src/lib/cawco/MachinesEmpty.svelte": ["animation"],
  "src/lib/cawco/MachinesList.svelte": ["color"],
  "src/lib/cawco/config/models/ModelsSection.svelte": ["block-size"],
  // Add machine's window stands where its anchor and its height put it,
  // read every frame its height tweens and as the keyboard rises.
  "src/lib/cawco/connect/ConnectWindow.svelte": [
    "bottom",
    "left",
    "max-height",
    "top",
    "transform-origin",
  ],
  "src/lib/cawco/connect/InstallRow.svelte": ["color"],
  "src/lib/cawco/OlderRows.svelte": ["animation", "inline-size"],
  "src/lib/cawco/Shell.svelte": ["height"],
  "src/lib/cawco/UnlockKeychain.svelte": ["min-height"],
  "src/lib/cawco/UsageMeter.svelte": ["flex-basis", "inset-inline-start"],
  "src/lib/cawco/accounts/StrategyFigure.svelte": ["height"],
  "src/lib/cawco/blocks/Block.svelte": ["grid-column"],
  "src/lib/cawco/config/ConfigRail.svelte": ["color"],
  "src/lib/cawco/config/EditorFrame.svelte": ["color", "min-height"],
  "src/lib/cawco/config/SectionFrame.svelte": ["min-height"],
  "src/lib/cawco/config/SectionRow.svelte": ["color"],
  "src/lib/cawco/decisions/DecisionsView.svelte": ["animation"],
  "src/lib/cawco/find/MentionField.svelte": ["left", "top"],
  "src/lib/cawco/home/NeedsCard.svelte": ["color"],
  "src/lib/cawco/lightbox/Lightbox.svelte": ["pointer-events"],
  "src/lib/components/ui/rail/rail.svelte": [
    "height",
    "opacity",
    "transform",
    "width",
  ],
  "src/lib/cawco/preview/PinCard.svelte": ["left", "max-width", "top"],
  // A comment's card follows its pill as the page scrolls: moved by its
  // transform alone, its pop's origin with it.
  "src/lib/cawco/preview/PinFloat.svelte": ["transform", "transform-origin"],
  "src/lib/cawco/project/CardFace.svelte": ["color"],
  "src/lib/cawco/project/NewProject.svelte": ["block-size"],
  "src/lib/cawco/project/TemplateCards.svelte": ["translate"],
  "src/lib/cawco/side/SideSheet.svelte": ["height"],
  "src/lib/cawco/spawn/EffortPips.svelte": [
    "left",
    "opacity",
    "pointer-events",
  ],
  "src/lib/cawco/spawn/ChoiceChip.svelte": ["color"],
  "src/lib/cawco/spawn/LocationSection.svelte": [
    "color",
    "opacity",
    "pointer-events",
    "transform",
  ],
  "src/lib/cawco/spawn/MachinesChip.svelte": [
    "border-radius",
    "opacity",
    "transform",
  ],
  "src/lib/cawco/spawn/ModelSection.svelte": [
    "animation",
    "height",
    "opacity",
    "transform",
  ],
  "src/lib/cawco/spawn/NewSessionDialog.svelte": ["pointer-events"],
  "src/lib/cawco/spawn/NsPopover.svelte": ["pointer-events"],
  "src/lib/cawco/spawn/NsPopoverGroup.svelte": ["height", "pointer-events"],
  "src/lib/cawco/spawn/PermissionSection.svelte": [
    "color",
    "opacity",
    "transform",
  ],
  "src/lib/cawco/spawn/ProjectChip.svelte": ["color"],
  "src/lib/cawco/spawn/Segmented.svelte": ["transform"],
  "src/lib/cawco/spawn/ToolChips.svelte": ["color"],
  "src/lib/cawco/spawn/TriggerMenu.svelte": ["color", "opacity", "transform"],
  "src/lib/cawco/tasks/TaskActivity.svelte": ["block-size"],
  "src/lib/cawco/transcript/Composer.svelte": [
    "block-size",
    "bottom",
    "height",
    "inline-size",
    "opacity",
    "transform",
    "translate",
  ],
  "src/lib/cawco/transcript/DelegateTail.svelte": ["inline-size"],
  "src/lib/cawco/transcript/Prompt.svelte": ["block-size", "translate"],
  "src/lib/cawco/transcript/RecallWheel.svelte": [
    "bottom",
    "height",
    "left",
    "perspective",
    "width",
  ],
  "src/lib/cawco/transcript/Transcript.svelte": [
    "padding-bottom",
    "padding-top",
  ],
  "src/lib/cawco/updates/ChannelCards.svelte": [
    "inset-inline-end",
    "inset-inline-start",
    "left",
    "transform",
  ],
  "src/lib/cawco/usage/History.svelte": ["animation"],
  "src/lib/cawco/usage/Relay.svelte": ["flex-grow", "inset-inline-start"],
  "src/lib/cawco/usage/Rings.svelte": ["stroke-dashoffset"],
  "src/lib/cawco/usage/SessionsCount.svelte": ["min-block-size"],
  "src/lib/cawco/usage/WeekMark.svelte": ["stroke-dashoffset"],
  "src/lib/cawco/usage/WhereItGoes.svelte": ["animation", "opacity"],
  "src/lib/cawco/views/canvas/TaskEdgeLine.svelte": [
    "stroke",
    "stroke-dasharray",
    "stroke-linecap",
    "stroke-width",
  ],
  "src/lib/cawco/project/ProjectPage.svelte": ["animation", "block-size"],
  "src/lib/cawco/views/ViewRoutines.svelte": ["block-size"],
  "src/lib/cawco/workspace/PaneLeaf.svelte": ["inset", "width"],
  "src/lib/cawco/workspace/PaneTabs.svelte": ["height"],
  "src/lib/components/features/DiffView.svelte": ["height", "max-block-size"],
  "src/lib/components/features/tool-cards/OutputBlock.svelte": ["color"],
  "src/lib/components/ui/fluid-tabs/TabsList.svelte": [
    "height",
    "transform",
    "width",
  ],
  "src/lib/components/ui/machine-row/machine-row.svelte": ["color"],
  "src/lib/components/ui/progress/progress.svelte": ["transform"],
  // `-webkit-backdrop-filter`, in the spelling the rule takes an entry in.
  "src/lib/components/ui/scroll-edge/head-fade.svelte": [
    "WebkitBackdropFilter",
    "backdrop-filter",
    "mask-image",
  ],
  "src/lib/components/ui/section-header/section-header.svelte": ["color"],
  // A decision page's media measure their own box while mounted: Preview's
  // frame takes the height its page says it stands at, StoryFrame's box the
  // shape its design graph's stories do and its frame their screen, and
  // Canvas's frame the box its drawing's shape gives it in its well
  // (decisions/host Preview.svelte, StoryFrame.svelte, Canvas.svelte), so
  // each is written inline as the standard property, as the files above.
  "src/lib/cawco/decisions/host/Canvas.svelte": ["block-size", "inline-size"],
  "src/lib/cawco/decisions/host/Preview.svelte": ["block-size", "inline-size"],
  "src/lib/cawco/decisions/host/StoryFrame.svelte": [
    "block-size",
    "inline-size",
  ],
  // The place an option drawn in the page takes until it stands, and its width.
  "src/lib/cawco/decisions/host/StoryInPage.svelte": [
    "inline-size",
    "min-block-size",
  ],
};

/**
 * The hand-rolled value rules' options for a file (hand-rolled.mjs,
 * shadcn.mjs `styleSums`): the kit's parts and the dashboard's components,
 * and their planted mistakes. A level is CSS alone, so the level rule holds
 * the kit as it holds the components: no surface says its level in script.
 */
function handRolledOptions(rule, file) {
  const inKit = file.startsWith(KIT) || file.startsWith(FIXTURES);
  const inComponents = file.startsWith(COMPONENTS);
  // A colour at a share is a role wherever the dashboard lays one; only the
  // token sheets declare the roles (theme.css).
  if (rule === "house/no-color-share") {
    return file.startsWith(TOKENS) ? null : {};
  }
  if (rule === "house/no-level-by-hand") {
    return inKit || inComponents
      ? { paneRoot: file.startsWith(`${KIT}ladder-root/`) }
      : null;
  }
  const measured = MEASURED[file] ?? [];
  if (rule === "house/no-arbitrary-length") {
    if (inKit) {
      return { kit: true, measured };
    }
    return inComponents ? { kit: false, measured } : null;
  }
  return inKit || inComponents ? { measured } : null;
}

/**
 * Each rule's options for a file, or null where the file does not get it.
 * The kit's own parts (src/lib/components/ui) get no restyle, arbitrary
 * value or static-class rule: "Turn `no-restyle` off inside your component
 * directory… When you enable `no-arbitrary-values` and
 * `require-static-classes`, turn them off there too"
 * (https://github.com/shadcn-ui/lint/blob/main/docs/rules.md). Their
 * floating surfaces set `pointer-events` inline: bits-ui writes
 * `pointer-events: auto` into the floating wrapper's and the content's own
 * style at run time, and only an inline declaration the component owns
 * (Svelte's `style:pointer-events`) replaces it (floating-presence.ts
 * `pressable`).
 */
function optionsFor(rule, file, feature) {
  const inKit = file.startsWith(KIT);
  switch (rule) {
    case "design/no-restyle":
    case "design/require-static-classes":
      return inKit ? null : { allowClasses: PLACEMENT_CLASSES };
    case "design/no-arbitrary-values":
      // Property lists only; durations and easings stay tokens.
      return inKit ? null : { allow: ["transition-*"] };
    case "design/no-inline-styles":
      return {
        allow: INLINE_STYLES[file] ?? (inKit ? ["pointer-events"] : []),
      };
    case "design/no-unknown-classes":
      // Svelte Flow's interaction hooks, which @xyflow/svelte reads off the
      // element (`closest`), not styles: "Adding the class `nodrag` to an
      // element ensures that interacting with it doesn't trigger a drag" and
      // "Adding the `nopan` class prevents this behavior"
      // (https://svelteflow.dev/learn/customization/utility-classes). And
      // @tailwindcss/typography's boundary, which its rules read as
      // `[class~="not-prose"]`, never as a class: "Use the not-prose class
      // to undo typography styles" (github.com/tailwindlabs/tailwindcss-
      // typography, "Undoing typography styles").
      return { allow: ["nodrag", "nopan", "not-prose"] };
    case "house/no-arbitrary-length":
    case "house/no-color-share":
    case "house/no-style-sums":
    case "house/no-level-by-hand":
      return handRolledOptions(rule, file);
    case "house/mono-in-code-role":
    case "house/focus-by-recipe":
    case "house/type-role":
    case "house/one-corner-system":
    case "house/kbd-from-kit":
    case "house/no-native-pick":
    case "house/bar-item-from-kit":
    case "house/no-hand-ground":
    case "house/no-hand-control-layer":
    case "house/no-recipe-outside-kit":
    case "house/one-chip":
      return { file };
    case "house/lone-frame":
      return { feature, file };
    case "house/question-words":
    case "house/no-svg-image":
      // The product's own words and drawings: a fixture's picture stands for
      // one a person or a site gave.
      return file.startsWith(LINT_FIXTURES) || feature ? {} : null;
    case "house/one-primary":
      // The product's surfaces, and the planted mistakes; a states file's
      // frames and the board's specimens draw a primary each on purpose.
      return file.startsWith(LINT_FIXTURES) || feature ? {} : null;
    case "house/clip-both-axes":
      // How the transcript's rows clip decides whether a flick in the first
      // second after a page shows scrolls on in Mobile Safari (b1b1cbfe66,
      // fba1adb2e4): a change there waits for that flick to be run again.
      return file === "src/lib/cawco/transcript/Transcript.svelte" ? null : {};
    case "house/no-raw-duration-read":
      return file === "src/lib/platform/motion/curves.svelte.ts" ? null : {};
    case "house/no-raw-motion":
      // The token build's own output reads nothing; the helpers that hold
      // the curves as functions of t (DESIGN.md, The House Helper Rule) may
      // write a curve out, and nothing else.
      if (file.startsWith("src/lib/tokens/")) {
        return null;
      }
      return { curves: MOTION_HELPERS.has(file) };
    default:
      return {};
  }
}

/**
 * The PLACEMENT entries that are classes, not class groups: the markers and
 * the hit areas, a transparent box round the part that draws nothing
 * (DESIGN.md, The 44 Touch Rule, The 24 Pointer Rule), and the box
 * self-alignments. The groups are the properties shadcn.mjs
 * PLACEMENT_PROPERTIES names.
 */
const PLACEMENT_CLASSES = PLACEMENT.filter(
  (entry) =>
    entry.includes("*") ||
    [
      "group",
      "peer",
      "hitbox",
      "touch-area",
      "pointer-area",
      "flex-1",
      "flex-auto",
      "flex-none",
      "flex-initial",
    ].includes(entry)
);

const FIND = {
  "house/group-not-needs-ancestor": groupNotNeedsAncestor,
  "house/glass-in-box": glassesInBoxes,
  "house/keyed-position": keyedPositions,
  "house/icon-size": iconSizes,
  "house/icon-cut": iconCuts,
  "house/no-raw-duration-read": rawDurationReads,
  "house/no-dimension-binding": dimensionBindings,
  "house/no-scroll-into-view": scrollIntoViews,
  "house/no-render-dom-read": renderDomReads,
  "house/no-clip-with-move": clipWithMove,
  "house/script-run-names-limit": scriptRuns,
  "house/no-starting-track": startingTracks,
  "house/skip-hides-by-clip": skipHidesByClip,
  "house/no-svg-image": svgImages,
  "house/question-words": questionWords,
  "house/lone-frame": framesByHand,
  "house/click-stop-follows-link": clickStops,
  "house/no-raw-class-values": rawClassValues,
  "house/mono-in-code-role": monoInCodeRole,
  "house/no-raw-motion": rawMotion,
  "house/tooltip-provider-at-root": tooltipProviderAtRoot,
  "house/spread-keeps-class": spreadKeepsClass,
  "house/one-primary": onePrimary,
  "house/typed-property-read": typedPropertyReads,
  "house/teardown-own-state": teardownOwnState,
  "house/no-arbitrary-length": arbitraryLengths,
  "house/no-color-share": colorShares,
  "house/no-level-by-hand": levelsByHand,
  "house/no-style-sums": styleSums,
  "house/hit-area": hitAreas,
  "house/focus-by-recipe": focusByHand,
  "house/rhythm-steps": rhythmOffSteps,
  "house/icon-no-scale": iconScales,
  "house/type-role": typeOffRole,
  "house/one-corner-system": cornersOffSystem,
  "house/kbd-from-kit": kbdByHand,
  "house/no-native-pick": nativePicks,
  "house/bar-item-from-kit": barButtons,
  "house/one-chip": chipsByHand,
  "house/status-role": statusHues,
  "house/z-layer": zByHand,
  "house/no-border-over-lift": bordersOverLift,
  "house/fold-room": foldRooms,
  "house/clip-both-axes": oneAxisClips,
  "house/overscroll-by-kit": overscrollByHand,
  "house/no-hand-ground": handGrounds,
  "house/no-hand-control-layer": controlLayers,
  "house/no-recipe-outside-kit": recipesOutsideKit,
  "house/shadow-from-ladder": shadowsFromLadder,
  "design/no-unknown-classes": unknownClasses,
  "design/no-arbitrary-values": arbitraryValues,
  "design/no-restyle": restyle,
  "design/require-static-classes": staticClasses,
  "design/no-inline-styles": inlineStyles,
  "design/no-raw-svg-colors": rawSvgColors,
};

/** Whether a file is the product's own code (feature-code.mjs), read where it stands. */
const isFeature = (fileName) =>
  isFeatureCode(path.relative(path.join(DASHBOARD, "../.."), fileName));

export const designRules = Object.entries(FIND).map(([name, find]) =>
  defineRule({
    name,
    setup(context) {
      const file = context.sourceFile.fileName;
      const options = optionsFor(name, listedAs(file), isFeature(file));
      if (!options) {
        return;
      }
      const model = modelOf(file);
      const findings = find(model, options).filter(
        (finding) => !ignored(model, name, finding.start)
      );
      for (const finding of findings) {
        reportAt(context, finding.start, finding.end, finding.message);
      }
    },
  })
);

/**
 * A module of the product's words (packages/core/src/words), or its
 * fixture: every string in it is text a person reads.
 */
const WORDS =
  /\/(?:packages\/core\/src|scripts\/lint\/fixtures\/separators)\/words\//u;

/**
 * house/no-separator-glyph (separators.mjs), over the dashboard's source and
 * the product's words, which golar.config.ts hands it apart from the design
 * rules: the words are no dashboard file.
 */
export const separatorRule = defineRule({
  name: "house/no-separator-glyph",
  setup(context) {
    const file = context.sourceFile.fileName;
    const model = modelOf(file);
    const words = WORDS.test(file);
    for (const finding of separatorGlyphs(model, { words })) {
      if (!ignored(model, "house/no-separator-glyph", finding.start)) {
        reportAt(context, finding.start, finding.end, finding.message);
      }
    }
  },
});

/**
 * house/shadow-in-script-css (shadows.mjs), over packages/preview's and
 * packages/agent's source, which golar.config.ts hands it apart from the
 * design rules: their sheets are CSS written in TS (a shadow root's, a
 * page's), which no Biome rule reads, and every shadow in them is the
 * surface ladder's as in the dashboard's.
 */
export const scriptCssShadowRule = defineRule({
  name: "house/shadow-in-script-css",
  setup(context) {
    const model = modelOf(context.sourceFile.fileName);
    for (const finding of shadowsInScriptCss(model)) {
      if (!ignored(model, "house/shadow-in-script-css", finding.start)) {
        reportAt(context, finding.start, finding.end, finding.message);
      }
    }
  },
});

/** The dev-hooks rule's planted mistakes, from the repository's root. */
const DEV_HOOK_FIXTURES = "scripts/lint/fixtures/dev-hooks/";

/**
 * house/no-dev-hooks (dev-hooks.mjs), over the dashboard's source and
 * core's, which golar.config.ts hands it apart from the design rules: core
 * is no dashboard file. Its tooling (feature-code.mjs) is left out, and its
 * planted mistakes read as feature code.
 */
export const devHooksRule = defineRule({
  name: "house/no-dev-hooks",
  setup(context) {
    const { fileName } = context.sourceFile;
    const file = path.relative(path.join(DASHBOARD, "../.."), fileName);
    if (!(file.startsWith(DEV_HOOK_FIXTURES) || isFeatureCode(file))) {
      return;
    }
    const model = modelOf(fileName);
    for (const finding of devHooks(model, { file })) {
      reportAt(context, finding.start, finding.end, finding.message);
    }
  },
});

/**
 * house/no-tooling-context (tooling-context.mjs), over the files the
 * dev-hooks rule reads, read as it reads them: a context the product
 * provides only for its tooling to set.
 */
export const toolingContextRule = defineRule({
  name: "house/no-tooling-context",
  setup(context) {
    const { fileName } = context.sourceFile;
    const file = path.relative(path.join(DASHBOARD, "../.."), fileName);
    if (!readsContexts(file)) {
      return;
    }
    const model = modelOf(fileName);
    for (const finding of toolingContexts(model, { file })) {
      reportAt(context, finding.start, finding.end, finding.message);
    }
  },
});
