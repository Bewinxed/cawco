/**
 * A decision's or an option's id on a decision page, and a block's Pick's
 * (inline-blocks.ts): lowercase, and never changed, since picks are kept by
 * it. Its own module, so a reader of blocks (the transcript's Markdown)
 * takes it without the decision library.
 */
export const DECISION_ID = /^[a-z0-9][a-z0-9-]{0,62}$/u;
