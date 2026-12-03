<script lang="ts" module>
  import type { ArtifactKind } from "@cawco/core/artifact-kinds";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { shortSha } from "@cawco/core/short-id";
  import type { Component } from "svelte";
  import {
    IconArtifactCanvas,
    IconArtifactPage,
    IconArtifactSheet,
    IconGlobe,
    IconWindow,
  } from "#lib/icons.js";

  /** A tall page is shown from its top, at 3:4 at the tallest. */
  const TALLEST = 4 / 3;
  /** A card with no picture: the pane's own shape. */
  const PANE = 10 / 16;

  /** A card's picture's height over its width. */
  export const shape = ({ thumbnail }: ArtifactSummary) =>
    thumbnail && thumbnail.width > 0
      ? Math.min(thumbnail.height / thumbnail.width, TALLEST)
      : PANE;

  /**
   * A card's own box in the masonry: the thumbnail and its words on one
   * surface, a space-1 inset so the hover ghost and the pill frame the
   * picture; its corner the picture's plus that inset (The Concentric
   * Rule). Its one column is `minmax(0, 1fr)`, its slot's width: nothing it
   * holds widens it.
   */
  export const CARD_BOX =
    "relative grid min-w-0 grid-cols-1 gap-space-1 rounded-lg px-space-1 pt-space-1 pb-space-2";

  // ArtifactMenu's GLYPHS.
  const GLYPHS: Record<ArtifactKind, Component> = {
    page: IconArtifactPage,
    canvas: IconArtifactCanvas,
    preview: IconWindow,
    component: IconArtifactSheet,
    browser: IconGlobe,
  };
</script>

<script lang="ts">
  /**
   * What an artifact's card (ArtifactCards) holds: in the masonry its
   * picture over its kind's glyph, name and meta line; in the list its
   * row's glyph, name and age. Its own component so its skeleton's bones
   * are captured from one card alone (/dev/bones, `files-artifact-card`).
   */
  import { reasonShort } from "@cawco/core/artifact-needs";
  import { reasonLine } from "@cawco/core/words/artifact-needs";
  import { artifactWords } from "@cawco/core/words/artifacts";
  import { theme } from "#lib/theme.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { thumbnailUrl } from "../artifact-api";
  import type { ArtifactCard, ArtifactsView } from "./files.svelte";

  let { card, view }: { card: ArtifactCard; view: ArtifactsView } = $props();

  const artifact = $derived(card.artifact);
  const Glyph = $derived(GLYPHS[artifact.kind]);
  const age = $derived(formatAgeShort(Date.parse(artifact.createdAt)));
  /** Its picture didn't load: the card is its glyph in the well. */
  let broken = $state(false);
  const pictured = $derived(artifact.thumbnail !== null && !broken);
</script>

