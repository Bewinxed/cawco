<script lang="ts">
  /**
   * Tune's Controls face as it stands beside the drawing (TuneFace, its
   * states in TuneFace.stories.ts): the real face on a real TuneSession
   * (TuneFaceSeeded), drawn anew for each state picked, in the glass card
   * the design graph raises it in, at the graph's room for it and below the
   * graph's own head, where the graph places it.
   */
  import type { TuneScope } from "@cawco/core/stage-tune";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import TuneFaceSeeded from "./TuneFaceSeeded.svelte";
  import type { TileBlocked } from "./tune-fixtures";
  import type { FieldKey, TuneStatus } from "./tune-session.svelte";

  let props: {
    /** The element chosen as the page opens; none for a face that waits for a click. */
    chosen?: "tile" | "retry" | null;
    /** Which of the tile's values the trace can't write. */
    blocked?: TileBlocked;
    /** His steps on the chosen element, by field, by token. */
    moved?: Partial<Record<FieldKey, string>>;
    /** His steps on the other element, chosen before: the foot counts them. */
    movedBefore?: Partial<Record<FieldKey, string>>;
    /** What a change moves on the chosen element. */
    scope?: TuneScope;
    /** What the last keep or ask said. */
    status?: TuneStatus | null;
    /** The page couldn't choose what was clicked: its words. */
    refusal?: string | null;
    /** A click chose this element, which the page reads now. */
    reading?: string | null;
  } = $props();

  /** The state picked: a new one seeds the face afresh. */
  const seed = $derived(JSON.stringify(props));
</script>

<div
  class="flex h-dvh items-start justify-end bg-surface-page px-space-3 pt-(--top) pb-space-3"
  style:--top="calc(var(--spacing-space-3) + var(--stage-room, 0px))"
>
  <div
    class={[
      floatingSurface({ motion: "pop" }),
      "flex max-h-full w-c-graph-room min-h-0 max-w-full flex-col overflow-hidden p-space-3",
    ]}
    data-slot="graph-rising"
  >
    {#key seed}
      <TuneFaceSeeded {...props} />
    {/key}
  </div>
</div>
