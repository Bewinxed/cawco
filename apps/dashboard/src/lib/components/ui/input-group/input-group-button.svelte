<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  const inputGroupButtonVariants = tv({
    /* In a bar's search field (InputGroup `look="bar"`, a capsule) it stands
       at the capsule's trailing end: concentric with it on that side, a
       small radius toward the field beside it, as a glass's last item. */
    base: "flex items-center gap-space-2 not-in-data-[look=bar]:rounded-sm in-data-[look=bar]:rounded-s-xs in-data-[look=bar]:rounded-e-pill type-label shadow-none",
    variants: {
      size: {
        xs: "h-space-6 gap-space-1 px-space-2 [&>svg:not([class*='size-'])]:size-icon-sm",
        sm: "",
        "icon-xs": "size-space-6 p-0 has-[>svg]:p-0",
        "icon-sm": "size-space-8 p-0 has-[>svg]:p-0",
      },
    },
    defaultVariants: {
      size: "xs",
    },
  });

  type InputGroupButtonSize = VariantProps<
    typeof inputGroupButtonVariants
  >["size"];
</script>

<script lang="ts">
  import { placeIconCut } from "@cawco/icons/cut";
  import type { ComponentProps } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    type = "button",
    variant = "ghost",
    size = "xs",
    ...restProps
  }: Omit<ComponentProps<typeof Button>, "href" | "size"> & {
    size?: InputGroupButtonSize;
  } = $props();

  // A control inside a field, at every size a small piece: its icons in
  // Solar's linear cut (@cawco/icons/cut), whatever size its Button is.
  placeIconCut(() => "linear");
</script>

<Button
  class={cn(inputGroupButtonVariants({ size }), className)}
  data-size={size}
  {type}
  {variant}
  bind:ref
  {...restProps}
>
  {@render children?.()}
</Button>
