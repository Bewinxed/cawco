// The design rules as Golar runs them (golar.config.ts), with the options
// the dashboard ran them under ESLint (its ESLint config at the
// move): which rules a file gets, and each one's allow lists. A file is named
// by its path from apps/dashboard, as the ESLint config named it.
import fs from "node:fs";
import path from "node:path";
import { defineRule } from "golar/unstable";
import { clipWithMove } from "./clip-move.mjs";
import { groupNotNeedsAncestor } from "./group-not.mjs";
import { arbitraryLengths, colorShares, levelsByHand } from "./hand-rolled.mjs";
import { iconSizes } from "./icon-size.mjs";
import { DASHBOARD, ignored, modelOf, reportAt } from "./model.mjs";
import { monoInCodeRole } from "./mono-face.mjs";
import { rawMotion } from "./raw-motion.mjs";
import { rawClassValues } from "./raw-values.mjs";
import { renderDomReads } from "./render-dom.mjs";
import {
  deferredLoads,
  dimensionBindings,
  rawDurationReads,
  scrollIntoViews,
} from "./restricted.mjs";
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
import { tooltipProviderAtRoot } from "./tooltip-provider.mjs";
import { typedPropertyReads } from "./typed-property-read.mjs";

const KIT = "src/lib/components/ui/";
/** The dashboard's own components, which the hand-rolled value rules hold with the kit. */
const COMPONENTS = "src/lib/cawco/";
/** The token sheets, which declare what the rules hold everything else to. */
const TOKENS = "src/lib/tokens/";
/** The hand-rolled value rules' planted mistakes, read as the strictest place (the kit). */
const FIXTURES = "../../scripts/lint/fixtures/design/planted-hand-rolled";

/**
 * The hand-rolled value rules (hand-rolled.mjs, shadcn.mjs `styleSums`) hold
 * new and changed code: a file that held some when a rule came is held to
 * its count (held.json, by rule, by file), so it fails once it holds one
 * more, and once it holds fewer it asks for its count to come down, until
 * none is left. A file not listed holds none.
 */
const HELD = JSON.parse(
  fs.readFileSync(new URL("./held.json", import.meta.url), "utf8")
);
/**
 * Where house/no-deferred-load (restricted.mjs) lets a module be imported
 * later, each because no static import can stand there.
 */
const DEFERRED_LOADS = new Map([
  // Svelte's server renderer, on the server alone: the browser's build drops
  // the import (`import.meta.env.SSR` is false there), which a static import
  // would put in the page.
  ["src/lib/platform/served-root/server-render.ts", "svelte/server"],
  // A story's `beforeEach` runs in the stage's runner, which evaluates what it
  // imports in modules of the story's own (a board, a scenario per frame);
  // a story ships in no build.
  [
    "src/lib/cawco/caw-settings/caw-settings-play.ts",
    "the stories' beforeEach",
  ],
]);
/** A states file, whose `beforeEach` imports run in the stage's runner. */
const STORIES = /\.stories\.ts$/u;

