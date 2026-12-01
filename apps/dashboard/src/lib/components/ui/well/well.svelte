<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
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
   * - `run`: one part of a run of wells read as one (the reader's turns in
   *   a transcript, turn/Well): the well is drawn under its content
   *   (`::before`), so a part can open without clipping what lands in it.
   *   A later part (`data-grouped`) opens its top, square there; a part
   *   another follows (`data-runs-on`) drops its bottom edge and corners;
   *   the hairline from the part above is `::after`, across the content's
   *   column (`--pad`); a part whose content is away (`data-lifted`) folds
   *   its well away; a chosen part (`data-selected`) lets the selection
   *   pill under it show through.
   *
   * `flush`: what it holds runs to its edge and is clipped there (a picture,
   * a canvas, a list of rows, a diff). `pad`: `line`, one line with the act
   * at its end (a command and its Copy), so the act stands a hair in;
   * `tile`, a well inside a tile (the stat tile's), a half step in.
   *
   * Written on an element the caller must keep as its own (an `svg`, an
   * `img`, a bits-ui part, a node made in script), the recipe is
   * `wellVariants`.
   */
  export const wellVariants = tv({
    base: "min-w-0 rounded-sm",
    variants: {
      look: {
        well: "recess p-space-3",
        code: "code-well m-0 p-space-3 type-code text-tx",
        lane: "recess rounded-lg p-space-1",
        bar: "recess rounded-lg px-space-3 py-space-2",
        run: [
          "relative isolate data-grouped:rounded-ss-none data-grouped:rounded-se-none data-runs-on:rounded-ee-none data-runs-on:rounded-es-none",
          "data-selected:before:bg-transparent",
          "before:absolute before:inset-0 before:-z-1 before:rounded-sm before:recess motion-safe:before:transition-well-surface theme-flip:before:transition-none data-grouped:before:edge-open-top data-grouped:before:rounded-ss-none data-grouped:before:rounded-se-none data-runs-on:before:edge-open-bottom data-runs-on:before:rounded-ee-none data-runs-on:before:rounded-es-none data-lifted:before:opacity-0",
          "after:absolute after:inset-x-(--pad) after:-inset-bs-px after:h-px after:bg-ui after:opacity-0 motion-safe:after:transition-[opacity] motion-safe:after:duration-(--duration-slow) motion-safe:after:ease-out theme-flip:after:transition-none not-data-lifted:data-grouped:after:opacity-100 data-lifted:after:opacity-0",
        ],
      },
      pad: {
        line: "py-space-1 ps-space-3 pe-space-1",
        tile: "p-space-2",
      },
      flush: { true: "overflow-clip p-0" },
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
