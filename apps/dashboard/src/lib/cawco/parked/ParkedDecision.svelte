<script lang="ts" module>
  import type { OptionPieceName } from "@cawco/core/option-pieces";
  import Badge from "../decisions/host/Badge.svelte";
  import Column from "../decisions/host/Column.svelte";
  import Diagram from "../decisions/host/Diagram.svelte";
  import Dials from "../decisions/host/Dials.svelte";
  import Image from "../decisions/host/Image.svelte";
  import Row from "../decisions/host/Row.svelte";
  import Text from "../decisions/host/Text.svelte";
  import type { OpenUIComponent } from "../views/openui/OpenUiRenderer.svelte";

  /** The decision library's component of each piece that needs nothing of the hub to draw. */
  const PIECES: Record<
    Exclude<OptionPieceName, "Canvas" | "Preview">,
    OpenUIComponent
  > = { Badge, Column, Dials, Diagram, Image, Row, Text };
</script>

<script lang="ts">
  /**
   * A decision page's card as the composer parks it: the page's own
   * Decision and Option (decisions/host), each option showing what it shows
   * on its page and the options what they share under them (core parked.ts
   * `ParkedCard`), drawn by the page's own
   * piece of each kind. A canvas and a live preview follow the hub's word
   * on what they show (`piece`, CardPiece); a picture is served from the
   * hub. The card's host (page.svelte.ts `DecisionHost`) is whoever parks
   * it (transcript/ParkedPrompt).
   */
  import {
    type CanvasPiece,
    leavesOf,
    type PreviewPiece,
  } from "@cawco/core/option-pieces";
  import type { ParkedCard } from "@cawco/core/parked";
  import { type Snippet, setContext } from "svelte";
  import { theme } from "#lib/theme.svelte.js";
  import {
    cardProps,
    isOptionNode,
    isPieceNode,
  } from "../decisions/host/card-props";
  import Decision from "../decisions/host/Decision.svelte";
  import Option from "../decisions/host/Option.svelte";
  import {
    PREVIEW_SOURCE,
    type PreviewSource,
    type ServedPicture,
  } from "../decisions/host/page.svelte";
  import { cardShared, cardShows } from "./card-row";

  let {
    item,
    piece,
  }: {
    item: ParkedCard;
    /** A canvas or a live preview the card or an option shows. */
    piece: Snippet<[ParkedCard, CanvasPiece | PreviewPiece]>;
  } = $props();

  const drawn = $derived(
    cardProps(item.card, cardShows(item), cardShared(item))
  );

  /** Each picture it and its options show, by the file its Image names. */
  const pictures = $derived.by(() => {
    const held = new Map<string, ServedPicture>();
    for (const one of leavesOf([
      ...Object.values(item.shows).flat(),
      ...item.shared,
    ])) {
      if (one.piece === "Image" && one.src) {
        held.set(one.file, {
          src: one.src,
          size: one.size && {
            width: one.size.w,
            height: one.size.h,
            scale: 1,
          },
        });
      }
    }
    return held;
  });
  setContext<PreviewSource>(PREVIEW_SOURCE, {
    // Pictures alone read this one: a canvas and a preview stand under a
    // source of their own (graph/FollowedDrawing), which finds their media
    // and tells the hub the shape each preview drew.
    media: () => undefined,
    picture: (file) => pictures.get(file),
    scheme: () => theme.resolved,
    tellShape: () => undefined,
  });
</script>

<!-- What the card and its options hand down to draw: each node, as the page's renderer draws it. -->
{#snippet node(value: unknown)}
  {#if Array.isArray(value)}
    {#each value as one, at (at)}
      {@render node(one)}
    {/each}
  {:else if isOptionNode(value)}
    <Option props={value.props} renderNode={node} />
  {:else if isPieceNode(value)}
    {const shown = $derived(value.props)}
    {#if shown.piece === "Canvas" || shown.piece === "Preview"}
      {@render piece(item, shown)}
    {:else}
      {const Piece = $derived(PIECES[shown.piece])}
      <Piece props={shown} renderNode={node} />
    {/if}
  {/if}
{/snippet}

<Decision props={drawn} renderNode={node} />
