<script lang="ts">
  /**
   * A session's attachments as Files shows them (FilesList): the kit's file
   * card each (ui/file-card), a card or a row as the person picks, the
   * artifacts' own, in the artifacts' columns
   * (the owner's pins, 2026-12-13: "this should have previews and be card
   * like", and that the two looked like two designs). Its preview a
   * picture's thumbnail, a text's first lines, a text file's first lines as
   * the hub serves them (attachment-head.ts); with none, or a picture that
   * didn't load, its kind's glyph. Its name, its tail and extension always
   * in view (doc-face `nameParts`), and its age; its kind and who sent it
   * are its tooltip's and a reader's. A picture or a text opens in the
   * lightbox (`onopen`); a file downloads from its link. Show in
   * conversation stands on the preview's corner, shown on the card's hover
   * and focus and always under a finger. Drawn with the cards it is given,
   * so its skeleton is captured from it (/dev/bones,
   * `files-attachment-cards`).
   */
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import { Button } from "#lib/components/ui/button/index.js";
  import { FileCard } from "#lib/components/ui/file-card/index.js";
  import { IconChevronRight, IconImage } from "#lib/icons.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { glyphOf, nameParts } from "../transcript/doc-face";
  import { headOf } from "./attachment-head";
  import type { AttachmentRow, FilesLook } from "./files.svelte";

  let {
    files,
    view = "thumbnails",
    onopen,
    onshow,
  }: {
    files: AttachmentRow[];
    /** Thumbnails, a card each, or one row each. */
    view?: FilesLook;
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

  /** The control a card is: a picture or a text opens, a file the hub serves downloads, any other stands. */
  const controlOf = (file: AttachmentRow): "a" | "span" | "button" => {
    if (file.open.kind !== "file") {
      return "button";
    }
    return file.open.href ? "a" : "span";
  };
  /** What its preview shows: its picture, its lines, or its glyph. */
  const thumbOf = (picture: string | null, lines: string | null) => {
    if (picture) {
      return "picture";
    }
    return lines ? "lines" : "glyph";
  };
  /** What a card leaves off, for its tooltip and a reader: its kind, who sent it, and when. */
  const factsOf = (file: AttachmentRow) =>
    [file.kind, file.who, file.at === null ? null : formatAgeShort(file.at)]
      .filter((fact) => fact !== null)
      .join(", ");
</script>

<!-- The cards in the artifacts' columns: as many as hold a card at
     `--card-min`, on the same edges, so a card here stands under one
     there, and the same card (ui/file-card). -->
<ul
  class={[
    "relative grid",
    view === "list"
      ? "grid-cols-1"
      : "grid-cols-fill-card-min items-start gap-items",
  ]}
  data-files-cards="attachments"
  style:--card-min="var(--spacing-artifact-card-min)"
  {@attach reflow()}
>
  {#each files as file (file.id)}
    {const parts = $derived(nameParts(file.name))}
    {const picture = $derived(
      file.preview?.kind === "picture" && !broken.has(file.id)
        ? file.preview.src
        : null
    )}
    {const lines = $derived(linesOf(file))}
    {const Glyph = $derived(
      file.preview?.kind === "picture" ? IconImage : glyphOf(file.name)
    )}
    <li class="min-w-0" data-files-row data-bones-row>
      <FileCard
        age={file.at === null ? null : formatAgeShort(file.at)}
        as={controlOf(file)}
        corner={show}
        data-files-thumb={thumbOf(picture, lines)}
        download={file.open.kind === "file" ? file.name : undefined}
        facts={[file.kind, file.who]}
        glyph={Glyph}
        href={file.open.kind === "file"
          ? (file.open.href ?? undefined)
          : undefined}
        label="{file.name}, {factsOf(file)}"
        name={file.name}
        nameHead={parts.head}
        onclick={(event) => onopen(file, event.currentTarget)}
        title={`${file.name}\n${factsOf(file)}`}
        view={view === "list" ? "row" : "card"}
      >
        {#snippet preview()}
          {#if picture}
            <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load stands as its kind's glyph. -->
            <img
              alt=""
              class="my-auto h-auto w-full flex-none"
              decoding="async"
              loading="lazy"
              onerror={() => broken.add(file.id)}
              src={picture}
            />
          {:else if lines}
            <span
              class="absolute inset-0 overflow-clip fold-flat p-inset type-code whitespace-pre-wrap wrap-anywhere text-tx-2"
              data-files-lines>{lines}</span
            >
          {:else}
            <Glyph aria-hidden="true" class="m-auto size-icon-20 text-tx-2" />
          {/if}
        {/snippet}
      </FileCard>
      <!-- Show in conversation, on the card's corner or at the row's end:
           shown on its hover and focus, and always under a finger. -->
      {#snippet show()}
        <Button
          aria-label="Show {file.name} in conversation"
          data-files-show
          icon={IconChevronRight}
          onclick={() => onshow(file)}
          reveal="row-reach"
          size="icon-xs"
          title="Show in conversation"
        />
      {/snippet}
    </li>
  {/each}
</ul>
