<script lang="ts">
  /**
   * What is being worked on, under the title of a question that waits for it
   * (core changing.ts): the person's own comments, each a chip of its words
   * and its number on the design, which opens its thread, a few in view and
   * the rest a scroll away; what it waits on where that is another thing;
   * and the session at work, where that is not the conversation he is in.
   * Nothing where the title says all there is to know, as of one that only
   * waits.
   */
  import type { ChangingQuestion } from "@cawco/core/changing";
  import { plainReferences } from "@cawco/core/reference-faces";
  import { sessionLink } from "@cawco/core/references";
  import { changingWords } from "@cawco/core/words/changing";
  import type { ClassValue } from "svelte/elements";
  import AskedWords from "../AskedWords.svelte";
  import { markdownFleetHere } from "../markdown-fleet";

  let {
    class: className,
    here,
    of,
  }: {
    /** The card's inset. */
    class?: ClassValue;
    /** The conversation the card stands in. */
    here: string;
    of: ChangingQuestion;
  } = $props();

  const fleet = markdownFleetHere();
  /** The live comment chip, where a host reads the store. */
  const Chip = $derived(fleet()?.CommentChip);
  const elsewhere = $derived(
    of.by.id === here ? null : sessionLink(of.by.id, of.by.title)
  );
</script>

{#if of.state === "working" && (of.until || elsewhere || of.comments.length > 0)}
  <div
    class={[
      "flex min-w-0 flex-none flex-col type-body text-tx-2",
      of.comments.length === 0 && "pt-inside",
    ]}
    data-slot="worked-on"
  >
    {#if of.comments.length > 0}
      <ul
        class={[
          "kit-edge-fade-block flex max-h-28 flex-wrap gap-inside overflow-y-auto pt-items fold-room-inside",
          className,
        ]}
      >
        {#each of.comments as { pin, words } (pin)}
          <li class="flex min-w-0 max-w-full">
            {#if Chip}
              <Chip comment={plainReferences(words)} id={pin} />
            {:else}
              {plainReferences(words)}
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if typeof of.until === "string"}
      <p class={["m-0", className]}>
        {changingWords.until}
        <AskedWords text={of.until} />
      </p>
    {/if}
    {#if elsewhere}
      <p class={["m-0", className]}><AskedWords text={elsewhere} /></p>
    {/if}
  </div>
{/if}
