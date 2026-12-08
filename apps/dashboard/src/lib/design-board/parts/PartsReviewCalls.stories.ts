/**
 * The parts review's open calls ("Parts review: your calls", decision page
 * parts-review-calls), each option live: one story per option, the real
 * part cut to the element its card is about (its `crop`), or
 * the real ask grown in the composer (ask-part.svelte,
 * ask-transcript-part.svelte), drawing that option. Each story's
 * `beforeEach` writes its option into the calls the product reads
 * (cawco/review-calls.svelte.ts); every other card stays as today. Stories
 * stand in the page's order, card by card, today's option first. Temporary:
 * once the owner picks, this file goes with the calls.
 */
import AskPart from "./ask-part.svelte";
import AskTranscriptPart from "./ask-transcript-part.svelte";
import ReviewCallsPart from "./review-calls-part.svelte";

/*
 * The element each call is about, by the part it stands in: the stage lays
 * the whole part out at the story's width and cuts the frame to the
 * element's box, `pad` px round it (core stage.ts `StoryCrop`).
 */

/**
 * Recent's head, with its sort and filter, and the first rows under it:
 * Today, and cockpit with its two sessions, so cockpit's line ends at its
 * last session's turn. `pad` stays inside the gap before the next project.
 */
const RECENT_HEAD = {
  selector: [
    '[data-slot="recent"] > [data-slot="sidebar-head"]',
    '[data-recent-group="day:today"] > [data-slot="sidebar-head"]',
    '[data-recent-group="day:today/project:p-cockpit"]',
    '[data-slot="recent"] [data-session-row="51deb0a2-0000-4000-8000-000000000002"]',
    '[data-slot="recent"] [data-session-row="51deb0a2-0000-4000-8000-000000000001"]',
  ],
  pad: 4,
};
/** The rail's usage lines, one to an account. */
const USAGE = { selector: '[data-slot="lines"]', pad: 8 };
/** The rail's foot: you, Configure and the toggles beside it. */
const RAIL_FOOT = {
  selector: ':has(> [data-slot="sidebar-settings"])',
  pad: 8,
};
/** The screen's top bar, end to end. */
const TOP_BAR = { selector: '[data-slot="top"]', pad: 0 };
/** Ask Caw in the bar, and the head of his column's Needs you under it. */
const ASK_CAW = {
  selector: [
    '[aria-controls="caw-column"]',
    '#caw-column [aria-labelledby="caw-needs"] > [data-slot="head"]',
  ],
  pad: 8,
};
/** The new session dialog's head: what stands before its title, the title, Close; `pad` inside the dialog's 8 px, short of its edge. */
const NEW_SESSION_HEAD = {
  selector: '[data-ns-popover] > [data-slot="head"]',
  pad: 4,
};
/** The new session dialog's foot: why it can't start yet, Cancel, Start; `pad` inside the dialog's 8 px, short of its edge. */
const NEW_SESSION_FOOT = { selector: "[data-ns-footer]", pad: 4 };
/** The new session dialog's prompt section and the model's head under it; `pad` inside the dialog's 8 px. */
const NEW_SESSION_HEADS = {
  selector: [
    '[data-slot="prompt-sec"]',
    '[data-slot="model"] [data-slot="head"]',
  ],
  pad: 4,
};
/** A working session's card. */
const CARD_WORKING = {
  selector: '[data-sample="working"] > [data-slot="elevated"]',
  pad: 8,
};
/** The card of a session that needs me. */
const CARD_NEEDS_ME = {
  selector: '[data-sample="asking"] > [data-slot="elevated"]',
  pad: 8,
};
/** The empty composer, its hint in the field. */
const COMPOSER_EMPTY = { selector: '[data-sample="empty"]', pad: 8 };
/** The @ menu's sessions; `pad` inside the menu's own 4 px, short of its edge. */
const AT_SESSIONS = {
  selector: '[data-sample="mention"] [data-key^="conversation:"]',
  pad: 2,
};
/** The @ menu's machine and project. */
const AT_KINDS = {
  selector: [
    '[data-sample="mention"] [data-key^="machine:"]',
    '[data-sample="mention"] [data-key^="project:"]',
  ],
  pad: 2,
};
/** The tray's row of chips. */
const TRAY = { selector: "[data-fold-row]", pad: 8 };
/** The commit chip's line, and the shell call row whose glyph it wears today. */
const COMMIT_CHIP = {
  selector: ['[data-sample="Commit"]', '[data-sample="shell-call"]'],
  pad: 8,
};
/** The change chip's line. */
const CHANGE_CHIP = { selector: '[data-sample="Change"]', pad: 8 };

export default {
  title: "Parts/Review calls",
  component: ReviewCallsPart,
  parameters: { viewport: 1440 },
};

