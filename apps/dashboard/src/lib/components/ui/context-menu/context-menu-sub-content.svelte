<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a least width over the kit's; or a card of its
      own (a width and its padding); its edge and shadow are its level's. */
  const contextMenuSubContentVariants = tv({
    variants: {
      min: { standard: "min-w-52" },
      width: { wide: "w-64" },
      pad: { card: "p-inset" },
    },
  });

  type ContextMenuSubContentLooks = VariantProps<
    typeof contextMenuSubContentVariants
  >;
</script>

<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import FloatingBody from "#lib/components/ui/floating-body.svelte";
  import { submenuSurface } from "#lib/components/ui/menu-surface.svelte.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    min,
    width,
    pad,
    children,
    /* Off: see popover-content.svelte. */
    preventOverflowTextSelection = false,
    ...restProps
  }: Omit<ContextMenuPrimitive.SubContentStaticProps, "child"> &
    ContextMenuSubContentLooks & {} = $props();

  const surface = submenuSurface(() => ref);
</script>

<!-- In the top layer, where it opens, as every kit floating surface is: inside its
     menu it was cut by the menu's scroll box (and a hanging menu's clip) and
     placed in the menu's coordinates. -->
<ContextMenuPrimitive.SubContentStatic
  {preventOverflowTextSelection}
  class={cn(
    floatingSurface({ inset: "rows" }),
    "relative isolate min-w-32 origin-(--kit-origin) overflow-y-auto fold-flat overflow-x-hidden",
    contextMenuSubContentVariants({ min, width, pad }),
    className
  )}
  data-slot="context-menu-sub-content"
  bind:ref
  {...restProps}
>
  {#snippet child(snippet)}
    <FloatingBody {children} mounted {snippet} wrapper={surface.layer} />
  {/snippet}
</ContextMenuPrimitive.SubContentStatic>
