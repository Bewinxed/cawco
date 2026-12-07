/**
 * The kit's OptionReply (Component Story Format 3, live components) in a
 * frame of its own (option-reply-frame): two tiles, and under them the
 * reply row, Other and Wrong direction as chips of their own. The meta's
 * args are every story's; a story's own args are what it changes.
 */
import OptionReplyFrame from "./option-reply-frame.svelte";

export default {
  title: "Kit/Option reply row",
  component: OptionReplyFrame,
  args: {
    label: "What should happen to the 41 invoices?",
    options: [
      {
        name: "Hold them",
        next: "Everything else moves now; you check the 41 by hand.",
      },
      {
        name: "Resend them",
        next: "Finishes today; a customer may be charged twice.",
      },
    ],
  },
};

/** Waiting for an answer: the reply row under the tiles. */
export const Unanswered = {};

/** Wrong direction pressed: its chip stands chosen while its field is open. */
export const WrongDirection = { args: { value: "Wrong direction" } };
