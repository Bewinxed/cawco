/**
 * Identity hue helpers: one of the theme's eight label colours, stable per
 * seed (a project's folder, an account, a Decision rules member). A session
 * is marked by its harness's live mark (ui/agent-mark), not a hue.
 *
 * This file is the one place a hue becomes a colour token
 * (`markColour`, `MARK_INK`, `MARK_TINT`); every mark, face, ring and tile
 * paints through them.
 */
import type { AccountHue } from "@cawco/core/accounts/kinds";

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

/** The ink class a mark of `hue` is drawn in (theme.css `--color-label-*`), written whole so Tailwind finds each. */
export const MARK_INK: Record<MarkHue, string> = {
  orange: "text-label-orange",
  yellow: "text-label-yellow",
  green: "text-label-green",
  cyan: "text-label-cyan",
  blue: "text-label-blue",
  purple: "text-label-purple",
  magenta: "text-label-magenta",
  red: "text-label-red",
};

/** The ground class a surface faintly tinted with `hue` takes (theme.css `--color-label-*-tint`), written whole so Tailwind finds each. */
export const MARK_TINT: Record<MarkHue, string> = {
  orange: "bg-label-orange-tint",
  yellow: "bg-label-yellow-tint",
  green: "bg-label-green-tint",
  cyan: "bg-label-cyan-tint",
  blue: "bg-label-blue-tint",
  purple: "bg-label-purple-tint",
  magenta: "bg-label-magenta-tint",
  red: "bg-label-red-tint",
};

/**
 * A hue the hub stores as a number (1–8: a Decision rules member's, a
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

/**
 * The hue each harness is drawn in, as its live mark is (ui/agent-mark's
 * `ink`: Claude orange, Codex cyan, pi purple, Gemini and Antigravity blue);
 * OpenCode's is the text's own ink.
 */
export const HARNESS_INK = {
  antigravity: markColour("blue"),
  claude: markColour("orange"),
  opencode: "var(--color-tx)",
} as const;
