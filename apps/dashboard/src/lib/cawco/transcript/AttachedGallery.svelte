<script lang="ts">
  /**
   * What the person attached to a comment, under its words: each picture as
   * its thumb and each file as its tile, as the transcript draws a turn's
   * (Shot, DocThumb), opening in the lightbox. A text's words are read from
   * the hub once, for it to open on.
   */
  import { fileHash } from "@cawco/core/attachments";
  import type { CommentAttachment } from "@cawco/core/comments/attachment";
  import { hub } from "#lib/platform/hub.js";
  import { hubFileAsk } from "#lib/platform/hub-read.js";
  import DocThumb from "./DocThumb.svelte";
  import Shot from "./Shot.svelte";

  let {
    attachments,
    of,
  }: {
    attachments: readonly CommentAttachment[];
    /** What they are attached to, as a picture's name says it: "comment 3". */
    of: string;
  } = $props();

  const pictures = $derived(attachments.filter((one) => one.kind === "image"));
  const documents = $derived(attachments.filter((one) => one.kind !== "image"));

  let texts = $state<Record<string, string>>({});
  $effect(() => {
    for (const one of documents) {
      if (one.kind === "text" && !(one.ref in texts)) {
        texts[one.ref] = "";
        hubFileAsk(hub.api.files({ hash: fileHash(one.ref) }).get())
          .then((got) => (got.ok ? got.value.text() : ""))
          .then((read) => {
            texts[one.ref] = read;
          })
          .catch(() => undefined);
      }
    }
  });
</script>

{#if attachments.length > 0}
  <div
    class="flex flex-wrap items-center gap-items not-first:mt-items"
    data-gallery
    data-slot="chips"
  >
    {#each documents as one (one.ref)}
      {#if one.kind === "text" && texts[one.ref]}
        <DocThumb content={texts[one.ref]} name={one.name} />
      {:else}
        <DocThumb href={one.ref} name={one.name} size={one.size} />
      {/if}
    {/each}
    {#each pictures as one (one.ref)}
      <Shot alt={`${one.name}, attached to ${of}`} size="thumb" src={one.ref} />
    {/each}
  </div>
{/if}
