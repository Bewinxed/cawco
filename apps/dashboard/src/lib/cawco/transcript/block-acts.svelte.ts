/**
 * The acts an inline block's pieces hand up to the block's one glass group
 * (InlineBlock), so every act of a block stands beside it, in the room it
 * keeps at its side, never over what it draws: a Preview's Open in panel
 * stands there beside Keep as artifact (the owner on the preview pick,
 * 2026-12-01: "show this as well on the side"). Outside an inline block a
 * piece draws its own.
 */
import type { Component } from "svelte";
import { createContext } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import { SvelteSet } from "svelte/reactivity";

/** One act a piece of the block hands up: its symbol, its name and what it does. */
export interface BlockAct {
  icon: Component<SVGAttributes<SVGSVGElement>>;
  label: string;
  /** The artifact it opens, whose stage starts waking as the person comes to it (openers.ts). */
  opens?: string | undefined;
  run: () => unknown;
}

/** The acts a block's pieces have handed up, in the order they came. */
export class BlockActs {
  readonly list = new SvelteSet<BlockAct>();

  /** Hands `act` up; the returned call takes it, and it alone, back. */
  add(act: BlockAct): () => void {
    this.list.add(act);
    return () => {
      this.list.delete(act);
    };
  }
}

const [blockActs, setBlockActs, hasBlockActs] = createContext<BlockActs>();

/** The block's acts, for its own glass group to draw. */
export const provideBlockActs = (): BlockActs => setBlockActs(new BlockActs());

/** The acts of the block a piece stands in, if it stands in one. */
export const blockActsHere = (): BlockActs | undefined =>
  hasBlockActs() ? blockActs() : undefined;