/** The rail's Recent head with the filter funnel solid, as today. */
export const FilterSolid = {
  args: { part: "recentHead" },
  parameters: { crop: RECENT_HEAD },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ filterGlyph: "solid" });
  },
};

/** The rail's Recent head with the filter funnel drawn in line, like the sort glyph. */
export const FilterLine = {
  args: { part: "recentHead" },
  parameters: { crop: RECENT_HEAD },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ filterGlyph: "line" });
  },
};

/** The rail's usage lines saying the share used with no word, as today. */
export const UsageBare = {
  args: { part: "usage" },
  parameters: { crop: USAGE },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ usageFigure: "bare" });
  },
};

/** The rail's usage lines saying each figure is used. */
export const UsageUsed = {
  args: { part: "usage" },
  parameters: { crop: USAGE },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ usageFigure: "used" });
  },
};

/** The rail's usage lines counting what is left. */
export const UsageLeft = {
  args: { part: "usage" },
  parameters: { crop: USAGE },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ usageFigure: "left" });
  },
};

/** The rail's foot with the sound toggle in it, as today. */
export const SoundRail = {
  args: { part: "railFoot" },
  parameters: { crop: RAIL_FOOT },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ soundToggle: "rail" });
  },
};

/** The rail's foot with the sound toggle gone to Configure. */
export const SoundConfigure = {
  args: { part: "railFoot" },
  parameters: { crop: RAIL_FOOT },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ soundToggle: "configure" });
  },
};

/** The rail's foot with Caw's loop toggle in it, as today. */
export const LoopRail = {
  args: { part: "railFoot" },
  parameters: { crop: RAIL_FOOT },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ cawLoop: "rail" });
  },
};

/** The rail's foot with Caw's loop toggle gone to Configure. */
export const LoopConfigure = {
  args: { part: "railFoot" },
  parameters: { crop: RAIL_FOOT },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ cawLoop: "configure" });
  },
};

/** The top bar with a + by the brand and a + after the tabs, as today. */
export const PlusBoth = {
  args: { part: "topBar" },
  parameters: { crop: TOP_BAR },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ twoPlus: "both" });
  },
};

/** The top bar with only the brand's +. */
export const PlusBrandOnly = {
  args: { part: "topBar" },
  parameters: { crop: TOP_BAR },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ twoPlus: "brand-only" });
  },
};

/** Ask Caw's count in the bar while his column is open, as today. */
export const AskCawAlways = {
  args: { part: "askCaw" },
  parameters: { crop: ASK_CAW },
  async beforeEach() {
    await import("#lib/cawco/bar-glass.svelte.js");
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ askCawCount: "always" });
  },
};

/** Ask Caw without his count while his column is open. */
export const AskCawHideOpen = {
  args: { part: "askCaw" },
  parameters: { crop: ASK_CAW },
  async beforeEach() {
    await import("#lib/cawco/bar-glass.svelte.js");
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ askCawCount: "hide-open" });
  },
};

/** New Session's head with the bolt tile before its title, as today. */
export const BoltKeep = {
  args: { part: "newSessionHead" },
  parameters: { crop: NEW_SESSION_HEAD },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ boltTile: "keep" });
  },
};

/** New Session's head with the title first. */
export const BoltCut = {
  args: { part: "newSessionHead" },
  parameters: { crop: NEW_SESSION_HEAD },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ boltTile: "cut" });
  },
};

/** New Session's foot with Cancel beside Start session, as today. */
export const CancelKeep = {
  args: { part: "newSessionFoot" },
  parameters: { crop: NEW_SESSION_FOOT },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ cancel: "keep" });
  },
};

/** New Session's foot with Start session alone. */
export const CancelCut = {
  args: { part: "newSessionFoot" },
  parameters: { crop: NEW_SESSION_FOOT },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ cancel: "cut" });
  },
};

/** New Session's First prompt and Model with their glyphs, as today. */
export const HeadingGlyphsKeep = {
  args: { part: "newSessionHeads" },
  parameters: { crop: NEW_SESSION_HEADS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ headingGlyphs: "keep" });
  },
};

/** New Session's First prompt and Model as words alone. */
export const HeadingGlyphsCut = {
  args: { part: "newSessionHeads" },
  parameters: { crop: NEW_SESSION_HEADS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ headingGlyphs: "cut" });
  },
};

/** A working session's card ending on its question alone, as it lands now. */
export const AskOptionsQuestion = {
  args: { part: "cardWorking" },
  parameters: { crop: CARD_WORKING },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ askOptions: "question" });
  },
};

/** A working session's card with each of the question's options on its own line. */
export const AskOptionsLines = {
  args: { part: "cardWorking" },
  parameters: { crop: CARD_WORKING },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ askOptions: "lines" });
  },
};

