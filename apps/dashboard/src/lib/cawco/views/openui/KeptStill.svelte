<script lang="ts">
  /**
   * What a replaced block stands as in place of a design's drawing or a
   * page (BlockDesign, BlockPreview): the picture drawn of it as the
   * block's version was written, kept by the hub (core block-stills.ts,
   * hub block-stills.ts), in the scheme it stands in (`dark:`), in the well
   * the live drawing stood in, at its own size, smaller where the well is
   * narrower, so the block's fold holds its top as the live block showed it. A version
   * no picture was kept of (the stage couldn't draw it, or it was written
   * before stills were kept) says so in one line in its place.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { getContext } from "svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    MEDIA_WIDTHS,
    type MediaWidths,
  } from "../../decisions/host/page.svelte.js";
  import { blockMediaHere } from "./block-media";

  let {
    artifact,
    file,
    name,
  }: {
    artifact: ArtifactSummary;
    /** The drawing for a design (core block-stills.ts `drawingOf`), the artifact's name for a page. */
    file: string;
    /** What the picture shows, as it is read. */
    name: string;
  } = $props();

  const media = blockMediaHere();
  const kept = $derived(
    media.pages && media.block !== undefined && media.source !== undefined
      ? media.pages.still(artifact, media.block, media.source, file)
      : null
  );
  /** Its own width said to the pick it stands in, as the live drawing's well says its (Well.svelte), so its options stand as they did. */
  const tell = getContext<MediaWidths | undefined>(MEDIA_WIDTHS);
  const told = {};
  let own = $state(0);
  $effect(() => {
    tell?.(told, own > 0 ? own : null);
    return () => tell?.(told, null);
  });
  /** The addresses whose picture failed to load: no still was kept of this version. */
  let failed = $state<string[]>([]);
  /**
   * Hears picture `src` fail to load (no still was kept of this version):
   * a load's outcome, heard as the element's own event, never a press.
   */
  const unloaded = (src: string) => (picture: HTMLImageElement) => {
    const failedHere = () => {
      failed = [...failed, src];
    };
    picture.addEventListener("error", failedHere);
    return () => picture.removeEventListener("error", failedHere);
  };
  /** Hears a picture's own width once it has loaded. */
  const sized = (picture: HTMLImageElement) => {
    const read = () => {
      if (picture.naturalWidth > 0) {
        own = picture.naturalWidth;
      }
    };
    read();
    picture.addEventListener("load", read);
    return () => picture.removeEventListener("load", read);
  };
  const shows = $derived(
    kept !== null && !failed.includes(kept.light) && !failed.includes(kept.dark)
  );
</script>

{#if kept && shows}
  <!-- Each scheme's picture, the other hidden: the scheme is the surface's
       own (a board's dark pane on a light page included), which only CSS
       reads. A hidden picture that loads lazily is never fetched. -->
  {#each [{ scheme: "light", src: kept.light }, { scheme: "dark", src: kept.dark }] as one (one.scheme)}
    <img
      alt={name}
      class={[
        wellVariants({ flush: true, class: "mx-auto h-auto max-w-full" }),
        one.scheme === "light" ? "block dark:hidden" : "hidden dark:block",
      ]}
      data-slot="kept-still"
      loading="lazy"
      {@attach unloaded(one.src)}
      {@attach sized}
      src={one.src}
    />
  {/each}
{:else}
  <p
    class="m-0 px-items py-items type-meta text-tx-2 wrap-anywhere"
    data-slot="kept-still"
  >
    {transcriptWords.blockNoStill(name)}
  </p>
{/if}
