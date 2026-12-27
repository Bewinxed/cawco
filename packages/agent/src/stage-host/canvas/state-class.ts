/**
 * The classes a drawing's elements stand in an interaction state by, and
 * who makes its document's rules answer them (pseudo.ts writes each rule's
 * answer). Apart from the rewrite, so a page that puts nothing in a state
 * carries none of it: a build's page loads it with its first play.
 */

/** Dynamic pseudo-classes, `focus` after its longer kin (Storybook's `PSEUDO_STATES`, its visited/link/target left out). */
export const PSEUDO_STATES = [
  "hover",
  "active",
  "focus-visible",
  "focus-within",
  "focus",
] as const;
export type PseudoState = (typeof PSEUDO_STATES)[number];

/** What every class of ours here starts with. */
export const PREFIX = "cawco-";
/** The class an element carries to stand in a state itself (`.cawco-focus`). */
export const stateClass = (state: PseudoState): string => `${PREFIX}${state}`;
/** How each document's rules are made to answer the state classes, by the document. */
const forcing = new WeakMap<Document, () => void>();
/** Document `doc`'s rules answer the state classes once `rewrite` has run. */
export const forceableBy = (doc: Document, rewrite: () => void): void => {
  forcing.set(doc, rewrite);
};
/** Document `doc`'s rules answer {@link stateClass} and {@link allClass} from now on: called before either is put on anything in it. */
export const forceable = (doc: Document): void => forcing.get(doc)?.();
/** The class a frame's body carries to force a state on everything in it. */
export const allClass = (state: PseudoState): string => `${PREFIX}${state}-all`;
