<script lang="ts" module>
  /** The most of a note's rest that stands under its name, in characters: two lines of it on a phone. */
  const FEW = 90;
  /** The longest last word that is kept whole with what stands after it, in characters: a phone's line has room for both. */
  const HOLDS = 30;
  /** Whether a step has more words than stand under its name. */
  export const foldsRest = ({ rest }: { rest: string }): boolean =>
    rest.length > FEW;
</script>

<script lang="ts">
  /**
   * The words of a step, and the way to more of it: a task or a to-do opens
   * beside the conversation. A note's words are all there is of it: a few of
   * them under its name stand there, more are folded behind the chevron that
   * says so, since agents write them to themselves, and one with no more to
   * say opens nothing.
   */
  import { unbroken } from "@cawco/core/words/unbroken";
  import type { Snippet } from "svelte";
  import type { ClassValue, HTMLAttributes } from "svelte/elements";
  import { IconChevronDown } from "#lib/icons.js";
  import PlanRow from "./PlanRow.svelte";
  import type { PlanTask } from "./plan-line";
  import { getPlanLinked } from "./plan-linked.svelte";
  import { getPlanWays } from "./plan-ways";

  let {
    after,
    before,
    end,
    piece,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "class" | "onclick"> & {
    /** What stands on the name's line past it. */
    after?: Snippet;
    /** The step's mark, before its name. */
    before?: Snippet;
    class?: ClassValue;
    /** What stands on the line of the name's last word. */
    end?: Snippet;
    piece: Pick<PlanTask, "id" | "name" | "record" | "rest">;
  } = $props();

  const linked = getPlanLinked();
  const ways = getPlanWays();
  let whole = $state(false);
  const folds = $derived(foldsRest(piece));
  /** The name up to its last word, and that word, which holds what stands after it on its line. */
  const cut = $derived(piece.name.lastIndexOf(" ") + 1);
  const lead = $derived(piece.name.slice(0, cut));
  const last = $derived(piece.name.slice(cut));
  const opens = $derived(piece.record === "task" || piece.record === "todo");
  const onpress = $derived.by(() => {
    if (opens) {
      return () => ways.step(piece.id);
    }
    return folds
      ? () => {
          whole = !whole;
        }
      : undefined;
  });
</script>

<PlanRow
  {...rest}
  aria-expanded={folds ? whole : undefined}
  data-plan-row={piece.id}
  lit={piece.id === linked.step}
  {onpress}
>
  {@render before?.()}
  <span
    class="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-items"
    data-slot="text"
  >
    <span class="min-w-0 wrap-anywhere"
      >{unbroken(lead)}<span
        class={[last.length <= HOLDS && "whitespace-nowrap"]}
        >{unbroken(last)}{#if folds}<span
            class="ms-inside inline-flex h-lh items-center align-top"
            ><IconChevronDown
              aria-hidden="true"
              class={["size-icon-16 text-tx-2", whole && "rotate-180"]}
            /></span
          >{/if}{@render end?.()}</span
      ></span
    >
    {@render after?.()}
  </span>
</PlanRow>
{#if piece.rest && (whole || !folds)}
  <!-- Words to read, not part of the press: the card folds between their lines (transcript/stack-floors.ts `foldOf`), and they can be selected. -->
  <p
    class={[
      "row-inset m-0 pbe-inside type-meta wrap-anywhere text-tx-2",
      before && "row-past-mark",
    ]}
    data-flip
    data-slot="plan-rest"
  >
    {unbroken(piece.rest)}
  </p>
{/if}
