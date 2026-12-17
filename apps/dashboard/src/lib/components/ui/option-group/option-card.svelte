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
   * Compact (`compact`, the tracks it then stands on): where the card's
   * room holds no two pictures at the width they are read at
   * (`--container-tiles-pair`, measured on the card itself, so a pick
   * written for a desk reads on a phone and in a narrow panel alike), each
   * option shows a smaller picture with its open act on it and keeps its
   * name, its line left out (`data-slot="option-line"`). A compact card
   * whose pick is still asked shows one Open to decide (`ondecide`, the
   * kit Button in the primary role) under its options, which opens the
   * pick full size where it is decided. Options in words never go compact:
   * they stand in no card.
   */
  import { commonWords } from "@cawco/core/words/common";
  import type { Snippet } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { cn } from "#lib/utils.js";
  import OptionGroup from "./option-group.svelte";

  const primary = claimPrimary();

  let {
    value = $bindable([]),
    question,
    labelledby,
    tracks,
    compact,
    ondecide,
    multiple = false,
    readonly = false,
    class: className,
    children,
    foot,
    ...rest
  }: {
    value?: string[];
    /** What the pick asks, heading the card; leave it out where a line outside the card already asks it (`labelledby`). */
    question?: string;
    /** The id of what asks the pick, where the card carries no question of its own. */
    labelledby?: string;
    /** The grid's tracks (tiles.ts `tileTracks`). */
    tracks: string;
    /** The tracks of its compact form, where its room holds no two pictures at their reading width; none: it never goes compact. */
    compact?: string;
    /** Open to decide, in its compact form, while the pick is still asked: the pick opened full size where it is decided. */
    ondecide?: () => void;
    multiple?: boolean;
    /** A record of a pick already made: read as it stands, changed by no press. */
    readonly?: boolean;
    class?: string;
    /** The options: OptionShown each. */
    children: Snippet;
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
    <p
      class="m-0 max-w-measure type-label text-balance text-tx wrap-anywhere"
      id="{uid}-question"
    >
      {question}
    </p>
  {/if}
  <OptionGroup
    {...rest}
    aria-labelledby={question ? `${uid}-question` : labelledby}
    class={["w-full option-card-tiles", compact && "option-card-compact"]}
    layout="tiles"
    {multiple}
    {readonly}
    rows="shown"
    style="--tiles-wide: {tracks}; --tiles-compact: {compact ?? tracks}"
    bind:value
  >
    {@render children()}
  </OptionGroup>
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
