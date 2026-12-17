<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /* A box on the lead grid (design.css `lead-grid`), one inset step
     (`inset`) round its ink on every side: its status glyph's tile in the
     lead column, its title and its line from the text keyline, each its
     own run of words (`lead-words`), and its action under them at its
     bottom right (AlertAction). The tile spans the words' rows, so it
     stands on the title's line, the notice's one axis, and leaves the room
     between the title and its line the words' own: its top on the title's
     cap top whether a line follows it or not, the notice's head
     (`lead-hang`, pin 27). */
  const alertVariants = tv({
    base: "motion-safe:not-in-data-[slot=skeleton-of]:animate-fade-in motion-safe:anim-dur-fast group/alert steps-in lead-grid lead-hang lead-inset-inset relative w-full rounded-sm text-left type-body [&>:not([data-slot=alert-action],[data-slot=icon-tile])]:col-start-2 [&>[data-slot=icon-tile]]:row-span-2",
    variants: {
      variant: {
        /* Every notice stands one step above the surface it is in (`lift`),
           with the same clean ground and the edge rule's one step as Badge;
           a status notice keeps that ground and the neutral ring and wears
           its status in its ink and its tile (pin 109). */
        default: "text-tx",
        destructive: "lift-ink ink-danger",
        warning: "lift-ink ink-caution",
        success: "lift-ink ink-success",
        info: "lift-ink ink-live",
      },
      /** A notice on a card: the card's corner, sharing the lifted surface. */
      surface: {
        card: "rounded-lg",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  });

  type AlertVariant = VariantProps<typeof alertVariants>["variant"];
  type AlertSurface = VariantProps<typeof alertVariants>["surface"];
</script>

<script lang="ts">
  import type { Component } from "svelte";
  import type { HTMLAttributes, SVGAttributes } from "svelte/elements";
  import {
    IconTile,
    type IconTileTone,
  } from "#lib/components/ui/icon-tile/index.js";
  import {
    STATUS_GLYPH,
    type Status,
  } from "#lib/components/ui/icon-tile/status.js";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    variant = "default",
    surface,
    icon,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    variant?: AlertVariant;
    surface?: AlertSurface;
    /**
     * A glyph that says no status (a shield for a permission mode, a cloud
     * for a sync), in place of its variant's status glyph.
     */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
  } = $props();

  /**
   * Its tile by its tint: the tile's ink, and the kit's status glyph
   * (icon-tile status.ts) for what the notice says, a note's the info one.
   */
  const TILE: Record<
    NonNullable<AlertVariant>,
    { tone: IconTileTone; status: Status }
  > = {
    default: { tone: "default", status: "info" },
    destructive: { tone: "danger", status: "danger" },
    warning: { tone: "caution", status: "warning" },
    success: { tone: "success", status: "success" },
    info: { tone: "live", status: "info" },
  };
  const tile = $derived(TILE[variant ?? "default"]);
</script>

<div
  class={cn("lift", alertVariants({ variant, surface }), className)}
  data-slot="alert"
  data-words
  role="alert"
  bind:this={ref}
  {...restProps}
>
  <IconTile icon={icon ?? STATUS_GLYPH[tile.status]} tone={tile.tone} />
  {@render children?.()}
</div>
