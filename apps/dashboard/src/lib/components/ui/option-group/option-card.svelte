<script lang="ts">
  /**
   * A pick between things drawn, as one card: the Preview's frame (a panel
   * one step above what holds it, ui/elevated's `preview`) holding the question and, under it, the options, each
   * what it shows in its own well over its bare name and line
   * (OptionShown). The one look of every such pick: a reply's Pick between
   * designs, a design's directions in a reply's Preview and in the
   * composer's parked pick, the kit's picture tiles. The owner's pick on
   * the preview pick, 2026-12-01 ("Today"), and his pin 31 there: "the card
   * should be a connected card, with the title inside, and the options".
   *
   * The question and the foot stand on the options' names' text edge: the
   * frame's padding and a bare option's text edge (theme.css `--tile-bare-text`).
   */
  import type { Snippet } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { cn } from "#lib/utils.js";
  import OptionGroup from "./option-group.svelte";

  let {
    value = $bindable([]),
    question,
    labelledby,
    tracks,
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

<Elevated
  class={cn("flex min-w-0 flex-col gap-space-3", className)}
  data-slot="option-card"
  look="preview"
>
  {#if question}
    <p
      class="m-0 max-w-measure px-(--tile-bare-text) type-label text-balance text-tx wrap-anywhere"
      id="{uid}-question"
    >
      {question}
    </p>
  {/if}
  <OptionGroup
    {...rest}
    aria-labelledby={question ? `${uid}-question` : labelledby}
    class="w-full"
    layout="tiles"
    {multiple}
    {readonly}
    rows="shown"
    style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
    bind:value
  >
    {@render children()}
  </OptionGroup>
  {#if foot}
    <div class="min-w-0 px-(--tile-bare-text)">
      {@render foot()}
    </div>
  {/if}
</Elevated>
