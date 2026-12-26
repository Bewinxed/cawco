<script lang="ts">
  /** What a plan's line says beside its name, or under it, as its host's `class` places it: how many of its to-dos are done, and that it can start now. Nothing where it has neither to say. */
  import { planWords } from "@cawco/core/words/plan";

  let {
    canStart = false,
    class: className,
    done = 0,
    total = 0,
  }: {
    /** It is not started and waits on nothing, in a plan where others wait. */
    canStart?: boolean;
    class?: string;
    /** Its to-dos done, of `total`; none, and it counts none. */
    done?: number;
    total?: number;
  } = $props();
</script>

{#if total > 0 || canStart}
  <span
    class={[
      "flex flex-none items-center gap-items type-meta font-normal text-tx-2",
      className,
    ]}
    data-slot="plan-facts"
  >
    {#if total > 0}
      <span class="num">{planWords.doneOf(done, total)}</span>
    {/if}
    {#if canStart}
      <span>{planWords.canStart}</span>
    {/if}
  </span>
{/if}
