<!--
  One option: a cell of its card's options on the rows they share (a
  subgrid), so every name, line and media starts on one line across
  the columns. Its words are the
  kit's option tile (ui/option-group `tiles`, the tile the reply's Pick
  draws): its first row its keycap (its place in its decision, drawn only
  where there is a keyboard to press it, as Send's keys are), its name and
  the Recommended and Current badges trailing it; then its line (what
  happens next if it is picked, and that it can't be undone when it can't:
  option-line.ts), in its row of the card's, the writer's own sentence
  with no label before it. The tile spans its words' rows (a
  subgrid of the cell's), so a press anywhere on its words picks. The
  overlay stores a press on its `data-option` (pick.ts) and the group draws
  it chosen. The pick is named by its name alone, and its line and
  badges are its description. Words that name a `cawco:`
  reference stand over the tile in its row, their references pressed for
  themselves (a control holds no control), every other word letting the
  press through to the tile under it. Its media (its design, drawn live)
  stand in their own rows under the tile, outside the pick, so a click, a
  hover or a scroll in them is the embed's own and never picks; a Preview,
  drawing or diagram stands at its real size and its well tells the card
  its width, which lays the options out by it; a picture fits the option's
  column, and pressed opens over the page at its own size (Image.svelte);
  each piece on a row of its own, the row every option's piece at that
  place shares, so two designs shown a state per piece compare state
  beside state.
-->
<script lang="ts">
  import { plainReferences } from "@cawco/core/reference-faces";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { getContext, setContext } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import { OptionGroupItem } from "#lib/components/ui/option-group/index.js";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import { optionLineOf } from "./option-line";
  import {
    decisionHost,
    MEDIA_WIDTHS,
    type MediaWidths,
    PIECE_HOLDER,
    PIECE_NAME,
    type PieceNames,
  } from "./page.svelte.js";
  import Words from "./Words.svelte";
  import { runsOf } from "./words";

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    id: unknown;
    label: unknown;
    next?: unknown;
    recommended?: unknown;
    media?: unknown[];
    cost?: unknown;
    current?: unknown;
    irreversible?: unknown;
  }> = $props();

  const order = getContext<(() => string[]) | undefined>("decision-options");
  // Its media's wells tell the card their real widths as an option's: the
  // options' pitch is the widest of them (Decision.svelte).
  setContext(
    MEDIA_WIDTHS,
    getContext<MediaWidths | undefined>("decision-option-widths")
  );
  /** The rows the card's options share: each part's track, 0 where none has it. */
  const rows = getContext<
    | (() => {
        line: number;
        media: number;
        span: number;
      })
    | undefined
  >("decision-rows");
  const id = $derived(String(props.id ?? ""));
  const line = $derived(optionLineOf(props));
  /** Its media name themselves by its label (page.svelte.ts `pieceName`). */
  setContext<PieceNames>(PIECE_NAME, () =>
    plainReferences(String(props.label ?? id))
  );
  /** On the composer's card its keycap stands at the row's end, as a question's does: it shows once its key works, and its room is no indent of the name. */
  const capEnds = decisionHost().bare;
  const keycap = $derived((order?.().indexOf(id) ?? -1) + 1);
  const media = $derived(Array.isArray(props.media) ? props.media : []);
  const decision = getContext<(() => string) | undefined>("decision-id");
  /** Its parts' ids, from its decision's id and its own: a pin or ink anchored to one holds across revisions. */
  const uid = $derived(`option-${decision?.() ?? ""}--${id}`);
  setContext(PIECE_HOLDER, () => uid);
  const described = $derived(
    [
      line ? `${uid}-line` : "",
      props.recommended === true ? `${uid}-tag` : "",
      props.current === true ? `${uid}-now` : "",
    ]
      .filter(Boolean)
      .join(" ") || undefined
  );
  const at = $derived(rows?.() ?? { line: 2, media: 3, span: 3 });
  /** The rows its tile spans: its name's and every words row the card has. */
  const words = $derived(Math.max(1, at.line));
</script>

<!-- The keycap stands in a cell one line tall, so it is centred on the name's first line however many the name runs to. -->
{#snippet cap()}
  {#if keycap > 0}
    <span class="mark-cell type-label coarse:hidden"
      ><Kbd aria-hidden="true" data-box look="keycap" reach="keyboard"
        >{keycap}</Kbd
      ></span
    >
  {/if}
{/snippet}

<!-- Its line, on its row of the card's. Plain words stand in the tile; words holding a `cawco:` reference or a link stand over the tile's row on its text edge (the tile's own transparent edge, `--border-w`, and its side room, `px-inset`; its foot too, `pb-inset`), passing every press but their references' and links' to the tile. -->
{#snippet lineWords(linked: boolean)}
  {#if line && runsOf(line).some((run) => !("text" in run)) === linked}
    <span
      class={[
        "type-body min-w-0 max-w-measure text-pretty text-tx wrap-anywhere row-start-(--row)",
        "me-auto w-full justify-self-stretch",
        linked &&
          "pointer-events-none relative z-3 col-start-1 border-x-(length:--border-w) border-b-(length:--border-w) border-transparent px-inset pb-inset [&_:is(a,button)]:pointer-events-auto",
      ]}
      dir="auto"
      id="{uid}-line"
      style:--row={at.line}><Words text={line} /></span
    >
  {/if}
{/snippet}

<div
  class="grid min-w-0 row-span-(--span) grid-rows-subgrid gap-y-items"
  data-slot="option-cell"
  style:--span={at.span}
>
  <!-- The tile spans its words' rows, the card's rows shared by subgrid, from the first: placed, as the words over it are, or the grid places it clear of them, under the row they hold. -->
  <OptionGroupItem
    aria-describedby={described}
    aria-labelledby="{uid}-label"
    class="col-start-1 row-start-1 row-span-(--words)"
    data-option={id}
    digit={keycap > 0 && keycap < 10 ? keycap : undefined}
    id="{uid}-chip"
    style="--words: {words}"
    value={id}
  >
    <!-- The name sets the row's direction, the keycap standing on its start, or at its end (`capEnds`). -->
    <span
      class="flex w-full min-w-0 items-start gap-x-items justify-self-stretch"
      dir="auto"
    >
      <span
        class="flex min-w-0 flex-auto flex-wrap items-start justify-between gap-x-items gap-y-inside"
      >
        <span class="flex min-w-0 items-start gap-x-items type-label">
          {#if !capEnds}{@render cap()}{/if}
          <span class="min-w-0 text-pretty wrap-anywhere" id="{uid}-label"
            ><Words still text={String(props.label ?? id)} /></span
          >
        </span>
        {#if props.recommended === true || props.current === true}
          <span class="flex flex-wrap items-center gap-inside">
            {#if props.recommended === true}
              <Badge id="{uid}-tag" variant="brand"
                ><span>{decisionsWords.recommended}</span></Badge
              >
            {/if}
            {#if props.current === true}
              <Badge id="{uid}-now"><span>{decisionsWords.current}</span></Badge
              >
            {/if}
          </span>
        {/if}
      </span>
      {#if capEnds}{@render cap()}{/if}
    </span>
    {@render lineWords(false)}
  </OptionGroupItem>
  {@render lineWords(true)}
  {#each media as piece, place (place)}
    <!-- Each piece on its own row, shared with every option's piece at the same place (Decision.svelte `rows`): a state beside the same state. -->
    <div
      class="row-start-(--row) flex min-w-0 flex-col"
      data-slot="option-media"
      style:--row={at.media + place}
    >
      {@render renderNode(piece)}
    </div>
  {/each}
</div>
