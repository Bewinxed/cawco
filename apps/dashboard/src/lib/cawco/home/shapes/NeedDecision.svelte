<script lang="ts">
  /**
   * A decision page's card on Home, its question the card's headline: its
   * options in
   * words as the kit's option list (OptionGroup `list`, one full-width row
   * an option, its name over its one line), the recommended one saying so,
   * picked right there. Its options start on the question's edge. A card
   * that places a mockup shows it on its page, where its pick is the same.
   */
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    headline,
    onsettled,
  }: {
    /** The card's headline, its question, naming its options. */
    headline: string;
    need: Extract<ShapeNeed, { kind: "decision" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const card = $derived(need.card.card);
  let chosen = $state<string[]>([]);
</script>

<OptionGroup
  aria-labelledby={headline}
  layout="list"
  multiple={card.multiple}
  bind:value={
    () => chosen,
    (next) => {
      chosen = next;
      if (!card.multiple && next.length > 0) {
        onsettled("pick");
      }
    }
  }
>
  {#each card.options as option (option.id)}
    <OptionGroupItem value={option.id}>
      <span class="flex min-w-0 flex-col gap-space-1">
        <span class="flex min-w-0 flex-wrap items-baseline gap-x-space-2">
          <span class="text-pretty wrap-anywhere type-label"
            >{option.label}</span
          >
          {#if option.recommended}
            <span class="type-meta text-tx-2">Recommended</span>
          {/if}
        </span>
        {#if option.line}
          <span class="text-pretty wrap-anywhere type-meta text-tx-2"
            >{option.line}</span
          >
        {/if}
      </span>
    </OptionGroupItem>
  {/each}
</OptionGroup>
