/**
 * The tasks the plan's card pins under its title (PlanPins): those scrolled
 * away that a task further down waits on, whose lines run on past, and last
 * the one whose rows come next in the list, so what stands under a name is
 * always its own. The
 * graph says which (PlanGraph), the card draws them over its list
 * (PlanLinePane), so what a task waits on is named wherever the list stands
 * and no row of it moves.
 */
import { createContext } from "svelte";
import type { PlanTask } from "./plan-line";

/** One line that starts at a pinned task: its lane, the strand it wears, where it leaves the mark, and whether it keeps its colour. */
export interface PinnedLine {
  at: number;
  lane: number;
  lit: boolean;
  of: string;
  strand: number;
}
export interface Pin {
  /** The rows under the pinned names are this task's. */
  heads: boolean;
  lines: PinnedLine[];
  task: PlanTask;
}

/** A pinned task's row, in px: a line of small words and its air (PlanPins `h-5`). */
export const PIN_ROW = 20;
/** How far under the card's top they start, in px: where the first row's words start at the list's top (PlanPins `top-14`). */
export const PIN_TOP = 56;
/** How far under them the list fades in, in px: their lines run over it, whole into the list's own. */
export const PIN_FADE = 8;

export class PlanPinned {
  /** The gutter its lines take, as the list's rows have it. */
  gutter = $state("0px");
  pins = $state.raw<Pin[]>([]);
}

export const [getPlanPinned, setPlanPinned, hasPlanPinned] =
  createContext<PlanPinned>();
