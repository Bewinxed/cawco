/**
 * What a block's Pick hands each of its Options (BlockPick, BlockOption,
 * tsk-599): whether the options take a press, the place each stands in,
 * whether any option shows something above its tile, and its pictures
 * opened large as one set. And what an Option hands the picture it shows
 * (BlockImage, BlockDiagram, BlockPreview): where the picture says how it
 * opens large, which the option's open act runs (OptionShown `open`).
 */
import { getContext, setContext } from "svelte";

export interface PickHere {
  /** Its options take a press: the question waits on him in a reply that is the newest. */
  readonly live: boolean;
  /** Where an option stands among the Pick's, from 0; -1 for one it doesn't hold. */
  placeOf: (value: string) => number;
  /** Some option shows something above its tile: every option keeps that row. */
  readonly shows: boolean;
  /**
   * The Pick's pictures (its options' Images and Diagrams), opened large as
   * one set at option `value`'s, each captioned with its option's name;
   * while the question waits, each with the option's own press beside it.
   */
  view: (value: string) => void;
}

const PICK = Symbol("block-pick");

export const providePick = (pick: PickHere): void => {
  setContext(PICK, pick);
};

/** The Pick an Option stands in; none for one drawn outside a Pick. */
export const pickHere = (): PickHere | undefined =>
  getContext<PickHere | undefined>(PICK);

/** An Option of a Pick, as the picture it shows reads it. */
export interface OptionHere {
  /** The picture says how it opens large; the returned function takes it back. */
  opens: (open: () => void) => () => void;
  /** The option's asked label, as its Pick knows it. */
  readonly value: string;
}

const OPTION = Symbol("block-option");

export const provideOption = (option: OptionHere): void => {
  setContext(OPTION, option);
};

/** The Option a picture stands over; none for one drawn outside a Pick's Option. */
export const optionHere = (): OptionHere | undefined =>
  getContext<OptionHere | undefined>(OPTION);
