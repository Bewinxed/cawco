/**
 * The looks on CawCo's parts page only the owner can choose, each option
 * a real state of the real component, light beside dark (calls-part.svelte),
 * one story to an option, put to him on one decision page. Once he picks,
 * the option kept is built and these stories go.
 */
import CallsPart from "./calls-part.svelte";

export default {
  title: "Parts/Calls",
  component: CallsPart,
};

/** My turns marked with the kit's person mark, an agent mark's size, in the accent's ink. */
export const YouPersonMark = { args: { look: "you-person" } };

/** My turns marked by my name alone. */
export const YouNameAlone = { args: { look: "you-name" } };

/** Inline chips: a machine's presence as its glyph, a task's and a step's stage in words. */
export const ChipsMachineGlyph = { args: { look: "chips-machines" } };

/** Inline chips: every state as its glyph, its words said to a screen reader. */
export const ChipsEveryGlyph = { args: { look: "chips-all" } };

/** A Pick in a reply on a phone, its acts in the room it keeps beside it. */
export const PickActsBeside = { args: { look: "pick-room" } };

/** A Pick in a reply on a phone, its acts on a row of their own above it. */
export const PickActsAbove = { args: { look: "pick-row" } };

/** A ledger's rows parted by a rule. */
export const RowsRuled = { args: { look: "rows-ruled" } };

/** A ledger's rows parted by a gap. */
export const RowsParted = { args: { look: "rows-parted" } };