/** A card that needs me, the waiting command repeated as its note, as today. */
export const NeedsNoteKeep = {
  args: { part: "cardNeedsMe" },
  parameters: { crop: CARD_NEEDS_ME },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ needsNote: "keep" });
  },
};

/** A card that needs me, the waiting command's row in the caution ink. */
export const NeedsNoteMarkRow = {
  args: { part: "cardNeedsMe" },
  parameters: { crop: CARD_NEEDS_ME },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ needsNote: "mark-row" });
  },
};

/** The empty composer saying Message the agent, as today. */
export const AgentNameAgent = {
  args: { part: "composerEmpty" },
  parameters: { crop: COMPOSER_EMPTY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ agentName: "agent" });
  },
};

/** The empty composer naming Claude Code. */
export const AgentNameName = {
  args: { part: "composerEmpty" },
  parameters: { crop: COMPOSER_EMPTY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ agentName: "name" });
  },
};

/** The @ menu's sessions with Working and Idle under them, as today. */
export const AtStatesKeep = {
  args: { part: "atSessions" },
  parameters: { crop: AT_SESSIONS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ atStateWords: "keep" });
  },
};

/** The @ menu's sessions with their marks alone saying their state. */
export const AtStatesCut = {
  args: { part: "atSessions" },
  parameters: { crop: AT_SESSIONS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ atStateWords: "cut" });
  },
};

/** The @ menu's machine saying machine in its meta and the project saying Project, as today. */
export const AtKindsKeep = {
  args: { part: "atKinds" },
  parameters: { crop: AT_KINDS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ atKindWords: "keep" });
  },
};

/** The @ menu's machine and project rows with no kind word. */
export const AtKindsNeither = {
  args: { part: "atKinds" },
  parameters: { crop: AT_KINDS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ atKindWords: "neither" });
  },
};

/** The @ menu's machine and project rows each saying its kind in the meta. */
export const AtKindsBoth = {
  args: { part: "atKinds" },
  parameters: { crop: AT_KINDS },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ atKindWords: "both" });
  },
};

/** The tray's delegate chips each 120 px wide, as today. */
export const TrayWidthFixed = {
  args: { part: "tray" },
  parameters: { crop: TRAY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ trayWidth: "fixed" });
  },
};

/** The tray's delegate chips each as wide as its title, up to a cap. */
export const TrayWidthFit = {
  args: { part: "tray" },
  parameters: { crop: TRAY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ trayWidth: "fit" });
  },
};

/** The tray's needs-you chip ending in its question count, as today. */
export const TrayNoteKeep = {
  args: { part: "tray" },
  parameters: { crop: TRAY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ trayNote: "keep" });
  },
};

/** The tray's needs-you chip with its title, mark and ink alone. */
export const TrayNoteCut = {
  args: { part: "tray" },
  parameters: { crop: TRAY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ trayNote: "cut" });
  },
};

/** The tray's pull requests, each open one with the same ring, as today. */
export const PullRing = {
  args: { part: "trayPulls" },
  parameters: { crop: TRAY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ pullGlyph: "ring" });
  },
};

/** The tray's pull requests, each glyph saying its checks. */
export const PullChecks = {
  args: { part: "trayPulls" },
  parameters: { crop: TRAY },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ pullGlyph: "checks" });
  },
};

/** The commit chip wearing the shell call row's code glyph, as today. */
export const CommitKeep = {
  args: { part: "commitChip" },
  parameters: { crop: COMMIT_CHIP },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ commitGlyph: "keep" });
  },
};

/** The commit chip with a commit glyph, beside the shell call row. */
export const CommitGlyph = {
  args: { part: "commitChip" },
  parameters: { crop: COMMIT_CHIP },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ commitGlyph: "commit" });
  },
};

/** The change chip with circular arrows, as today. */
export const ChangeKeep = {
  args: { part: "changeChip" },
  parameters: { crop: CHANGE_CHIP },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ changeGlyph: "keep" });
  },
};

/** The change chip with a pen. */
export const ChangeEdit = {
  args: { part: "changeChip" },
  parameters: { crop: CHANGE_CHIP },
  async beforeEach() {
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ changeGlyph: "edit" });
  },
};

/** A delegate's ask headed with its project, as today. */
export const AskHeadKeep = {
  component: AskPart,
  args: { kind: "delegate" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ askHeadProject: "keep" });
  },
};

/** A delegate's ask headed without this conversation's project. */
export const AskHeadDrop = {
  component: AskPart,
  args: { kind: "delegate" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ askHeadProject: "drop" });
  },
};

/** A file edit ask on a phone with the Unified and Split switch, as today. */
export const SplitKeep = {
  component: AskPart,
  args: { kind: "edit" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ splitPhone: "keep" });
  },
};

