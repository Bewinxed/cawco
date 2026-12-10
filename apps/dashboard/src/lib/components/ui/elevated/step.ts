import { tv } from "#lib/utils.js";

/**
 * Where what stands in a piece takes its level from, when the piece paints
 * no ground of its own (theme.css `steps-up`, `steps-down`): a mark laid
 * over a card from outside it, which stands in the card's step (a task
 * card's checkbox, a composer's ask); a bar that hosts a shelf a step under
 * the page, whose tabs stand there too. A piece that paints its ground is
 * Elevated or Well, which step on their own.
 */
export const stepVariants = tv({
  variants: {
    step: { up: "steps-up", down: "steps-down" },
  },
  defaultVariants: { step: "up" },
});
