<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /* A mark box (design.css `mark-box`) laid out as a grid: its glyph in the
     first column, spanning the title and its line and standing on the
     title's first line; the room round its words, and between them and the
     glyph and the action, the box's own. */
  const alertVariants = tv({
    base: "group/alert mark-box mark-py-space-3 relative grid w-full grid-cols-[1fr] gap-y-space-1 rounded-sm text-left type-body has-[>svg]:grid-cols-[auto_1fr] has-[>[data-slot=icon-tile]]:grid-cols-[auto_1fr] [&>:not(svg,[data-slot=alert-action],[data-slot=icon-tile])]:col-start-[-2] [&>svg]:row-span-2 [&>svg]:text-current [&>[data-slot=icon-tile]]:row-span-2 [&>[data-slot=icon-tile]]:-my-0.5",
    variants: {
      variant: {
        /* Every notice stands one step above the surface it is in (`lift`),
           with the same clean ground, ring, night rim and tight shadow as
           Badge; a status notice keeps that ground and wears its own ink
           and a subtle tinted ring (`lift-tint`). */
        default: "text-tx",
        destructive: "lift-tint [--lift-ink:var(--color-danger)]",
        warning: "lift-tint [--lift-ink:var(--color-caution)]",
        success: "lift-tint [--lift-ink:var(--color-success)]",
        info: "lift-tint [--lift-ink:var(--color-live)]",
      },
      /** A notice on a card: the card's corner, sharing the lifted surface. */
      surface: {
        card: "rounded-lg",
      },
      /** A one-line notice beside its action (DESIGN.md, Alert: "a compact
          tinted row"): its words centred on the action, not hung from the
          row's top. */
      layout: { row: "items-center" },
    },
    defaultVariants: {
      variant: "default",
    },
  });

  type AlertVariant = VariantProps<typeof alertVariants>["variant"];
  type AlertSurface = VariantProps<typeof alertVariants>["surface"];
  type AlertLayout = VariantProps<typeof alertVariants>["layout"];
</script>

<script lang="ts">
  import type { Component } from "svelte";
  import type { HTMLAttributes, SVGAttributes } from "svelte/elements";
  import { rise } from "#lib/components/ui/elevated/surface-level.svelte.js";
  import {
    IconTile,
    type IconTileTone,
  } from "#lib/components/ui/icon-tile/index.js";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    variant = "default",
    surface,
    layout,
    icon,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    variant?: AlertVariant;
    surface?: AlertSurface;
    layout?: AlertLayout;
    /**
     * Its glyph, in an icon tile one step above the notice (`IconTile`),
     * in the notice's own ink.
     */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
  } = $props();

  /** The tile's ink by the notice's tint. */
  const TILE_TONE: Record<NonNullable<AlertVariant>, IconTileTone> = {
    default: "default",
    destructive: "danger",
    warning: "caution",
    success: "success",
    info: "live",
  };

  /**
   * One step above its parent surface, as `lift` draws it (its own offset
   * of 1); what stands inside it climbs from that level, so it says its
   * level to its children and stands at it with no offset of its own.
   */
  const level = rise("panel");
</script>

<div
  class={cn("lift", alertVariants({ variant, surface, layout }), className)}
  data-slot="alert"
  role="alert"
  style:--surface-level={level}
  style:--surface-offset={0}
  bind:this={ref}
  {...restProps}
>
  {#if icon}
    <IconTile {icon} size="sm" tone={TILE_TONE[variant ?? "default"]} />
  {/if}
  {@render children?.()}
</div>
