<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a width of its own (`regular` as the menu's own
      `regular`, so a submenu and the menu holding the same entries stand
      equally wide), or a least width over the kit's. */
  const dropdownMenuSubContentVariants = tv({
    variants: {
      width: { regular: "w-52", wide: "w-72" },
      min: { compact: "min-w-40" },
    },
  });

  type DropdownMenuSubContentLooks = VariantProps<
    typeof dropdownMenuSubContentVariants
  >;
</script>

<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import FloatingBody from "#lib/components/ui/floating-body.svelte";
  import { submenuSurface } from "#lib/components/ui/menu-surface.svelte.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    width,
    min,
    children,
    /* Off: see popover-content.svelte. */
    preventOverflowTextSelection = false,
    ...restProps
  }: Omit<DropdownMenuPrimitive.SubContentStaticProps, "child"> &
    DropdownMenuSubContentLooks & {} = $props();

  const surface = submenuSurface(() => ref);
</script>

<!-- In the top layer, where it opens, as every kit floating surface is: inside its
     menu it was cut by the menu's scroll box and placed in the menu's
     coordinates. -->
<DropdownMenuPrimitive.SubContentStatic
  {preventOverflowTextSelection}
  class={cn(
    floatingSurface({ inset: "rows" }),
    "relative isolate w-auto min-w-36 origin-(--kit-origin) overflow-y-auto fold-flat overflow-x-hidden",
    dropdownMenuSubContentVariants({ width, min }),
    className
  )}
  data-slot="dropdown-menu-sub-content"
  bind:ref
  {...restProps}
>
  {#snippet child(snippet)}
    <FloatingBody {children} mounted {snippet} wrapper={surface.layer} />
  {/snippet}
</DropdownMenuPrimitive.SubContentStatic>
