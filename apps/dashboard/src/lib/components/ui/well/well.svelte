<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * One step down (theme.css `recess`): a well cut into the surface it
   * stands in, read off the ladder, so it is flat where it lands on a
   * surface's own ground and sunk only below the page.
   *
   * - `well`: what it holds stands a step in from its edge (a fault's
   *   command, the address a tray secures, a task's waits).
   * - `code`: lines of code or of a command's output, in the house code
   *   theme on the well's own step (theme.css `code-well`).
   * - `lane`: a column of cards on a board, each card a step in.
   * - `bar`: a strip of facts and the acts on them, along a board's head.
   *
   * `flush`: what it holds runs to its edge and is clipped there (a picture,
   * a canvas, a list of rows, a diff). `pad`: `line`, one line with the act
   * at its end (a command and its Copy), so the act stands a notch in.
   *
   * Written on an element the caller must keep as its own (an `svg`, an
   * `img`, a bits-ui part, a node made in script), the recipe is
   * `wellVariants`.
   */
  export const wellVariants = tv({
    base: "min-w-0 rounded-sm",
    variants: {
      look: {
        well: "recess p-inset",
        code: "code-well m-0 p-inset type-code text-tx",
        lane: "recess rounded-lg p-inset",
        bar: "recess rounded-lg px-inset py-items",
      },
      pad: {
        line: "py-inside ps-inset pe-inside",
      },
      flush: { true: "overflow-clip fold-flat p-0" },
    },
    defaultVariants: { look: "well" },
  });

  export type WellLooks = VariantProps<typeof wellVariants>;

  /** The elements a well is written as. */
  export type WellElement =
    "div" | "section" | "figure" | "ul" | "p" | "pre" | "code" | "span";
</script>

<script lang="ts">
  /**
   * A well (theme.css `recess`, `code-well`): a step down from the surface
   * it is cut into.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    as = "div",
    look = "well",
    pad,
    flush = false,
    class: className,
    children,
    ...rest
  }: WithElementRef<HTMLAttributes<HTMLElement>> &
    WellLooks & {
      /** The element it is written as; a `div` unless the content asks for another (`pre` for code). */
      as?: WellElement;
      children?: Snippet;
    } = $props();
</script>

<svelte:element
  this={as}
  bind:this={ref}
  data-slot="well"
  class={cn(wellVariants({ look, pad, flush }), className)}
  {...rest}>{@render children?.()}</svelte:element
>
