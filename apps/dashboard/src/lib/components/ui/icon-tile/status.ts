import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import {
  IconStatusDanger,
  IconStatusInfo,
  IconStatusSuccess,
  IconStatusWarning,
} from "#lib/icons.js";

/**
 * The kit's one glyph for each status, so no notice, tile or toast picks
 * its own: Solar's circled bold duotone (a half-ink disc with its mark at
 * full ink), one family and one weight, which reads as one shape inside a
 * tile. IconTile draws its tone's glyph when it is given none, Alert its
 * variant's, and the toaster each kind's.
 */
export type Status = "info" | "success" | "warning" | "danger";

export const STATUS_GLYPH: Record<
  Status,
  Component<SVGAttributes<SVGSVGElement>>
> = {
  info: IconStatusInfo,
  success: IconStatusSuccess,
  warning: IconStatusWarning,
  danger: IconStatusDanger,
};
