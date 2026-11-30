import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import {
  IconAlertBold,
  IconErrorBold,
  IconInfoMark,
  IconSuccessBold,
} from "#lib/icons.js";

/**
 * The kit's one glyph for each status, so no notice, tile or toast picks
 * its own: Solar's bare marks in their solid bold cut, one tone, no circle
 * round them (the owner, pins 99 and 112): a check, an exclamation, a
 * close, and the exclamation turned over for info (InfoMark, as Solar ships
 * info only in a circle), one family and one weight. IconTile draws its tone's glyph when it is
 * given none, Alert its variant's, and the toaster each kind's.
 */
export type Status = "info" | "success" | "warning" | "danger";

export const STATUS_GLYPH: Record<
  Status,
  Component<SVGAttributes<SVGSVGElement>>
> = {
  info: IconInfoMark,
  success: IconSuccessBold,
  warning: IconAlertBold,
  danger: IconErrorBold,
};
