<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /* A box on the lead grid (design.css `lead-grid`), one inset step
     (`space-3`) round its ink on every side: its status glyph's tile in the
     lead column, its title and its line from the text keyline, its action
     after them. The tile and the action span the words' rows, so they
     stand on the title's line, the notice's one axis, and leave the room
     between the title and its line the words' own; its line is trimmed to
     its last baseline (`lead-words`' trim), so the room under it is the
     room over the tile. It is a container (`@container/alert`): its action
     (AlertAction) sits beside the words while the notice is wide enough to
     hold both, and drops under them, in the words' column, once it is
     not. */
  const alertVariants = tv({
    base: "group/alert @container/alert lead-grid lead-inset-space-3 relative w-full rounded-sm text-left type-body [&>:not([data-slot=alert-action],[data-slot=icon-tile])]:col-start-2 [&>[data-slot=icon-tile]]:row-span-2",
    variants: {
      variant: {
        /* Every notice stands one step above the surface it is in (`lift`),
           with the same clean ground and the edge rule's one step as Badge;
           a status notice keeps that ground and the neutral ring and wears
           its status in its ink and its tile (pin 109). */
        default: "text-tx",
        destructive: "lift-ink [--lift-ink:var(--color-danger)]",
        warning: "lift-ink [--lift-ink:var(--color-caution)]",
        success: "lift-ink [--lift-ink:var(--color-success)]",
        info: "lift-ink [--lift-ink:var(--color-live)]",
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
  import { rise } from "#lib/components/ui/elevated/surface-level.svelte.js";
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

  /**
   * One step above its parent surface, as `lift` draws it (its own offset
   * of 1); what stands inside it climbs from that level, so it says its
   * level to its children and stands at it with no offset of its own.
   */
  const level = rise("panel");
</script>

<div
  class={cn("lift", alertVariants({ variant, surface }), className)}
  data-slot="alert"
  role="alert"
  style:--surface-level={level}
  style:--surface-offset={0}
  bind:this={ref}
  {...restProps}
>
  <IconTile icon={icon ?? STATUS_GLYPH[tile.status]} tone={tile.tone} />
  {@render children?.()}
</div>
