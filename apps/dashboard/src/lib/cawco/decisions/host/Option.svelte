<!--
  One option: a cell of its card's options on the rows they share (a
  subgrid), so every name, what happens next and media start on one line
  across the columns. A pictured option left alone on its card's last row spans it
  (Decision.svelte `lone`), on the first column's edge. Its words are the
  kit's option tile (ui/option-group `tiles`, the tile the reply's Pick
  draws): its first row its keycap (its place in its decision, drawn only
  where there is a keyboard to press it, as Send's keys are) and its name;
  under it, on a row every option of the card shares, its Recommended,
  Current and Can't be undone badges; then
  what happens next if it is picked (core ask-card.ts's option: one
  sentence, its downside in it), in its row of the card's. A page written
  before 2026-12-07 says that in its line and its cost, read as one (core
  decisions.ts `nextOfOption`); its builds is not drawn. The tile spans its
  words' rows (a subgrid of the cell's), so a press anywhere on its words
  picks. The overlay stores a press on its `data-option` (pick.ts) and the
  group draws it chosen. The pick is named by its name alone, and what
  happens next and its badges are its description. Words that name a `cawco:`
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
  import { nextOfOption } from "@cawco/core/decisions";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { getContext, setContext } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import { OptionGroupItem } from "#lib/components/ui/option-group/index.js";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import {
    MEDIA_WIDTHS,
    type MediaWidths,
    PIECE_NAME,
    type PieceNames,
  } from "./page.svelte.js";
  import Words from "./Words.svelte";
  import { plainOf, runsOf } from "./words";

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
        marks: number;
        next: number;
        media: number;
        span: number;
      })
    | undefined
  >("decision-rows");
  const id = $derived(String(props.id ?? ""));
  /** What happens next if it is picked, as one sentence or two. */
  const next = $derived(
    nextOfOption({
      next: typeof props.next === "string" ? props.next : "",
      cost: typeof props.cost === "string" ? props.cost : "",
    })
  );
  const irreversible = $derived(props.irreversible === true);
  /** What happens next's type. */
  const NEXT_LOOK =
    "type-body min-w-0 max-w-measure text-pretty text-tx wrap-anywhere";
  /** Its media name themselves by its label (page.svelte.ts `pieceName`). */
  setContext<PieceNames>(PIECE_NAME, () => plainOf(String(props.label ?? id)));
  const keycap = $derived((order?.().indexOf(id) ?? -1) + 1);
  const media = $derived(Array.isArray(props.media) ? props.media : []);
  const decision = getContext<(() => string) | undefined>("decision-id");
  /** Its parts' ids, from its decision's id and its own: a pin or ink anchored to one holds across revisions. */
  const uid = $derived(`option-${decision?.() ?? ""}--${id}`);
  const described = $derived(
    [
      next ? `${uid}-next` : "",
      props.recommended === true ? `${uid}-tag` : "",
      props.current === true ? `${uid}-now` : "",
      irreversible ? `${uid}-once` : "",
    ]
      .filter(Boolean)
      .join(" ") || undefined
  );
  const at = $derived(rows?.() ?? { marks: 2, next: 3, media: 4, span: 4 });
  /** The rows its tile spans: its name's, its marks' and the words row the card has. */
  const words = $derived(Math.max(1, at.marks, at.next));
  const marked = $derived(
    props.recommended === true || props.current === true || irreversible
  );
</script>

<!-- What happens next, on its row of the card's. Plain words stand in the tile; words naming a `cawco:` reference stand over the tile's row on its text edge (the tile's own transparent edge, `--border-w`, and its side room, `px-tile-px`), passing every press but their references' to the tile. -->
{#snippet optionPart(
  part: "next",
  text: unknown,
  look: string,
  linked: boolean
)}
  {#if text}
    {@const said = String(text)}
    {#if runsOf(said).some((run) => "href" in run) === linked}
      <span
        class={[
          look,
          "row-start-(--row)",
          linked &&
            "pointer-events-none relative z-3 col-start-1 border-x-(length:--border-w) border-transparent px-tile-px [&_button]:pointer-events-auto",
        ]}
        id="{uid}-{part}"
        style:--row={at[part]}><Words text={said} /></span
      >
    {/if}
  {/if}
{/snippet}

{#snippet parts(linked: boolean)}
  {@render optionPart("next", next, NEXT_LOOK, linked)}
{/snippet}

<div
  class="grid min-w-0 row-span-(--span) grid-rows-subgrid gap-y-space-2 group-data-lone/options:last:col-span-full"
  data-slot="option-cell"
  style:--span={at.span}
>
  <!-- The tile spans its words' rows, the card's rows shared by subgrid. -->
  <OptionGroupItem
    aria-describedby={described}
    aria-labelledby="{uid}-label"
    class="row-span-(--words)"
    data-option={id}
    digit={keycap > 0 && keycap < 10 ? keycap : undefined}
    id="{uid}-chip"
    style="--words: {words}"
    value={id}
  >
    <span class="flex min-w-0 items-center gap-x-space-2">
      {#if keycap > 0}<Kbd
          aria-hidden="true"
          data-box
          look="keycap"
          reach="keyboard">{keycap}</Kbd
        >{/if}<span
        class="min-w-0 text-pretty wrap-anywhere type-label"
        id="{uid}-label"><Words still text={String(props.label ?? id)} /></span
      >
    </span>
    <!-- Its marks on their own row of the card's (`marks`), under its name
         in every option alike, so names, marks and what happens next line
         up across the options whatever a mark's length. -->
    {#if marked}
      <span
        class="row-start-(--row) flex flex-wrap items-center gap-space-1"
        data-slot="option-marks"
        style:--row={at.marks}
      >
        {#if props.recommended === true}
          <Badge id="{uid}-tag" variant="brand"
            ><span>{decisionsWords.recommended}</span></Badge
          >
        {/if}
        {#if props.current === true}
          <Badge id="{uid}-now"><span>{decisionsWords.current}</span></Badge>
        {/if}
        {#if irreversible}
          <Badge id="{uid}-once" variant="fail"
            ><span>{decisionsWords.irreversible}</span></Badge
          >
        {/if}
      </span>
    {/if}
    {@render parts(false)}
  </OptionGroupItem>
  {@render parts(true)}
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
