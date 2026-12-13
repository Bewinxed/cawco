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
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    box,
    child: callerChild,
    children,
    onpointerdown,
    onpointermove,
    onpointerup,
    onpointercancel,
    ...restProps
  }: ContextMenuPrimitive.TriggerProps & ContextMenuTriggerLooks = $props();

  /**
   * bits-ui's trigger props with its pointer handlers swapped for the
   * caller's own. Those handlers are bits-ui's touch long press, a second
   * timer (700ms) behind the app's (utils/longpress, 500ms), which opens
   * the menu with no `contextmenu`, at a point the menu's layer never
   * hears, and lets the lift fall through as a tap on the row. A held
   * finger is utils/longpress's alone; a right press, the menu key and
   * the `contextmenu` a long press sends stay bits-ui's.
   */
  const held = (props: Record<string, unknown>): Record<string, unknown> => ({
    ...props,
    onpointerdown,
    onpointermove,
    onpointerup,
    onpointercancel,
  });
</script>

<ContextMenuPrimitive.Trigger
  class={cn(contextMenuTriggerVariants({ box }), className)}
  data-slot="context-menu-trigger"
  bind:ref
  {...restProps}
>
  {#snippet child({ props })}
    {#if callerChild}
      {@render callerChild({ props: held(props) })}
    {:else}
      <div {...held(props)}>{@render children?.()}</div>
    {/if}
  {/snippet}
</ContextMenuPrimitive.Trigger>
