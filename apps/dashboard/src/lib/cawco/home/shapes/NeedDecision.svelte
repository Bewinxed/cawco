<script lang="ts">
  /**
   * A decision page's card on Home: its question, then its options in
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
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "decision" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const uid = $props.id();
  const card = $derived(need.card.card);
  let chosen = $state<string[]>([]);
</script>

<p class="m-0 type-body text-tx text-pretty" id="{uid}-q">{card.question}</p>
<OptionGroup
  aria-labelledby="{uid}-q"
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
        <span class="text-pretty wrap-anywhere type-label"
          >{option.label}{#if option.recommended}<span
              class="type-meta text-tx-2"
            >
              · Recommended</span
            >{/if}</span
        >
        {#if option.line}
          <span class="text-pretty wrap-anywhere type-meta text-tx-2"
            >{option.line}</span
          >
        {/if}
      </span>
    </OptionGroupItem>
  {/each}
</OptionGroup>
