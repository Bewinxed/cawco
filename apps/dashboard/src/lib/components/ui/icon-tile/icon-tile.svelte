<script lang="ts" module>
  import { tv } from "#lib/utils.js";

  /**
   * A status tile's ink: the glyph in it, the ring round it tinted with it
   * (theme.css `lift-tint`), on its clean lifted or recessed ground.
   */
  const toneVariants = tv({
    variants: {
      tone: {
        default: "",
        muted: "text-tx-2",
        live: "lift-tint [--lift-ink:var(--color-live)]",
        accent: "lift-tint [--lift-ink:var(--color-accent)]",
        caution: "lift-tint [--lift-ink:var(--color-caution)]",
        success: "lift-tint [--lift-ink:var(--color-success)]",
        danger: "lift-tint [--lift-ink:var(--color-danger)]",
      },
    },
  });

  export type IconTileTone =
    "default" | "muted" | "live" | "accent" | "caution" | "success" | "danger";
</script>

<script lang="ts">
  /**
   * The kit's icon tile as a component (index.ts `iconTileVariants`): a
   * square holding a glyph, one step above the surface it stands in
   * (`elevation="lift"`, the default) or one step below it (`recess`), in a
   * status's ink when it says one (`tone`), dashed while `empty`, inverted
   * while `chosen`.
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
    /** Its glyph, drawn in the tile's ink. */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    size?: "sm" | "md" | "lg";
    tone?: IconTileTone;
  } = $props();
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
  {#if Icon}
    <Icon aria-hidden="true" />
  {/if}
  {@render children?.()}
</span>
