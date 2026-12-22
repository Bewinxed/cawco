<script lang="ts">
  /**
   * A decision page's card on Home, its question the card's headline: its
   * options as the kit's option rows (OptionGroup `list`, one full-width
   * row an option), each in the words the page gives it (OptionWords: its
   * name, the writer's Recommended, its line, its cost, what it builds),
   * picked right there. A card that places a mockup shows it on its page,
   * where its pick is the same.
   */
  import {
    OptionGroup,
    OptionGroupItem,
    OptionWords,
    optionDescribedBy,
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

  const uid = $props.id();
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
    {const id = $derived(`${uid}-${option.id}`)}
    <OptionGroupItem
      aria-describedby={optionDescribedBy(id, option)}
      aria-labelledby="{id}-label"
      value={option.id}
    >
      <OptionWords
        builds={option.builds}
        cost={option.cost}
        {id}
        label={option.label}
        line={option.line}
        recommended={option.recommended}
      />
    </OptionGroupItem>
  {/each}
</OptionGroup>
