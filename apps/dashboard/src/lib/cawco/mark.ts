/**
 * Identity mark helpers — maps a session to its CawCo item mark: an
 * identity HUE (one of the theme's eight label colours, stable per
 * project/path) carrying a per-session SPRITE. Mirrors the marks in
 * mocks/v2-fleet.html (the lead column of every board row).
 *
 * This file is the one place a hue becomes a colour token
 * (`markColour`, `markTint`); every mark, face, ring and tile
 * paints through them (house/mark-colour, scripts/lint/design/mark-colour.mjs).
 */
import type { AccountHue } from "@cawco/core/accounts/kinds";
import type { Component } from "svelte";
import {
  IconBolt,
  IconBook,
  IconBox,
  IconFire,
  IconGhost,
  IconGlobe,
  IconLab,
  IconLeaf,
  IconPalette,
  IconPlanet,
  IconRocket,
  IconSparkles,
} from "#lib/icons.js";

/**
 * The eight identity hues, in the order the hub numbers them (1–8): the
 * order the old numbered marks carried onto the labels
 * (scripts/codemods/flexoki-roles.ts), with red the eighth.
 */
const MARK_HUES = [
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "purple",
  "magenta",
  "red",
] as const;

/** An identity hue: one of theme.css's `--color-label-*` roles. */
export type MarkHue = (typeof MARK_HUES)[number];

/** The colour a mark of `hue` paints in. */
export const markColour = (hue: MarkHue): string => `var(--color-label-${hue})`;

/** A surface faintly tinted with `hue` (theme.css `--color-label-*-tint`). */
export const markTint = (hue: MarkHue): string =>
  `var(--color-label-${hue}-tint)`;

/**
 * A hue the hub stores as a number (1–8: a Who decides member's, a
 * configure section's `mark-N`) as the label it names; any other number
 * wraps onto the eight.
 */
export const markOfNumber = (n: number): MarkHue =>
  MARK_HUES[(((Math.trunc(n) - 1) % 8) + 8) % 8];

/** An account's stored hue as the label it paints in. */
const ACCOUNT_LABEL: Record<AccountHue, MarkHue> = {
  orange: "orange",
  amber: "yellow",
  green: "green",
  cyan: "cyan",
  blue: "blue",
  violet: "purple",
  rose: "magenta",
};

/** The identity hue an account of stored hue `hue` is drawn in. */
export const accountMark = (hue: AccountHue): MarkHue => ACCOUNT_LABEL[hue];

/**
 * A curated set of Solar bold-duotone identity sprites. Enough distinct faces
 * that a mark is told apart by SHAPE, not only by hue (which repeats every 8) —
 * this is what stops nine sessions reading as the same hexagon in nine colours.
 */
const SESSION_SPRITES: Component[] = [
  IconGhost,
  IconRocket,
  IconBox,
  IconGlobe,
  IconBook,
  IconLab,
  IconBolt,
  IconLeaf,
  IconPlanet,
  IconFire,
  IconPalette,
  IconSparkles,
];

/**
 * A stable Solar duotone sprite for a session, keyed to the same seed as the hue
 * but on a different mixing constant so shape and colour vary independently — a
 * session's mark is a unique (sprite × hue) pair, not just a recoloured square.
 */
export function sessionSprite(seed: string | null | undefined): Component {
  const s = seed ?? "";
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    // biome-ignore lint/suspicious/noBitwiseOperators: `| 0` truncates to a 32-bit int, matching the hash's C-style overflow
    h = (h * 37 + s.charCodeAt(i)) | 0;
  }
  return SESSION_SPRITES[Math.abs(h) % SESSION_SPRITES.length];
}

/** A stable identity hue from any seed string (project path, machine id). */
export function markHue(seed: string | null | undefined): MarkHue {
  const s = seed ?? "";
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    // biome-ignore lint/suspicious/noBitwiseOperators: `| 0` truncates to a 32-bit int, matching the hash's C-style overflow
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return markOfNumber((Math.abs(h) % 8) + 1);
}
