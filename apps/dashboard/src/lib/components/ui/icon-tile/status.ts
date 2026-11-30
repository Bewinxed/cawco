import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import { IconAlert, IconError, IconInfoMark, IconSuccess } from "#lib/icons.js";

/**
 * The kit's one glyph for each status, so no notice, tile or toast picks
 * its own: Solar's bare bold duotone marks, no circle round them (the
 * owner, pin 99): a check, an exclamation, a close, and the exclamation
 * turned over for info (InfoMark, as Solar ships info only in a circle),
 * one family and one weight. IconTile draws its tone's glyph when it is
 * given none, Alert its variant's, and the toaster each kind's.
 */
export type Status = "info" | "success" | "warning" | "danger";

export const STATUS_GLYPH: Record<
  Status,
  Component<SVGAttributes<SVGSVGElement>>
> = {
  info: IconInfoMark,
  success: IconSuccess,
  warning: IconAlert,
  danger: IconError,
};
