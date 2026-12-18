/**
 * The kit's surfaces (Elevated) in a frame of their own (elevated-frame):
 * every card, panel, float, sheet, note and run a feature shows, each holding
 * what the product puts in it. Component Story Format 3, live components.
 */
import ElevatedFrame from "./elevated-frame.svelte";

export default {
  title: "Kit/Surface",
  component: ElevatedFrame,
};

/** A card in the page's flow, one step above it. */
export const Panel = { args: { look: "panel" } };

/** An opened form set into its section's card, its corner the small one. */
export const Inset = { args: { look: "inset" } };

/** A card of rows that run to its edge. */
export const Ledger = { args: { look: "ledger" } };

/** A card pressed whole. */
export const Pressed = { args: { look: "press" } };

/** A reply's Preview frame round what it shows. */
export const Preview = { args: { look: "preview" } };

/** A card standing on a panel's top edge, one shape with it: the composer's pill under a card grown out of it. */
export const Joined = { args: { look: "joined" } };

/** A float over the page: a menu's card. */
export const Float = { args: { look: "float" } };

/** A sheet on the screen's foot. */
export const Sheet = { args: { look: "sheet" } };

/** A line floating over the transcript. */
export const Note = { args: { look: "note" } };

/** A run of parts read as one surface, a step above the page: the reader's turns. */
export const Run = { args: { look: "run" } };
