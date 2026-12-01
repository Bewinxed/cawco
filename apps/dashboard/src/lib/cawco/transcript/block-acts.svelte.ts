/**
 * The acts an inline block's pieces hand up to the block's one glass group
 * (InlineBlock), so every act of a block stands beside it, in the room it
 * keeps at its side, never over what it draws: a Preview's Open in panel
 * stands there beside Keep as artifact (the owner on the preview pick,
 * 2026-12-01: "show this as well on the side"). Outside an inline block a
 * piece draws its own.
 */
import type { Component } from "svelte";
import { createContext, untrack } from "svelte";
import type { SVGAttributes } from "svelte/elements";

/** One act a piece of the block hands up: its symbol, its name and what it does. */
export interface BlockAct {
  icon: Component<SVGAttributes<SVGSVGElement>>;
  label: string;
  run: () => unknown;
}

/** The acts a block's pieces have handed up, in the order they came. */
export class BlockActs {
  list = $state.raw<BlockAct[]>([]);

  /** Hands `act` up; the returned call takes it back. Read untracked, so the effect that hands it up never hears its own write. */
  add(act: BlockAct): () => void {
    this.list = [...untrack(() => this.list), act];
    return () => {
      this.list = untrack(() => this.list).filter((one) => one !== act);
    };
  }
}

const [blockActs, setBlockActs, hasBlockActs] = createContext<BlockActs>();

/** The block's acts, for its own glass group to draw. */
export const provideBlockActs = (): BlockActs => setBlockActs(new BlockActs());

/** The acts of the block a piece stands in, if it stands in one. */
export const blockActsHere = (): BlockActs | undefined =>
  hasBlockActs() ? blockActs() : undefined;
