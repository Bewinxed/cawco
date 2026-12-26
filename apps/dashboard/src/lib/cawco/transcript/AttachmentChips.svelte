<script lang="ts">
  import { humanSize } from "@cawco/core/attachments";
  import type { Component } from "svelte";
  import { pressVariants } from "#lib/components/ui/button/index.js";
  import { chipParts, Chip as KitChip } from "#lib/components/ui/chip/index.js";
  /**
   * A draft's attachments, as chips in one row: one chip for every kind, the
   * house's pill (the tray chip's height), its 20px lead (a picture's thumb,
   * a text's or a file's glyph, the ring while a file uploads), its name,
   * what it is after the name (a file's size, a text's lines, "Couldn't
   * upload"), and its remove inline at the trailing end. A text opens in the
   * lightbox from its body; a failed upload tries again from its body. The
   * folded canvas leads the row in the same pill.
   *
   * The row folds open with its first chip and shut with its last; the chips
   * in it are a list (motion/rows.svelte.ts): one added pops in, one removed
   * shrinks to the pop scale as it fades, and the rest slide together. A
   * session's composer, New session's first prompt and the comment composer
   * draw it.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { IconArtifactCanvas, IconClose } from "#lib/icons.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { attachedFile } from "../files/attached-file";
  import { lightbox } from "../lightbox/lightbox-state.svelte";
  import type { ComposerDraft, PendingFile } from "./composer-draft.svelte";
  import { glyphOf, linesLine, nameParts } from "./doc-face";
  import UploadRing from "./UploadRing.svelte";

  let {
    draft,
    class: className,
    aside = false,
    canvasChip = $bindable(),
    canvasHidden = false,
    onopencanvas,
    onremovecanvas,
  }: {
    draft: ComposerDraft;
    class?: string;
    /** A card stands on the composer's stack over this row. The composer says it of its own: a question's answer in that card is written in a composer too, whose row stands. */
    aside?: boolean;
    /** The folded canvas's chip, which the canvas folds into and opens out of. */
    canvasChip?: HTMLElement;
    /** Drawn but not shown: the canvas is flying into it. */
    canvasHidden?: boolean;
    onopencanvas?: () => void;
    onremovecanvas?: () => void;
  } = $props();
  const folded = $derived(draft.canvas?.folded ? draft.canvas : null);

  /** One attachment as its chip draws it. */
  interface Attached {
    failed?: string;
    key: string;
    /** The lead: a picture's thumb (under the upload's ring while it goes up), the kind's glyph, or the upload's ring. */
    lead:
      | { kind: "thumb"; src: string; progress?: number }
      | { kind: "glyph"; glyph: Component }
      | { kind: "ring"; progress: number };
    /** What it is, after its name; none for a picture. */
    meta?: string;
    name: string;
    onremove: () => void;
    /** The body's press: open it, or try its upload again; none where the body does nothing. */
    press?: { label: string; run: () => void };
  }

  const share = $props.id();

  /** An uploaded file's press: it opens as what it is. None while it uploads, or for a picture, whose thumb is all of it. */
  const opens = ({ as, name, ref }: PendingFile): Attached["press"] =>
    ref && as !== "image"
      ? {
          label: `Open ${name}`,
          run: () =>
            lightbox.open({
              kind: "file",
              path: name,
              source: attachedFile(ref, name),
            }),
        }
      : undefined;
  /** A failed file's press: its upload again, none where this browser no longer has its bytes. */
  const retries = (
    { blob, id, name }: PendingFile,
    error: string
  ): Attached["press"] =>
    blob && {
      label: `Couldn't upload ${name}: ${error} Try again`,
      run: () => draft.upload(id),
    };
  const chips = $derived<Attached[]>([
    ...draft.images.map((img, i) => ({
      key: `image:${img.name}:${i}`,
      name: img.name,
      lead: {
        kind: "thumb" as const,
        src: `data:${img.mediaType};base64,${img.data}`,
      },
      onremove: () => {
        draft.images = draft.images.filter((_, n) => n !== i);
      },
    })),
    ...draft.texts.map((t, i) => ({
      key: `text:${t.name}:${i}`,
      name: t.name,
      lead: { kind: "glyph" as const, glyph: glyphOf(t.name) },
      meta: linesLine(t.content),
      press: {
        label: `Open ${t.name}`,
        run: () =>
          lightbox.open({
            kind: "text",
            name: t.name,
            content: t.content,
            share: `${share}:${i}`,
          }),
      },
      onremove: () => {
        draft.texts = draft.texts.filter((_, n) => n !== i);
      },
    })),
    ...draft.files.map((f) => {
      const uploading = !(f.ref || f.error);
      // A picture kept by reference shows its thumb throughout, its ring over it while it goes up.
      const glyph = uploading
        ? { kind: "ring" as const, progress: f.progress }
        : { kind: "glyph" as const, glyph: glyphOf(f.name) };
      const lead = f.preview
        ? {
            kind: "thumb" as const,
            src: f.preview,
            ...(uploading ? { progress: f.progress } : {}),
          }
        : glyph;
      let meta: string | undefined = humanSize(f.size);
      if (f.error) {
        meta = "Couldn't upload";
      } else if (f.as === "image") {
        meta = undefined;
      }
      return {
        key: `file:${f.id}`,
        name: f.name,
        lead,
        meta,
        failed: f.error,
        press: f.error ? retries(f, f.error) : opens(f),
        onremove: () => {
          draft.files = draft.files.filter((file) => file.id !== f.id);
        },
      };
    }),
  ]);

  /* A remove holds its glyph alone, which the chip's mark line leaves as it
     stands, centred on the pill's middle. */
  const REMOVE = pressVariants({
    press: "scale",
    class: `${chipParts.remove} grid place-items-center size-icon-20 flex-none hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area`,
  });