/** A file edit ask on a phone with no layout switch. */
export const SplitHide = {
  component: AskPart,
  args: { kind: "edit" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ splitPhone: "hide" });
  },
};

/** A web fetch ask with its field named prompt, as today. */
export const PromptKeyKeep = {
  component: AskPart,
  args: { kind: "webFetch" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ promptKey: "keep" });
  },
};

/** A web fetch ask with its field named Asks the page. */
export const PromptKeyAsks = {
  component: AskPart,
  args: { kind: "webFetch" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ promptKey: "asks" });
  },
};

/** A fleet config ask whose diff opens on an empty line, as today. */
export const BlankLineKeep = {
  component: AskPart,
  args: { kind: "fleetMemory" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ blankLine: "keep" });
  },
};

/** A fleet config ask whose diff opens on its first line of words. */
export const BlankLineTrim = {
  component: AskPart,
  args: { kind: "fleetMemory" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ blankLine: "trim" });
  },
};

/** A fleet config ask with its loads in field, as today. */
export const LoadsInKeep = {
  component: AskPart,
  args: { kind: "fleetMemory" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ loadsIn: "keep" });
  },
};

/** A fleet config ask without the loads in field. */
export const LoadsInCut = {
  component: AskPart,
  args: { kind: "fleetMemory" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ loadsIn: "cut" });
  },
};

/** An unlist's table with Last call and Sessions, as today. */
export const UnlistKeep = {
  component: AskPart,
  args: { kind: "startingSet" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ unlistColumns: "keep" });
  },
};

/** An unlist's table with what leaves alone. */
export const UnlistCut = {
  component: AskPart,
  args: { kind: "startingSet" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ unlistColumns: "cut-unlist" });
  },
};

/** A plan ask saying Leave plan mode and start on the plan, as today. */
export const PlanModeKeep = {
  component: AskPart,
  args: { kind: "plan" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ planMode: "keep" });
  },
};

/** A plan ask saying Start on the plan. */
export const PlanModeStart = {
  component: AskPart,
  args: { kind: "plan" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ planMode: "start" });
  },
};

/** A browser ask titled Browser ask from Claude Code, as today. */
export const BrowserTitleKeep = {
  component: AskPart,
  args: { kind: "browser" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ browserTitle: "keep" });
  },
};

/** A browser ask titled Claude Code needs your hands. */
export const BrowserTitleHands = {
  component: AskPart,
  args: { kind: "browser" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ browserTitle: "hands" });
  },
};

/** A browser ask whose field says Your answer, as today. */
export const BrowserFieldKeep = {
  component: AskPart,
  args: { kind: "browser" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ browserField: "keep" });
  },
};

/** A browser ask whose field says Note for Claude Code. */
export const BrowserFieldNote = {
  component: AskPart,
  args: { kind: "browser" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ browserField: "note" });
  },
};

/** A browser ask with no field. */
export const BrowserFieldCut = {
  component: AskPart,
  args: { kind: "browser" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ browserField: "cut" });
  },
};

/** A design's directions titled Design pick from Claude Code, as today. */
export const DesignPickKeep = {
  component: AskPart,
  args: { kind: "directions" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ designPick: "keep" });
  },
};

/** A design's directions titled Decision from Claude Code. */
export const DesignPickDecision = {
  component: AskPart,
  args: { kind: "directions" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ designPick: "decision" });
  },
};

/** The Linear sign-in ending No agent sees a password, as today. */
export const PasswordKeep = {
  component: AskTranscriptPart,
  args: { kind: "connect" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ passwordLine: "keep" });
  },
};

/** The Linear sign-in ending where the sign-in lives. */
export const PasswordCut = {
  component: AskTranscriptPart,
  args: { kind: "connect" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ passwordLine: "cut" });
  },
};

/** A Pick in a reply with its keep glyph beside it, as today. */
export const KeepArtifactAlways = {
  component: AskTranscriptPart,
  args: { kind: "pick" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ keepArtifact: "always" });
  },
};

/** A Pick in a reply, unanswered, with no keep glyph. */
export const KeepArtifactAnswered = {
  component: AskTranscriptPart,
  args: { kind: "pick" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ keepArtifact: "answered" });
  },
};

/** Answered asks, each chosen chip with its keycap, as today. */
export const KeycapKeep = {
  component: AskTranscriptPart,
  args: { kind: "answered" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ answeredKeycap: "keep" });
  },
};

/** Answered asks, each chosen chip with its words alone. */
export const KeycapCut = {
  component: AskTranscriptPart,
  args: { kind: "answered" },
  parameters: { viewport: "phone" },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    const { drawCalls } = await import("#lib/cawco/review-calls.svelte.js");
    drawCalls({ answeredKeycap: "cut" });
  },
};
