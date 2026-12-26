<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a path, cut to one
      line from its start (its leaf stays, wrapped in a `<bdi>`) in the mono
      face at the label size. Read out but not drawn
      (`visible: false`) where the dialog's content names itself on screen.
      Its `<bdi>` stays inline: a heading's names are boxed (design.css),
      and a box clips its own end where the title should cut its start. */
  const dialogTitleVariants = tv({
    base: "type-title",
    variants: {
      look: { path: "dir-rtl truncate type-code *:inline" },
      visible: { true: "", false: "sr-only" },
    },
    defaultVariants: { visible: true },
  });

  type DialogTitleLooks = VariantProps<typeof dialogTitleVariants>;
</script>

<script lang="ts">
  import { Dialog as DialogPrimitive } from "bits-ui";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    look,
    visible,
    ...restProps
  }: DialogPrimitive.TitleProps & DialogTitleLooks = $props();
</script>

<DialogPrimitive.Title
  class={cn(dialogTitleVariants({ look, visible }), className)}
  data-slot="dialog-title"
  bind:ref
  {...restProps}
/>
