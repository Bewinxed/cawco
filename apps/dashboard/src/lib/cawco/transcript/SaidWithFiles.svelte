<script lang="ts">
  /**
   * What the person wrote on a decision's card, as the hub keeps it (core
   * `commentEntry`): their words, each thing they named its chip, over the
   * pictures and files that went with them.
   */
  import { commentParts } from "@cawco/core/words-with-files";
  import MessageBody from "../MessageBody.svelte";
  import AttachedGallery from "./AttachedGallery.svelte";

  let {
    entry,
    of,
  }: {
    entry: string;
    /** What they are attached to, for a picture's name. */
    of: string;
  } = $props();

  const said = $derived(commentParts(entry));
</script>

{#if said.words}
  <MessageBody said source={said.words} />
{/if}
<AttachedGallery attachments={said.attachments} {of} />
