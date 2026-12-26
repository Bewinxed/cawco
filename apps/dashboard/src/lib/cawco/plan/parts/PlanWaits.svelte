<script lang="ts">
  /** What a step waits on, as a sentence under its name, each thing it names (wait-names.ts) in the stronger ink. Nothing where it waits on nothing. */
  import { planWords } from "@cawco/core/words/plan";

  let {
    class: className,
    names,
  }: {
    class?: string;
    /** Everything it waits on, by name. */
    names: readonly string[];
  } = $props();

  const AND = new Intl.ListFormat("en", { type: "conjunction" });
</script>

{#if names.length > 0}
  <span
    class={["type-meta text-tx-2 wrap-anywhere", className]}
    data-slot="plan-waits"
    >{planWords.after}
    {#each AND.formatToParts(names) as part, n (n)}<span
        class={part.type === "element" ? "text-tx" : undefined}
        >{part.value}</span
      >{/each}</span
  >
{/if}
