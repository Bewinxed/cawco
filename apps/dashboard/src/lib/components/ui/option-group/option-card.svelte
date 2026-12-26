<script lang="ts">
  /**
   * A pick between things drawn, as one card: the Preview's frame, a step
   * up off what holds it (theme.css `lift`, padded as a Preview's frame,
   * `preview-frame`), holding the question and, under it, the options, each
   * a card a step up from this one, what it shows in its well over its name
   * and line (OptionShown). The one look of every such pick: a reply's Pick between
   * designs, a design's directions in a reply's Preview and in the
   * composer's parked pick, the kit's picture tiles. The owner's pick on
   * the preview pick, 2026-12-01 ("Today"), and his pin 31 there: "the card
   * should be a connected card, with the title inside, and the options".
   *
   * The question and the foot stand on the options' frames' edge, the
   * edge of what stands under them (DESIGN.md, Alignment).
   *
   * How many stand across follows what they draw (`widest`; tiles.ts
   * `pictureShares`, theme.css `picture-tiles`): side by side at their real
   * size where the card has the room, smaller down to seven tenths where it
   * hasn't, in even rows past that; a tile no wider than its drawing needs.
   *
   * Compact (`compact`): where the card's
   * room holds no two pictures at the width they are read at
   * (`--container-tiles-pair`, measured on the card itself, so a pick
   * written for a desk reads on a phone and in a narrow panel alike), each
   * option shows a smaller picture and keeps its name, its open act beside
   * it, its line left out (`data-slot="option-line"`). A compact card
   * whose pick is still asked shows one Open to decide (`ondecide`, the
   * kit Button in the primary role) under its options, which opens the
   * pick full size where it is decided. Options in words never go compact:
   * they stand in no card.
   *
   * `within`: the pick is made inside one live drawing, whose own controls
   * are its options (a design whose story answers it), so that drawing
   * stands alone under the question in place of the options, taking the
   * presses itself, and what opens it large (`open`) stands at the end of
   * the question's line.
   */
  import { commonWords } from "@cawco/core/words/common";
  import type { Snippet } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { cn } from "#lib/utils.js";
  import OptionGroup from "./option-group.svelte";
  import OptionOpenButton, { type OptionOpen } from "./option-open.svelte";
  import { pictureShares } from "./tiles.js";

  const primary = claimPrimary();

  let {
    value = $bindable([]),
    question,
    labelledby,
    count = 1,
    widest = 0,
    compact = false,
    ondecide,
    multiple = false,
    readonly = false,
    class: className,
    children,
    within,
    open,
    foot,
    ...rest
  }: {
    value?: string[];
    /** What the pick asks, heading the card; leave it out where a line outside the card already asks it (`labelledby`). */
    question?: string | Snippet;
    /** The id of what asks the pick, where the card carries no question of its own. */
    labelledby?: string;
    /** How many options it holds; none where the pick is made `within` one drawing. */
    count?: number;
    /** Its options' widest drawing, px; 0 where none says one (pictures that fill their tile). */
    widest?: number;
    /** It goes compact where its room holds no two pictures at their reading width. */
    compact?: boolean;
    /** Open to decide, in its compact form, while the pick is still asked: the pick opened full size where it is decided. */
    ondecide?: () => void;
    multiple?: boolean;
    /** A record of a pick already made: read as it stands, changed by no press. */
    readonly?: boolean;
    class?: string;
    /** The options: OptionShown each. */
    children?: Snippet;
    /** The one live drawing the pick is made in, in place of options. */
    within?: Snippet;
    /** What that drawing opens into, large. */
    open?: OptionOpen | undefined;
    /** What stands under the options inside the card: a caption, why a pick wasn't kept. */
    foot?: Snippet;
    "data-slot"?: string;
  } = $props();

  const uid = $props.id();
</script>

<div
  class={cn(
    "@container/option-card relative flex min-w-0 flex-col gap-items steps-in rounded-lg p-inset lift",
    className
  )}
  data-slot="option-card"
>
  {#if question}
    <div class="flex min-w-0 items-start justify-between gap-items">
      <p
        class="m-0 max-w-measure type-label text-balance text-tx wrap-anywhere"
        data-slot="option-question"
        id="{uid}-question"
      >
        {#if typeof question === "string"}{question}{:else}{@render question()}{/if}
      </p>
      {#if open}
        <OptionOpenButton {...open} />
      {/if}
    </div>
  {/if}
  {#if within}
    <fieldset
      {...rest}
      class="grid min-w-0 grid-cols-1"
      aria-labelledby={question ? `${uid}-question` : labelledby}
    >
      {@render within()}
    </fieldset>
  {:else}
    <OptionGroup
      {...rest}
      aria-labelledby={question ? `${uid}-question` : labelledby}
      class={["w-full picture-tiles", compact && "option-card-compact"]}
      layout="tiles"
      {multiple}
      {readonly}
      rows="shown"
      style="--tiles-share: {pictureShares(count)};{widest > 0
        ? ` --picture-most: ${widest}px`
        : ''}"
      bind:value
    >
      {@render children?.()}
    </OptionGroup>
  {/if}
  <!-- One primary a surface: a several-answer pick's Answer is its act, so
       Open to decide stands neutral beside it. -->
  {#if compact && ondecide}
    <div
      class="hidden @max-tiles-pair/option-card:flex"
      data-slot="option-decide"
    >
      <Button
        label={commonWords.openToDecide}
        onclick={ondecide}
        size="sm"
        primary={multiple ? undefined : primary}
      />
    </div>
  {/if}
  {#if foot}
    <div class="min-w-0">
      {@render foot()}
    </div>
  {/if}
</div>
