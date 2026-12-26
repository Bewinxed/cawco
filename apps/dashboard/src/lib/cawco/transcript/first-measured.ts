/**
 * What the first paint measured before the page was drawn (first-measure.ts,
 * run by the server page's own script), handed to the page as it hydrates
 * what the server drew: each composer's stack, its cards and its foot, by
 * the conversation it writes to. Each hydrating owner takes its part once
 * and starts from it (ComposerStack, DockFoot, the cards' asks, SessionPane),
 * so the page's first render draws what was drawn and its first measure
 * finds the same; a page drawn later, with no server's page under it, finds
 * nothing here and measures for itself. No runes and no imports: the first
 * paint's script is built from this file.
 */
import type { FirstOffset } from "./first-offset";

/** The panel, its track and the tray row, and what they stand over the transcript's foot, px (stack-geometry.ts `footOf`). */
export interface FirstFoot {
  lift: number;
  over: number;
  panel: number;
  rises: number;
  rows: number;
  track: number;
}

/** What an ask's card needs for its height, px (stack-floors.ts `needsOf`). */
interface FirstNeeds {
  answer: number;
  floor: number;
  read: number;
}

/** A card as the first paint stood it: its body's height, its least, where it folds (stack-floors.ts `foldOf`), and an ask's needs. */
export interface FirstCard {
  floor: number;
  fold: number | null;
  height: number;
  needs?: FirstNeeds;
}

/** A composer's stack as the first paint measured it (stack-geometry.ts `readRoom`). */
export interface FirstStack {
  /** How tall a minimized question's bar stands on the pill, px. */
  bar: number;
  base: number;
  /** Its cards, by key (`StackEntry.key`). */
  cards: Record<string, FirstCard>;
  column: number;
  /** Its composer's foot (DockFoot). */
  foot: FirstFoot;
  /** The step kept clear under the column's top, px. */
  gap: number;
  /** The small form's row, px. */
  strip: number;
  width: number;
}

/** What the first paint hands the page, on `window`. */
export interface FirstMeasure {
  /** Each pane's foot, by its conversation: SessionPane's clearance for the composer. */
  feet: Record<string, FirstFoot>;
  /** The page has its composer for `conversation`: the first paint watches it no more. */
  release: (conversation: string) => void;
  /** Each composer's stack, by the conversation it writes to. */
  stacks: Record<string, FirstStack>;
}

declare global {
  interface Window {
    /** What the first paint measured, for the page to start from as it hydrates (first-measure.ts). */
    cawcoFirstMeasure?: FirstMeasure;
    /** The first screen's scroller, until the page takes it (first-offset.ts). */
    cawcoFirstOffset?: FirstOffset;
  }
}

/** Where this device keeps the height the person gave each kind of card (composer-stack.svelte.ts `stackSizes`). */
export const STACK_SIZES_KEY = "cawco-stack-card";
/** Where this device keeps a question card's split (ask-size.svelte.ts). */
export const ASK_SPLIT_KEY = "cawco-ask-card";

const measured = (): FirstMeasure | undefined =>
  typeof window === "undefined" ? undefined : window.cawcoFirstMeasure;

/**
 * The stack of the composer writing to `conversation` as the first paint
 * measured it, once: the first composer to take it starts from it, and the
 * first paint lets it go.
 */
export function takeFirstStack(conversation: string): FirstStack | undefined {
  const first = measured();
  const stack = first?.stacks[conversation];
  if (!first || stack === undefined) {
    return;
  }
  delete first.stacks[conversation];
  first.release(conversation);
  return stack;
}

/** The foot of the pane of `conversation` as the first paint measured it, once. */
export function takeFirstFoot(conversation: string): FirstFoot | undefined {
  const first = measured();
  const foot = first?.feet[conversation];
  if (foot !== undefined && first) {
    delete first.feet[conversation];
  }
  return foot;
}
