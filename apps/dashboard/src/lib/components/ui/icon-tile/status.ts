import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import {
  IconStatusAlert,
  IconStatusCheck,
  IconStatusClose,
  IconStatusInfo,
} from "#lib/icons.js";

/**
 * The kit's one glyph for each status, so no notice, tile or toast picks
 * its own: bare marks, one tone, no circle round them (the owner, pins 99
 * and 112), a check, an exclamation, a close, and the exclamation turned
 * over for info, drawn to Solar's grid at one 2.5 stroke (components/icons
 * Status*), so each reads white on its status's fill at 16px where Solar's
 * 1.5 bold marks came to one device pixel. IconTile draws its tone's glyph when it is
 * given none (a toast's lead among them), and Alert its variant's.
 */
export type Status = "info" | "success" | "warning" | "danger";

export const STATUS_GLYPH: Record<
  Status,
  Component<SVGAttributes<SVGSVGElement>>
> = {
  info: IconStatusInfo,
  success: IconStatusCheck,
  warning: IconStatusAlert,
  danger: IconStatusClose,
};
