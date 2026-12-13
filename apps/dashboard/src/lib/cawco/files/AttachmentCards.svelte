<script lang="ts">
  /**
   * A session's attachments as Files shows them (FilesList): a card each,
   * as the artifacts' cards above them stand (ArtifactCardBody `CARD_BOX`,
   * in the same lanes at `--card-min`), the owner's pin, 2026-12-13: "this
   * should have previews and be card like just in claude or other
   * software". Its preview in a well: a picture's thumbnail, a text's first
   * lines, a text file's first lines as the hub serves them
   * (attachment-head.ts); with none, or a picture that didn't load, its
   * kind's glyph in the well. Under it its glyph and name, the name's tail
   * and extension always in view (doc-face `nameParts`, as the transcript's
   * tile keeps them), and "kind · who · age". A picture or a text opens in
   * the lightbox (`onopen`); a file downloads from its link. Show in
   * conversation stands on the preview's top-end corner, shown on the
   * card's hover and focus and always under a finger. Drawn with the cards
   * it is given, so its skeleton is captured from it (/dev/bones,
   * `files-attachment-cards`).
   */
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronRight, IconImage } from "#lib/icons.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { glyphOf, nameParts } from "../transcript/doc-face";
  import { CARD_BOX } from "./ArtifactCardBody.svelte";
  import { headOf } from "./attachment-head";
  import type { AttachmentRow } from "./files.svelte";

  let {
    files,
    onopen,
    onshow,
  }: {
    files: AttachmentRow[];
    /** An image or a text pressed: it opens from its card. */
    onopen: (file: AttachmentRow, from: HTMLElement) => void;
    /** Show in conversation pressed: the transcript goes to the message. */
    onshow: (file: AttachmentRow) => void;
  } = $props();

  /** A served text's first lines once read, by its address; null: the hub didn't answer with them. */
  const heads = new SvelteMap<string, string | null>();
  $effect(() => {
    for (const file of files) {
      const { preview } = file;
      if (preview?.kind === "served" && !heads.has(preview.href)) {
        const { href } = preview;
        headOf(href).then((lines) => heads.set(href, lines));
      }
    }
  });
  /** The pictures that didn't load: their cards stand as their glyph. */
  const broken = new SvelteSet<string>();

  /** The words its preview shows, once there are any. */
  const linesOf = (file: AttachmentRow): string | null => {
    const { preview } = file;
    if (preview?.kind === "lines") {
      return preview.text;
    }
    return preview?.kind === "served"
      ? (heads.get(preview.href) ?? null)
      : null;
  };

  /** What its well shows: its picture, its lines, or its glyph. */
  const thumbOf = (picture: string | null, lines: string | null) => {
    if (picture) {
      return "picture";
    }
    return lines ? "lines" : "glyph";
  };

  const CARD = `relative w-full min-w-0 select-none text-start text-tx no-underline focus-inset ${CARD_BOX}`;
</script>

<!-- The cards in the artifacts' lanes: as many columns as hold a card at
     `--card-min`, on the same gutter, so a card here stands under one
     there. -->
<ul
  class="relative grid grid-cols-fill-card-min items-start gap-space-2 px-artifact-cards-gutter pb-space-6"
  data-files-cards="attachments"
  style:--card-min="var(--spacing-artifact-card-min)"
>
  {#each files as file (file.id)}
    <li
      class="group/row relative grid min-w-0 grid-cols-1 rounded-lg [&>*]:col-start-1 [&>*]:row-start-1"
      data-files-row
      data-bones-row
    >
      {#if file.open.kind === "file"}
        {#if file.open.href}
          <a
            class={CARD}
            download={file.name}
            href={file.open.href}
            title={file.name}
          >
            {@render cardFace(file)}
          </a>
        {:else}
          <!-- Its harness's copy names only the first characters of its
               hash: the hub can't serve it, so it is a plain card, and Show
               in conversation still finds where it was sent. -->
          <span class={["cursor-default", CARD]} title={file.name}>
            {@render cardFace(file)}
          </span>
        {/if}
      {:else}
        <button
          class={CARD}
          onclick={(event) => onopen(file, event.currentTarget)}
          title={file.name}
          type="button"
        >
          {@render cardFace(file)}
        </button>
      {/if}
      <Button
        aria-label="Show {file.name} in conversation"
        class="relative m-space-2 self-start justify-self-end"
        data-files-show
        icon={IconChevronRight}
        onclick={() => onshow(file)}
        reveal="row-reach"
        size="icon-xs"
        title="Show in conversation"
      />
    </li>
  {/each}
</ul>

{#snippet cardFace(file: AttachmentRow)}
  {@const Glyph =
    file.preview?.kind === "picture" ? IconImage : glyphOf(file.name)}
  {@const lines = linesOf(file)}
  {@const parts = nameParts(file.name)}
  {@const picture =
    file.preview?.kind === "picture" && !broken.has(file.id)
      ? file.preview.src
      : null}
  <!-- The preview in a well, its edge drawn over it, as an artifact's
       picture stands: a picture from its middle, a text from its first
       line, clipped at the well's edge. -->
  <span
    class={wellVariants({
      flush: true,
      class:
        "relative grid h-24 place-items-center overflow-clip rounded-sm after:pointer-events-none after:absolute after:inset-0 after:rounded-inherit after:border after:border-ui-2",
    })}
    data-files-thumb={thumbOf(picture, lines)}
  >
    {#if picture}
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load stands as its kind's glyph. -->
      <img
        alt=""
        class="absolute inset-0 size-full object-cover"
        decoding="async"
        loading="lazy"
        onerror={() => broken.add(file.id)}
        src={picture}
      />
    {:else if lines}
      <span
        class="absolute inset-0 overflow-clip px-space-2 py-space-1 type-code whitespace-pre text-tx-2"
        data-files-lines>{lines}</span
      >
    {:else}
      <Glyph aria-hidden="true" class="size-icon-20 text-tx-2" />
    {/if}
  </span>
  <span class="mark-line flex min-w-0 items-center gap-space-1 px-space-1">
    <Glyph aria-hidden="true" class="size-icon-16 flex-none text-tx-2" />
    <span
      class="type-label flex min-w-0 flex-auto whitespace-nowrap"
      data-slot="name"
      >{#if parts.head}<span class="min-w-0 truncate">{parts.head}</span
        >{/if}<span class="flex-none">{parts.tail}</span></span
    >
  </span>
  <span class="flex min-w-0 px-space-1">
    <Facts class="min-w-0" line="one">
      <span>{file.kind}</span>
      <span>{file.who}</span>
      {#if file.at !== null}<span class="num flex-none"
          >{formatAgeShort(file.at)}</span
        >{/if}
    </Facts>
  </span>
{/snippet}
