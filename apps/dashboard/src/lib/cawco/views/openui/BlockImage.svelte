<!--
  A block's picture (tsk-330): a file the agent names, read where the block
  is drawn (block-media.ts): from its session's machine or its project's
  folder in a reply, from beside the page once kept. An animated GIF, WebP
  or PNG plays as it is. Pressed, it opens full size among the block's
  other pictures (`data-block-gallery`), in the Lightbox in a reply and in
  PhotoSwipe on a kept page. Shown by a Pick's Option, it is that option's
  picture and takes no press of its own: the option's open act opens it
  among the Pick's pictures (BlockOption, BlockPick `view`), never among
  the block's others.

  Sized by its agent it takes that room (block-size.ts); unsized it stands
  at its own size up to the reply's measure, and in a Row it shares the
  row with the pictures beside it, never under `--picture-min` before
  the Row wraps it onto a line of its own. A file it can't name says so in
  one line where it would stand. One that didn't load is loaded once more,
  then says why with its way on (media-fault.ts, MediaFaultLine); where
  nothing is pressed, an option's picture and a replaced block's, it says
  so in one line.
-->
<script lang="ts">
  import { transcriptWords } from "@cawco/core/words/transcript";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import MediaFaultLine from "../../tasks/MediaFaultLine.svelte";
  import { type MediaFault, mediaFault } from "../../tasks/media-fault";
  import { blockMediaHere, namedFile } from "./block-media";
  import { optionHere, pickHere } from "./block-pick";
  import { BLOCK_ROOM, blockSize, PICTURE_ROOM } from "./block-size";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let {
    props,
  }: OpenUIRenderProps<{
    file: unknown;
    alt: unknown;
    caption?: unknown;
    size?: unknown;
  }> = $props();

  const media = blockMediaHere();
  const { file, name, caption, source } = $derived(
    namedFile(media, props.file, props.caption)
  );
  const src = $derived(source?.href ?? null);
  const alt = $derived(String(props.alt ?? "") || file);
  const size = $derived(blockSize(props.size));
  /** Why the file at `src` isn't shown: a new one is tried fresh. */
  let failed = $state<{ src: string; fault: MediaFault } | null>(null);
  const fault = $derived(failed?.src === src ? failed.fault : null);
  let shown = $state<HTMLImageElement>();
  /** The picture's own error event, held as an attachment: no press on it. */
  const whenFailed: Attachment<HTMLImageElement> = (node) =>
    on(node, "error", async () => {
      const of = source;
      const found = of && (await mediaFault(node, of, name));
      if (found) {
        failed = { src: of.href, fault: found };
      }
    });

  /** The Option it shows, in a Pick: the option's open act opens it among the Pick's pictures. */
  const option = optionHere();
  const pick = pickHere();
  $effect(() => {
    if (!(option && pick && src && !fault)) {
      return;
    }
    const { value } = option;
    return option.opens(() => pick.view(value));
  });

  /** The block's pictures, this one among them, opened full size at this one. */
  function open(): void {
    if (!shown) {
      return;
    }
    const pictures = [
      ...(shown
        .closest("[data-block-gallery]")
        ?.querySelectorAll<HTMLImageElement>("img[data-block-picture]") ?? [
        shown,
      ]),
    ].filter((one) => one.naturalWidth > 0);
    media.open(
      pictures.map((one) => ({
        src: one.currentSrc || one.src,
        alt: one.alt,
        caption: one.dataset.caption,
        width: one.naturalWidth,
        height: one.naturalHeight,
        element: one,
      })),
      Math.max(0, pictures.indexOf(shown))
    );
  }
</script>

<!-- mark-line: the picture stands over its caption, in a column -->
<figure
  class={["m-0 min-w-0 max-w-full", size ? BLOCK_ROOM[size] : PICTURE_ROOM]}
  data-slot="block-picture"
>
  {#if src && !fault && option}
    <img
      {alt}
      class="block h-auto w-full rounded-sm outline-1 -outline-offset-1 outline-image-edge"
      data-option-picture
      decoding="async"
      loading="lazy"
      {src}
      {@attach whenFailed}
    />
  {:else if src && !fault}
    <button
      aria-haspopup="dialog"
      aria-label={transcriptWords.blockPictureOpen(alt)}
      class="block w-full cursor-zoom-in rounded-sm p-0 focus-inset"
      onclick={open}
      type="button"
    >
      <img
        bind:this={shown}
        {alt}
        class="block h-auto w-full rounded-sm outline-1 -outline-offset-1 outline-image-edge"
        data-block-picture
        data-caption={caption || undefined}
        decoding="async"
        loading="lazy"
        {src}
        {@attach whenFailed}
      />
    </button>
  {:else if source && fault && !(option || media.still)}
    <MediaFaultLine
      again={() => {
        failed = null;
      }}
      {fault}
      {name}
      {source}
    />
  {:else}
    <p class="m-0 type-meta text-tx-2 wrap-anywhere" data-slot="media-gone">
      {src
        ? transcriptWords.blockPictureFailed(alt)
        : transcriptWords.blockFileUnshown(file)}
    </p>
  {/if}
  {#if caption}
    <figcaption class="mt-items type-meta text-tx-2 wrap-anywhere">
      {caption}
    </figcaption>
  {/if}
</figure>
