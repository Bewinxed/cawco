<script lang="ts">
  /** What a hook changed of a call, under what its row says ran: the hook by its whole name, and the call as the agent made it. */
  import { inputFields } from "@cawco/core/tool-presentation";
  import type { ToolChanged } from "@cawco/core/transcript-types";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import CallField from "./CallField.svelte";

  let { changed }: { changed: ToolChanged } = $props();
</script>

<div
  data-slot="original-call"
  class={wellVariants({
    class: "flex flex-col gap-items mt-items mb-items ms-well-hang",
  })}
>
  {#if changed.by}
    <CallField name={transcriptWords.changedByField} text={changed.by} />
  {/if}
  <p class="m-0 type-label text-tx">{transcriptWords.asMade}</p>
  {#each inputFields(changed.from) as field (field.key)}
    <CallField name={field.key} text={field.text} />
  {/each}
</div>
