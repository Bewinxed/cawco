/**
 * The tasks the plan's card pins under its title (PlanPins): those a task in
 * view waits on whose own row has scrolled away. The graph says which
 * (PlanGraph), the card draws them over its list (PlanLinePane), so what a
 * task waits on is named wherever the list stands and no row of it moves.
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
  lines: PinnedLine[];
  task: PlanTask;
}

/** A pinned task's row, in px: a line of small words and its air. */
export const PIN_ROW = 24;
/** How far under them the list fades in, in px: their lines run over it, whole into the list's own. */
export const PIN_FADE = 12;

export class PlanPinned {
  /** The gutter its lines take, as the list's rows have it. */
  gutter = $state("0px");
  pins = $state.raw<Pin[]>([]);
}

export const [getPlanPinned, setPlanPinned, hasPlanPinned] =
  createContext<PlanPinned>();
