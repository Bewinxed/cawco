/**
 * The open calls from the parts review ("Parts review: your calls",
 * decision page parts-review-calls): each card's options as the look the
 * product draws, today's first and the default. The page's live canvas
 * (design-board/parts/PartsReviewCalls.stories.ts) writes one option per
 * story in its `beforeEach`; nothing else writes here, so the product
 * draws today's look everywhere.
 *
 * Temporary by design: once the owner picks, each card's winner becomes the
 * one code path, its losers are deleted, and this module goes with them; a
 * reader left behind then fails the type check.
 */
export interface ReviewCalls {
  /** The composer's placeholder: "the agent", or the agent's name. */
  agentName: "agent" | "name";
  /** The keycap on an answered ask's chosen chip. */
  answeredKeycap: "keep" | "cut";
  /** Ask Caw's count: always, or hidden while his column is open. */
  askCawCount: "always" | "hide-open";
  /** An ask's head: with its asker's project, or without it where it is this conversation's. */
  askHeadProject: "keep" | "drop";
  /** A session card's ask note: the question alone, or each option on a line under it. */
  askOptions: "question" | "lines";
  /** The @ menu's kind words: as today, on neither row, or on both in one slot. */
  atKindWords: "keep" | "neither" | "both";
  /** The @ menu's state words beside each mark. */
  atStateWords: "keep" | "cut";
  /** Blank lines at the top of a diff excerpt. */
  blankLine: "keep" | "trim";
  /** New Session's bolt tile before its title. */
  boltTile: "keep" | "cut";
  /** A browser ask's field: "Your answer…", a note for the agent, or none. */
  browserField: "keep" | "note" | "cut";
  /** A browser ask's title. */
  browserTitle: "keep" | "hands";
  /** New Session's Cancel in its foot. */
  cancel: "keep" | "cut";
  /** Caw's loop toggle: in the rail's foot, or in Configure. */
  cawLoop: "rail" | "configure";
  /** The change chip's glyph: circular arrows, or a pen. */
  changeGlyph: "keep" | "edit";
  /** The commit chip's glyph: the code glyph, or a commit's. */
  commitGlyph: "keep" | "commit";
  /** A design pick's title. */
  designPick: "keep" | "decision";
  /** The rail's filter button: Solar's duotone funnel, or its linear cut. */
  filterGlyph: "solid" | "line";
  /** New Session's glyphs beside First prompt and Model. */
  headingGlyphs: "keep" | "cut";
  /** Keep as artifact on a reply's Pick: always, or once it is answered. */
  keepArtifact: "always" | "answered";
  /** A fleet config ask's "loads in" field. */
  loadsIn: "keep" | "cut";
  /** A needs-me card: the waiting command as a note, or its row marked. */
  needsNote: "keep" | "mark-row";
  /** A sign-in ask's "No agent sees a password." */
  passwordLine: "keep" | "cut";
  /** A plan ask's lede. */
  planMode: "keep" | "start";
  /** A web fetch ask's "prompt" field's name. */
  promptKey: "keep" | "asks";
  /** A pull request chip's glyph: its state's ring, or its checks. */
  pullGlyph: "ring" | "checks";
  /** The sound toggle: in the rail's foot, or in Configure. */
  soundToggle: "rail" | "configure";
  /** A diff's Unified and Split switch on a phone. */
  splitPhone: "keep" | "hide";
  /** A needs-you chip's "1 question" note. */
  trayNote: "keep" | "cut";
  /** A delegate chip's width: 120 px, or its title's, up to a cap. */
  trayWidth: "fixed" | "fit";
  /** The top bar's two "+": both, or the brand's alone. */
  twoPlus: "both" | "brand-only";
  /** An unlist table's Last call and Sessions columns. */
  unlistColumns: "keep" | "cut-unlist";
  /** The rail's usage figure: the share used bare, said "used", or what is left. */
  usageFigure: "bare" | "used" | "left";
}

/** Today's look, card by card. */
const TODAY: Readonly<ReviewCalls> = {
  filterGlyph: "solid",
  usageFigure: "bare",
  soundToggle: "rail",
  cawLoop: "rail",
  twoPlus: "both",
  askCawCount: "always",
  boltTile: "keep",
  cancel: "keep",
  headingGlyphs: "keep",
  askOptions: "question",
  needsNote: "keep",
  agentName: "agent",
  atStateWords: "keep",
  atKindWords: "keep",
  trayWidth: "fixed",
  trayNote: "keep",
  pullGlyph: "ring",
  commitGlyph: "keep",
  changeGlyph: "keep",
  askHeadProject: "keep",
  splitPhone: "keep",
  promptKey: "keep",
  blankLine: "keep",
  loadsIn: "keep",
  unlistColumns: "keep",
  planMode: "keep",
  browserTitle: "keep",
  browserField: "keep",
  designPick: "keep",
  passwordLine: "keep",
  keepArtifact: "always",
  answeredKeycap: "keep",
};

/** The look the product draws now, card by card. */
export const reviewCalls: ReviewCalls = $state({ ...TODAY });

/** Draws `pick` for the cards it names, today's look for every other. */
export function drawCalls(pick: Partial<ReviewCalls>): void {
  Object.assign(reviewCalls, TODAY, pick);
}
