<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * Its callers' looks. `box`: `none` for a menu over what it wraps (a
   * row, a pane's head, a tab): the trigger draws no box of its own
   * (`display: contents`), so what it wraps keeps its place in its
   * parent's flex or grid and the right click lands on it.
   */
  const contextMenuTriggerVariants = tv({
    base: "select-none",
    variants: { box: { none: "contents" } },
  });

  type ContextMenuTriggerLooks = VariantProps<
    typeof contextMenuTriggerVariants
  >;
</script>

<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive, mergeProps } from "bits-ui";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    box,
    ...restProps
  }: ContextMenuPrimitive.TriggerProps & ContextMenuTriggerLooks = $props();

  /**
   * A finger or a pen is down on it, the menu it is held toward still shut:
   * `data-holding`, which design.css draws the row pressed by. A scroll takes
   * the touch with a `pointercancel`, as does a drag of ours (side-drag, the
   * tab switcher), and the mark goes with it.
   */
  let down = $state(false);
  const press = (event: PointerEvent) => {
    down =
      event.pointerType !== "mouse" && event.isPrimary && !restProps.disabled;
  };
  const release = () => {
    down = false;
  };
  const hold = $derived(
    mergeProps(restProps, {
      onpointerdown: press,
      onpointerup: release,
      onpointercancel: release,
      onpointerleave: release,
    })
  );
</script>

<ContextMenuPrimitive.Trigger
  class={cn(contextMenuTriggerVariants({ box }), className)}
  data-holding={down ? "" : undefined}
  data-slot="context-menu-trigger"
  bind:ref
  {...hold}
/>
