/**
 * A surface holds one primary button (DESIGN.md, Colour, focus and type:
 * "one `primary` button per surface, on the act the surface is for"; the
 * decisions ledger, C5). The primary is claimed, never written as a look:
 * `claimPrimary()` gives a branded claim, the only thing that makes a
 * Button draw the coral (`<Button primary={claim}>`), so a primary drawn
 * without one is a type error. Whether a Button holds the claim is decided
 * where it is written: a list whose rows each carry the act hands it to one
 * row, a step-down passes none while the act it yields to stands. The lint
 * rule `house/one-primary` (scripts/lint/design/one-primary.mjs) holds a
 * file's template to one claim held at once per surface.
 */
declare const claimed: unique symbol;

/** A claim on its surface's one primary, made only by {@link claimPrimary}. */
export interface PrimaryClaim {
  readonly [claimed]: true;
}

/** Claims the primary for the act that holds it (`<Button primary={claim}>`). */
export function claimPrimary(): PrimaryClaim {
  return Object.freeze({}) as PrimaryClaim;
}