</script>

{#if folded || chips.length > 0}
  <!-- In the composer's dock the row takes the pointer the composer does not;
       while the canvas stands, it stands in the grown shape over the field,
       above its surface; while an ask holds the composer it steps aside with
       the rest. It stands as the delegate tray's row does: its chips start
       on the composer's edge, or in the pill of one that stands in a card, on
       the words' edge; a step of room above and below, and it wraps
       rather than scrolls, so no clip cuts a chip's ring or its remove's
       touch area. -->
  <Unfold class={className}
    ><div
      data-atts
      class="flex flex-wrap gap-items pointer-events-auto transition-fade-show group-data-drawing/dock:relative group-data-drawing/dock:z-2 aside:opacity-0 aside:invisible aside:transition-fade-hide"
      data-aside={aside || undefined}
      {...reflow()}
    >
      {#if folded}
        <!-- The canvas, folded: a tap opens it again out of this box. -->
        {#snippet canvasLead()}
          {#if folded.thumb}
            <img
              alt=""
              class="size-icon-20 rounded-xs object-cover"
              src="data:image/png;base64,{folded.thumb}"
            />
          {:else}
            <IconArtifactCanvas class="size-icon-16 text-tx-2" />
          {/if}
        {/snippet}
        {#snippet canvasRemove()}
          <button
            aria-label="Remove the canvas"
            class={REMOVE}
            data-box
            onclick={onremovecanvas}
            type="button"
          >
            <IconClose class="size-icon-16" />
          </button>
        {/snippet}
        <KitChip
          data-artifact={folded.id}
          data-canvas-hidden={canvasHidden || undefined}
          unseen={canvasHidden}
          data-flip="pop"
          data-slot="canvas-chip"
          lead={canvasLead}
          name="Canvas"
          onpress={onopencanvas}
          pressLabel="Open the canvas"
          trail={canvasRemove}
          variant="tray"
          bind:ref={canvasChip}
        />
      {/if}
      {#each chips as chip (chip.key)}
        {const uploading = $derived(
          chip.lead.kind === "ring" ||
            (chip.lead.kind === "thumb" && chip.lead.progress !== undefined)
        )}
        {#snippet lead()}
          {#if chip.lead.kind === "thumb"}
            <img
              alt=""
              class="col-start-1 row-start-1 size-icon-20 rounded-xs object-cover data-uploading:opacity-25"
              data-uploading={chip.lead.progress !== undefined || undefined}
              src={chip.lead.src}
            />
            {#if chip.lead.progress !== undefined}
              <UploadRing
                class="col-start-1 row-start-1 size-icon-16 text-tx"
                progress={chip.lead.progress}
              />
            {/if}
          {:else if chip.lead.kind === "ring"}
            <UploadRing
              class="size-icon-16 text-tx-2"
              progress={chip.lead.progress}
            />
          {:else}
            {const Glyph = $derived(chip.lead.glyph)}
            <Glyph class="size-icon-16 text-tx-2" />
          {/if}
        {/snippet}
        {#snippet trail()}
          {#if uploading}
            <span class="sr-only" role="status">Uploading {chip.name}</span>
          {/if}
          {#if chip.meta}
            <span
              data-slot="att-meta"
              class={[
                "whitespace-nowrap type-meta tabular-nums",
                chip.failed ? "text-danger" : "text-tx-2",
              ]}>{chip.meta}</span
            >
          {/if}
          <button
            aria-label={`Remove ${chip.name}`}
            class={REMOVE}
            data-box
            onclick={chip.onremove}
            type="button"
          >
            <IconClose class="size-icon-16" />
          </button>
        {/snippet}
        <KitChip
          aria-busy={uploading || undefined}
          data-flip="pop"
          keep={nameParts(chip.name).tail}
          {lead}
          name={chip.name}
          onpress={chip.press?.run}
          pressLabel={chip.press?.label}
          title={chip.failed ? `${chip.name}: ${chip.failed}` : chip.name}
          {trail}
          variant="tray"
        />
      {/each}
    </div></Unfold
  >
{/if}
