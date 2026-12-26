<!--
  A card's own words where CawCo's composer writes them over the page (core
  card-writing.ts): while it does, the place it stands on, as tall as it
  says; else the words as the card keeps them, and what they carry by name,
  one press opening them again. The page can reach none of the files, so it
  draws no picture of one.
-->
<script lang="ts">
  import { CARD_PLACE, type CardField } from "@cawco/core/card-writing";
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { commentParts } from "@cawco/core/words-with-files";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconPaperclip } from "#lib/icons.js";
  import Words from "./Words.svelte";

  let {
    field,
    kept,
    writing,
    onpress,
  }: {
    field: CardField;
    /** What the card keeps of it; "" for nothing. */
    kept: string;
    /** The composer stands over it now. */
    writing: boolean;
    onpress: () => void;
  } = $props();

  const said = $derived(commentParts(kept));
</script>

{#if writing}
  <div
    class="min-h-control-md w-full scroll-my-groups"
    {...{ [CARD_PLACE]: field }}
  ></div>
{:else if kept}
  <button
    class="flex w-full min-w-0 flex-col items-start gap-items rounded-xs text-start focus-halo"
    data-slot="card-words"
    onclick={onpress}
    title={words.editWords}
    type="button"
  >
    {#if said.words}
      <span
        class="type-body max-w-full wrap-anywhere whitespace-pre-wrap text-tx"
        dir="auto"><Words still text={said.words} /></span
      >
    {/if}
    {#if said.attachments.length > 0}
      <span class="flex max-w-full min-w-0 flex-wrap gap-items">
        {#each said.attachments as one (one.ref)}
          <span class={[chipVariants(), "max-w-full"]}
            ><IconPaperclip /><span class="min-w-0 truncate">{one.name}</span
            ></span
          >
        {/each}
      </span>
    {/if}
  </button>
{/if}