<!-- The needs-you dot, centred on its box's top-right corner, and its echo
     over it, on the list's beat. -->
{#snippet needsDot()}
  <span
    data-slot="needs-dot"
    aria-hidden="true"
    class="pointer-events-none absolute z-5 top-(--dot-at) right-(--dot-at) size-1.5 rounded-pill bg-orange"
  ></span>
  <span
    data-ping
    data-echo
    data-slot="needs-dot"
    aria-hidden="true"
    class="pointer-events-none absolute z-5 top-(--dot-at) right-(--dot-at) size-1.5 rounded-pill bg-orange opacity-0"
  ></span>
{/snippet}

<!-- What waits on the person, said in short and for a reader, and the
     promoted commit: the card's meta line after its age, the row's under its
     name. Its words apart by the gap, never by spaces a flex row would drop. -->
{#snippet metaParts(lead: boolean)}
  {@const waiting = artifact.pending}
  {#if waiting?.pending[0]}{#if lead}<span aria-hidden="true">·</span>{/if}<span
      class="min-w-0 truncate"
      aria-hidden="true"
      data-slot="needs-reason">{reasonShort(waiting.pending[0])}</span
    ><span class="sr-only"
      >{artifactWords.waitingOnYou}: {reasonLine(waiting.pending)}</span
    >{/if}{#if artifact.promoted}{#if lead || waiting?.pending[0]}<span
        aria-hidden="true">·</span
      >{/if}<span class="min-w-0 truncate" title={artifactWords.promotedTitle}
      >{artifactWords.promoted(shortSha(artifact.promoted.commit))}</span
    >{/if}
{/snippet}

<!-- The page's words round the hit, the hit in strong ink as the finder
     marks it (FindRow `.reason`). -->
{#snippet within()}
  “{#each card.within ?? [] as part, j (j)}{#if part.matched}<mark
        class="bg-transparent font-medium text-tx">{part.text}</mark
      >{:else}{part.text}{/if}{/each}”
{/snippet}

{#snippet cardFace()}
  {@const waiting = artifact.pending}
  <!-- The picture in a well (DESIGN.md, Surfaces: `surface-well` with
       `border-well`, "a content well inside a raised card"): the well's
       ground while it loads, and its edge drawn over the picture, so a
       pale page keeps an edge on the cream card by day. Its shape is
       its own (`--shape`), whatever the picture's: the picture lies
       over the well, out of its flow, so a page taller than 3:4 never
       sizes it. -->
  <span
    class={[
      "relative grid aspect-(--shape) place-items-center overflow-clip rounded-sm bg-bg-2 after:pointer-events-none after:absolute after:inset-0 after:rounded-inherit after:border after:border-ui-2",
      waiting && "mask-(--hole-mask)",
    ]}
    data-files-thumb={pictured ? "picture" : "glyph"}
    style:--shape="1 / {shape(artifact)}"
    style:--hole={waiting
      ? "calc(calc(var(--spacing) * 1.5) / 2 + calc(var(--spacing) * 0.375))"
      : undefined}
    style:--hole-mask={waiting
      ? "radial-gradient(circle at 100% 0, transparent calc(var(--hole) - calc(1px / 4)), var(--color-tx) calc(var(--hole) + calc(1px / 4)))"
      : undefined}
  >
    {#if artifact.thumbnail && pictured}
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load stands as its kind's glyph. -->
      <img
        alt=""
        class="absolute inset-0 size-full object-cover object-top"
        decoding="async"
        loading="lazy"
        onerror={() => {
          broken = true;
        }}
        src={thumbnailUrl(artifact.id, artifact.thumbnail, theme.resolved)}
      />
    {:else}
      <Glyph aria-hidden="true" class="size-icon-lg text-tx-2" />
    {/if}
  </span>
  {#if waiting}
    <!-- On the picture's top-right corner, the picture cut away round it
         (--status-dot-cut) so the card's own surface shows round it on any
         picture and under the hover and selected washes. -->
    <span
      class="contents"
      style:--dot-at={"calc(var(--spacing-space-1) - calc(var(--spacing) * 1.5) / 2)"}
      >{@render needsDot()}</span
    >
  {/if}
  <span class="mark-line flex min-w-0 items-center gap-space-1 px-space-1">
    <Glyph aria-hidden="true" class="size-icon-md flex-none text-tx-2" />
    <span
      data-slot="name"
      class="type-label min-w-0 flex-auto overflow-clip text-ellipsis whitespace-nowrap"
      >{artifact.title}</span
    >
  </span>
  <span
    class="type-meta flex min-w-0 gap-space-1 px-space-1 whitespace-nowrap text-tx-2"
  >
    <span class="num flex-none">{age}</span>{@render metaParts(true)}
  </span>
  {#if card.within}
    <span
      class="type-meta line-clamp-2 wrap-anywhere px-space-1 text-tx-2"
      data-files-within>{@render within()}</span
    >
  {/if}
{/snippet}

{#snippet listRow()}
  {@const said = !!artifact.pending?.pending[0] || !!artifact.promoted}
  <!-- Its kind's glyph in the lead column, the dot just off the glyph's
       top-right corner, clear of its ink. -->
  <span
    class="relative grid size-row-compact flex-none place-items-center text-tx-2"
    data-box
    style:--dot-at={"calc((var(--spacing-row-compact) - var(--spacing-icon-md)) / 2 - calc(var(--spacing) * 1.5))"}
  >
    <Glyph aria-hidden="true" class="size-icon-md" />
    {#if artifact.pending}{@render needsDot()}{/if}
  </span>
  <span class="flex min-w-0 flex-auto flex-col">
    <span data-slot="name" class="type-label min-w-0 truncate"
      >{artifact.title}</span
    >
    {#if said}
      <span
        class="type-meta flex min-w-0 gap-space-1 whitespace-nowrap text-tx-2"
        >{@render metaParts(false)}</span
      >
    {/if}
    {#if card.within}
      <span class="type-meta truncate text-tx-2" data-files-within
        >{@render within()}</span
      >
    {/if}
  </span>
  <span class="num type-meta flex-none whitespace-nowrap text-tx-2">{age}</span>
{/snippet}

{#if view === "list"}
  {@render listRow()}
{:else}
  {@render cardFace()}
{/if}
