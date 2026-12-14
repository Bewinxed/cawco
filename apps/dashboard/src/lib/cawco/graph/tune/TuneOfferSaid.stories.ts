/**
 * A value whose edit goes to the agent, beside one Tune writes, in the
 * look "Said under the control": a line under a value the agent edits says so, in the face and at the foot of its handle's popover, and one Keep writes what Tune can and hands the rest to the agent (Component Story Format 3, live components;
 * tune-offers.ts). The rail's open session row is chosen on the real
 * rail, the overlay's real marks on it and the real Controls face beside
 * it (TuneOfferScreen). Its padding is written on This line and goes to
 * the agent at Every use; its corner and its fill go to the agent at both;
 * its text colour is written at both.
 */
import TuneOfferScreen from "./bench/TuneOfferScreen.svelte";

export default {
  title: "Tune/Agent offer: said under the control",
  component: TuneOfferScreen,
  args: { look: "named", opens: "chosen", again: 0 },
  // The rail and the face beside it; the rest of the desk is empty ground.
  parameters: {
    viewport: 1440,
    crop: { selector: '[data-slot="tune-offer"]' },
  },
};

/** The open session's row chosen: its fill goes to the agent, its text colour is written. */
export const Chosen = {};

/** The pointer on its padding handle on This line: written. */
export const PaddingPointed = { args: { opens: "paddingPointed" } };

/** The pointer on its corner handle: the agent makes it. */
export const CornerPointed = { args: { opens: "cornerPointed" } };

/** Its padding handle pressed open on This line: written. */
export const PaddingHandle = { args: { opens: "paddingHandle" } };

/** Its corner handle pressed open: the agent makes it. */
export const CornerHandle = { args: { opens: "cornerHandle" } };

/** Every use: the padding handle pressed open, where the agent makes it. */
export const EveryUseHandle = { args: { opens: "everyUseHandle" } };

/** The corner moved to lg and its handle pressed open again. */
export const CornerMoved = { args: { opens: "cornerMoved" } };

/** Fill, corner and text colour moved, nothing pressed yet. */
export const Waiting = { args: { opens: "waiting" } };

/** Pressed: the fill and the corner handed to the agent. */
export const Sent = { args: { opens: "sent" } };

/** The agent is editing the fill and the corner. */
export const Working = { args: { opens: "working" } };

/** The agent's edits landed and the row reads the new fill and corner. */
export const Checked = { args: { opens: "checked" } };

/** The agent's edits landed and the row still reads the old fill and corner. */
export const Missed = { args: { opens: "missed" } };
