<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * Words renamed or edited where they stand, at rest: a button that reads
   * as the words it holds, filled under the pointer and the press, that
   * turns into the kit's Input of the same look when pressed (the caller
   * swaps it). Each look matches the Input look it becomes (ui/input
   * `look`), so the words hold still across the swap.
   *
   * - `heading`: a heading's words (a project's name in its page head): the
   *   heading's own type, size and ink, a hairline box as tall as its line,
   *   ending in an ellipsis.
   * - `title`: a pane's title (a task's), balanced over its lines, its box
   *   pulled out by its own inset so its words stand on the column.
   * - `cell`: a value in a list of keys and values (a task's own fields), the
   *   cell field's inset, wrapping anywhere.
   * - `todo`: a to-do's words in its list.
   */
  export const editTriggerVariants = tv({
    base: "select-none press-tint focus-inset cursor-text text-start text-tx transition-[background-color] duration-(--duration-fast) ease-out hover:enabled:bg-ui",
    variants: {
      look: {
        heading:
          "block max-w-full overflow-hidden rounded-xs border border-transparent px-space-1 text-ellipsis text-inherit font-inherit",
        title:
          "block w-[calc(100%+var(--spacing-space-1)*2)] -mx-space-1 rounded-sm p-space-1 type-title text-balance",
        cell: "min-w-0 flex-auto rounded-sm px-space-2 py-space-1 type-body wrap-anywhere",
        /* A to-do's words beside its checkbox: a done one muted and struck
           through (`data-done`), with what it became after it. */
        todo: "flex min-w-0 flex-auto items-baseline gap-space-2 rounded-xs p-space-1 type-body data-done:text-tx-2 data-done:line-through data-done:decoration-ui-2",
      },
    },
    defaultVariants: { look: "cell" },
  });

  export type EditTriggerLook = VariantProps<
    typeof editTriggerVariants
  >["look"];
</script>

<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    look = "cell",
    children,
    ...restProps
  }: WithElementRef<HTMLButtonAttributes> & {
    look?: EditTriggerLook;
  } = $props();
</script>

<button
  bind:this={ref}
  class={cn(editTriggerVariants({ look }), className)}
  data-slot="edit-trigger"
  type="button"
  {...restProps}>{@render children?.()}</button
>
