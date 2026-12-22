<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks, each as they drew it. */
  const selectTriggerVariants = tv({
    variants: {
      /** Its height: the input's (DESIGN.md, Inputs and fields: "Select
          trigger: the input's look"), or a control standing in a composer
          shell (the composer's surface brief, Composer: 34px). */
      size: {
        default: "h-control-md",
        composer: "h-control-md",
      },
      /** Sharing a row equally with its siblings, however long its words. */
      measure: { share: "min-w-0 basis-0" },
      /** `edited`: a value the person changed from what it was, in the
          edit's ink (the design graph's clip editor). */
      tone: { strong: "text-tx", edited: "text-accent" },
      look: {
        /** In a view's bar: it shrinks, takes the bar's control corner, and
            clips the name it morphs while its width follows. */
        "in-bar":
          "group-data-bar:min-w-0 group-data-bar:overflow-clip fold-flat group-data-bar:sc-concentric-xs",
        /** A plain field: the small corner, the control's edge, field pads. */
        field: "rounded-sm px-inset py-items",
      },
      /** `end`: its value at its end, before its mark, as a number field
          writes its figure (the design graph's Controls: a select whose
          options are a figure and a unit). Its words' box by its own class:
          a rule asking for the trigger's first child had WebKit test every
          element of the page for being a first child. */
      align: { end: "[&>.mark-text]:flex-1 [&>.mark-text]:text-end" },
      /** A filter chip that is on (`data-on`): the selected pair, no edge,
          its ink held over the placeholder's. */
      chosen: {
        selected:
          "data-on:control-soft data-on:data-placeholder:text-accent data-on:text-accent",
      },
    },
  });

  type SelectTriggerLooks = VariantProps<typeof selectTriggerVariants>;
</script>

<script lang="ts">
  import { Select as SelectPrimitive } from "bits-ui";
  import { triggerAnchor } from "#lib/components/ui/trigger-anchor.js";
  import { IconChevronDown, IconUnfold } from "#lib/icons.js";
  import { cn, type WithoutChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    size = "default",
    mark = "unfold",
    measure,
    tone,
    look,
    chosen,
    align,
    style,
    ...restProps
  }: WithoutChild<SelectPrimitive.TriggerProps> &
    SelectTriggerLooks & {
      /** Its trailing mark: the unfold mark, or a chevron that turns over
        --duration-fast while the list is open (a list that opens one way). */
      mark?: "unfold" | "chevron";
    } = $props();

  const uid = $props.id();
</script>

<SelectPrimitive.Trigger
  class={cn(
    // Its fill, edge and states are the control surface's (theme.css
    // `control`): it opens a list, so it steps under a press and never moves.
    "control hitbox pointer-coarse:hitbox:touch-area rounded-sm",
    "mark-line flex w-fit",
    "items-center justify-between gap-inside whitespace-nowrap",
    "hit-edge-hair",
    "px-inset text-tx",
    "type-body disabled:cursor-not-allowed",
    "data-placeholder:text-tx-2",
    "[&>[data-slot=select-value]]:line-clamp-1",
    "[&>[data-slot=select-value]]:flex",
    "[&>[data-slot=select-value]]:items-center",
    "[&>[data-slot=select-value]]:gap-items",
    "[&_svg:not([class*='size-'])]:size-icon-16",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
    selectTriggerVariants({ size, measure, tone, look, chosen, align }),
    className
  )}
  data-size={size}
  data-slot="select-trigger"
  {...triggerAnchor(uid, style)}
  bind:ref
  {...restProps}
>
  <!-- Its words in an element, so the mark line centres their x-height on
       the unfold mark's (app.css). In a view's bar they clip with an
       ellipsis where the trigger has shrunk below them. -->
  <span
    class={cn(
      "mark-text",
      look === "in-bar" &&
        "relative min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
    )}>{@render children?.()}</span
  >
  {#if mark === "chevron"}
    <IconChevronDown
      class="size-icon-16 text-tx-2 pointer-events-none motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out in-data-[state=open]:rotate-180"
      data-mark="chevron"
    />
  {:else}
    <IconUnfold class="size-icon-16 text-tx-2 pointer-events-none" />
  {/if}
</SelectPrimitive.Trigger>
