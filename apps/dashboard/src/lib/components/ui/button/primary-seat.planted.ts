/**
 * The one-primary type's planted mistakes (the decisions ledger, C5), which
 * the type check must refuse: each `@ts-expect-error` fails the check the
 * day the type lets its line through. Imported by nothing.
 */
import type { ButtonProps } from "./button.svelte";
import type { PrimaryClaim } from "./primary-seat.svelte.js";

// @ts-expect-error A primary is claimed, never written as a variant.
export const plantedVariant: ButtonProps = { variant: "primary" };

// @ts-expect-error A claim is made only by claimPrimary().
export const plantedClaim: PrimaryClaim = { yields: false };