/** The motion helpers that write the curves out (house/no-raw-motion). */
const MOTION_HELPERS = new Set([
  "src/lib/platform/motion/curves.svelte.ts",
  "src/lib/platform/motion/rows.svelte.ts",
  "src/lib/platform/motion/hang.ts",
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
  // `/<name>`, tailwind.mjs `isMarkerClass`), and the hit areas, a transparent box
  // round the part that draws nothing (DESIGN.md, The 44 Touch Rule, The 24
  // Pointer Rule).
  ...["group", "peer", "touch-hit", "touch-hit-always", "pointer-hit"],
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
  "src/lib/cawco/accounts/OrderList.svelte": ["transform"],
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
  "src/lib/platform/motion/Rail.svelte": [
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
    "width",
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
  "src/lib/cawco/transcript/DelegateTray.svelte": [
    "animation-delay",
    "min-inline-size",
  ],
  "src/lib/cawco/transcript/Prompt.svelte": ["block-size", "translate"],
  "src/lib/cawco/transcript/RecallWheel.svelte": [
    "bottom",
    "height",
    "left",
    "perspective",
    "width",
  ],
  "src/lib/cawco/transcript/Transcript.svelte": ["padding-top"],
  "src/lib/cawco/updates/ChannelCards.svelte": [
    "inset-inline-end",
    "inset-inline-start",
    "left",
    "transform",
  ],
  "src/lib/cawco/usage/History.svelte": ["animation"],
  "src/lib/cawco/usage/Relay.svelte": ["flex-grow", "inset-inline-start"],
  "src/lib/cawco/usage/Rings.svelte": ["stroke-dashoffset"],
  "src/lib/cawco/usage/SessionsChip.svelte": ["min-block-size"],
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
  // frame takes the height its page or design graph says it stands at,
  // and Canvas's frame the box its drawing's shape gives it in its well
  // (decisions/host Preview.svelte, Canvas.svelte), so each is written
  // inline as the standard property, as the files above.
  "src/lib/cawco/decisions/host/Canvas.svelte": ["block-size", "inline-size"],
  "src/lib/cawco/decisions/host/Preview.svelte": ["block-size", "inline-size"],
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
  if (rule === "house/no-arbitrary-length") {
    if (inKit) {
      return { kit: true };
    }
    return inComponents ? { kit: false } : null;
  }
  return inKit || inComponents ? {} : null;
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
function optionsFor(rule, file) {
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
      // (https://svelteflow.dev/learn/customization/utility-classes).
      return { allow: ["nodrag", "nopan"] };
    case "house/no-arbitrary-length":
    case "house/no-color-share":
    case "house/no-style-sums":
    case "house/no-level-by-hand":
      return handRolledOptions(rule, file);
    case "house/mono-in-code-role":
      return { file };
    case "house/no-raw-duration-read":
      return file === "src/lib/platform/motion/curves.svelte.ts" ? null : {};
    case "house/no-deferred-load":
      return DEFERRED_LOADS.has(file) || STORIES.test(file) ? null : {};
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
      "touch-hit",
      "touch-hit-always",
      "pointer-hit",
      "flex-1",
      "flex-auto",
      "flex-none",
      "flex-initial",
    ].includes(entry)
);

const FIND = {
  "house/group-not-needs-ancestor": groupNotNeedsAncestor,
  "house/icon-size": iconSizes,
  "house/no-raw-duration-read": rawDurationReads,
  "house/no-dimension-binding": dimensionBindings,
  "house/no-scroll-into-view": scrollIntoViews,
  "house/no-deferred-load": deferredLoads,
  "house/no-render-dom-read": renderDomReads,
  "house/no-clip-with-move": clipWithMove,
  "house/no-raw-class-values": rawClassValues,
  "house/mono-in-code-role": monoInCodeRole,
  "house/no-raw-motion": rawMotion,
  "house/tooltip-provider-at-root": tooltipProviderAtRoot,
  "house/typed-property-read": typedPropertyReads,
  "house/no-arbitrary-length": arbitraryLengths,
  "house/no-color-share": colorShares,
  "house/no-level-by-hand": levelsByHand,
  "house/no-style-sums": styleSums,
  "design/no-unknown-classes": unknownClasses,
  "design/no-arbitrary-values": arbitraryValues,
  "design/no-restyle": restyle,
  "design/require-static-classes": staticClasses,
  "design/no-inline-styles": inlineStyles,
  "design/no-raw-svg-colors": rawSvgColors,
};

/** A file's path as the options name it: from apps/dashboard. */
const named = (fileName) => path.relative(DASHBOARD, fileName);

export const designRules = Object.entries(FIND).map(([name, find]) =>
  defineRule({
    name,
    setup(context) {
      const file = context.sourceFile.fileName;
      const options = optionsFor(name, named(file));
      if (!options) {
        return;
      }
      const model = modelOf(file);
      const findings = find(model, options).filter(
        (finding) => !ignored(model, name, finding.start)
      );
      for (const finding of heldTo(name, named(file), findings)) {
        reportAt(context, finding.start, finding.end, finding.message);
      }
    },
  })
);

/** The rules held.json holds to each file's count from before them. */
export const HELD_RULES = ["house/no-arbitrary-length", "house/no-style-sums"];

/**
 * Each held rule's findings in each file (absolute paths) as the rule finds
 * them, before held.json: by rule, then by file from apps/dashboard, the
 * files with none left out (held.mjs writes them).
 */
export function heldCounts(files) {
  const counts = {};
  for (const rule of HELD_RULES) {
    counts[rule] = {};
    for (const file of files) {
      const options = optionsFor(rule, named(file));
      if (!options) {
        continue;
      }
      const model = modelOf(file);
      const found = FIND[rule](model, options).filter(
        (finding) => !ignored(model, rule, finding.start)
      ).length;
      if (found > 0) {
        counts[rule][named(file)] = found;
      }
    }
  }
  return counts;
}

/**
 * A rule's findings in a file as its count in held.json holds them: none
 * while the file holds as many as it did, every one (with the count said)
 * once it holds more, and one at its head asking for the count to come down
 * once it holds fewer. A rule held.json does not name reports every one.
 */
function heldTo(rule, file, findings) {
  const counts = HELD[rule];
  if (!counts) {
    return findings;
  }
  const held = counts[file] ?? 0;
  if (findings.length === held) {
    return [];
  }
  if (findings.length > held) {
    return findings.map((finding) => ({
      ...finding,
      message: `${finding.message} (This file holds ${findings.length}; ${held} stand from before ${rule}, scripts/lint/design/held.json.)`,
    }));
  }
  return [
    {
      start: 0,
      end: 1,
      message: `This file holds ${findings.length} of ${rule}'s findings, fewer than the ${held} scripts/lint/design/held.json holds it to: lower its count there to ${findings.length}.`,
    },
  ];
}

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
