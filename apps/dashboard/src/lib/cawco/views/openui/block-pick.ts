/**
 * What a block's Pick hands each of its Options (BlockPick, BlockOption,
 * tsk-599): whether the options take a press, the ones he chose, the place
 * each stands in, and whether any option shows something above its chip.
 */
import { getContext, setContext } from "svelte";

export interface PickHere {
  /** Whether `value` (an option's asked label) is among those he chose. */
  chosen: (value: string) => boolean;
  /** Its options take a press: the question waits on him in a reply that is the newest. */
  readonly live: boolean;
  /** Where an option stands among the Pick's, from 0; -1 for one it doesn't hold. */
  placeOf: (value: string) => number;
  /** Some option shows something above its chip: every option keeps that row. */
  readonly shows: boolean;
}

const PICK = Symbol("block-pick");

export const providePick = (pick: PickHere): void => {
  setContext(PICK, pick);
};

/** The Pick an Option stands in; none for one drawn outside a Pick. */
export const pickHere = (): PickHere | undefined =>
  getContext<PickHere | undefined>(PICK);
