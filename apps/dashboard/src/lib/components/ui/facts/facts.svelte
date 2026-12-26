<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * Facts about one thing, side by side: each fact its own element, set
   * apart by the rhythm's `items` and never by a mark between them
   * (DESIGN.md, Words; house/no-separator-glyph refuses the mark). The gap
   * is three word spaces of the meta role and more, so two facts never read
   * as one phrase. A fact is a flex item, so a run of text between two
   * elements is a fact of its own too.
   *
   * Its layout is a flex run, which a mark line's trim never reaches (CSS
   * Inline 3; design.css, The mark line): it trims its own facts, each a
   * block once it is a flex item (`mark-line` on itself), and its root says
   * `data-box`, so set as a mark line's child it is centred as a box and
   * never takes the line's padding over its whole line.
   */
  export const factsVariants = tv({
    base: "mark-line inline-flex min-w-0 items-baseline gap-x-items",
    variants: {
      /**
       * `quiet`: the meta role in the quieter ink, for what is said about
       * a thing beside its name. `inherit`: the type and ink of where it
       * stands, for facts that are the line itself.
       */
      tone: {
        quiet: "type-meta text-tx-2",
        inherit: "",
      },
      /**
       * `wrap`: a fact that does not fit starts the next line whole, and
       * one longer than the line breaks inside itself.
       * `one`: the facts hold one line, each giving way to an ellipsis
       * as room runs short.
       * `run`: the facts read on as one line, cut once at its end with an
       * ellipsis, so what stands first is what is read where room is short.
       * For `facts` alone: inline, they have no gap, and each after the
       * first is set apart by its own margin.
       */
      line: {
        wrap: "flex-wrap *:min-w-0 *:wrap-break-word",
        one: "max-w-full flex-nowrap overflow-clip *:min-w-0 *:overflow-clip *:text-ellipsis *:whitespace-nowrap",
        run: "inline-block max-w-full overflow-x-clip text-ellipsis whitespace-nowrap *:inline",
      },
      /** Its figures in tabular widths (DESIGN.md, The Tabular Figure Rule). */
      figures: { tabular: "num" },
    },
    defaultVariants: { tone: "quiet", line: "wrap" },
  });

  /** One fact as text: a missing one (nothing, `false`, "") is left out. */
  export type Fact = string | number | false | null | undefined;
  type FactsLooks = VariantProps<typeof factsVariants>;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    facts = [],
    tone,
    line,
    figures,
    as = "span",
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLElement> &
    FactsLooks & {
      /** Facts that are plain text, in order, each drawn as its own element. */
      facts?: readonly Fact[];
      /** Its element: a span inside a line, a paragraph or a block of its own. */
      as?: "span" | "p" | "div";
      /** Facts written as elements (a figure, a link, a status word), after `facts`: each child is one fact. */
      children?: Snippet;
    } = $props();

  const shown = $derived(
    facts.filter(
      (fact): fact is string | number =>
        fact !== null && fact !== undefined && fact !== false && fact !== ""
    )
  );
</script>

<svelte:element
  this={as}
  data-slot="facts"
  data-box
  class={cn(factsVariants({ tone, line, figures }), className)}
  {...rest}
>
  {#each shown as fact, index (index)}
    <span
      data-slot="fact"
      class={line === "run" && index > 0 ? "ms-items" : undefined}>{fact}</span
    >
  {/each}
  {@render children?.()}
</svelte:element>
