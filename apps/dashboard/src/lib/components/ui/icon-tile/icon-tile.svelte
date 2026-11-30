<script lang="ts" module>
  import { tv } from "#lib/utils.js";
  import { STATUS_GLYPH, type Status } from "./status.js";

  /**
   * A tile's ink. A status's tile is filled with the status's solid ink, its
   * glyph white (theme.css `lift-solid`; the owner's pick, 2026-11-30), the
   * ring round it tinted with the ink (`lift-tint`); the accent's draws its
   * glyph and ring in coral on its clean lifted or recessed ground.
   */
  const toneVariants = tv({
    variants: {
      tone: {
        default: "",
        muted: "text-tx-2",
        live: "lift-solid [--lift-ink:var(--color-live)] [--lift-solid:var(--color-live-fill)]",
        accent: "lift-tint [--lift-ink:var(--color-accent)]",
        caution:
          "lift-solid [--lift-ink:var(--color-caution)] [--lift-solid:var(--color-caution-fill)]",
        success:
          "lift-solid [--lift-ink:var(--color-success)] [--lift-solid:var(--color-success-fill)]",
        danger:
          "lift-solid [--lift-ink:var(--color-danger)] [--lift-solid:var(--color-danger-fill)]",
      },
    },
  });

  export type IconTileTone =
    "default" | "muted" | "live" | "accent" | "caution" | "success" | "danger";

  /** The status each status tone says, whose glyph it draws by default. */
  export const TONE_STATUS: Partial<Record<IconTileTone, Status>> = {
    live: "info",
    caution: "warning",
    success: "success",
    danger: "danger",
  };
</script>

<script lang="ts">
  /**
   * The kit's icon tile as a component (index.ts `iconTileVariants`): a
   * square holding a glyph, one step above the surface it stands in
   * (`elevation="lift"`, the default) or one step below it (`recess`), in a
   * status's ink when it says one (`tone`), dashed while `empty`, inverted
   * while `chosen`. A status tone draws the kit's glyph for its status
   * (status.ts) unless it is given a glyph of its own or children.
   */
  import type { Component } from "svelte";
  import type { HTMLAttributes, SVGAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";
  import { iconTileVariants } from "./variants.js";

  let {
    elevation = "lift",
    tone = "default",
    size = "md",
    empty = false,
    chosen = false,
    icon: Icon,
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & {
    /** Inverted: the chosen one of a set. */
    chosen?: boolean;
    /** One step above the surface it stands in, or one below. */
    elevation?: "lift" | "recess";
    /** A dashed outline with no fill: a row that adds the thing. */
    empty?: boolean;
    /** A glyph that says no status, drawn in the tile's ink; a status
        tone draws its own when this is left out. */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    size?: "md" | "lg";
    tone?: IconTileTone;
  } = $props();

  const status = $derived(TONE_STATUS[tone]);
  const Glyph = $derived(
    Icon ?? (children || !status ? undefined : STATUS_GLYPH[status])
  );
</script>

<span
  class={cn(
    iconTileVariants({ elevation, empty, size }),
    toneVariants({ tone }),
    className
  )}
  data-ink={chosen || undefined}
  data-slot="icon-tile"
  {...rest}
>
  {#if Glyph}
    <Glyph aria-hidden="true" />
  {/if}
  {@render children?.()}
</span>
