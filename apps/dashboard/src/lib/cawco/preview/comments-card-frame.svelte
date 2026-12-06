<script lang="ts">
  /**
   * The Comments card (CommentsCard) in a frame of its own
   * (CommentsCard.stories.ts): a side card as SideSurface stands it (a
   * panel one step above the page, `rise("panel")`, its head's glass a
   * `form="group"` BarGlass in its `side-head`), the card hung open from
   * the glass's Comments item down to the side card's foot, as a
   * preview's head hangs it. Stand-in comments, no store read; the card is
   * portaled as every BarCard is, standing on the glass by CSS anchor
   * positioning.
   */
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { rise } from "#lib/components/ui/elevated/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { IconChat, IconRefresh } from "#lib/icons.js";
  import CommentsCard from "./CommentsCard.svelte";

  let {
    comments,
  }: {
    /** The comments the card lists: who wrote each, and its words. */
    comments: readonly { who: string; words: string }[];
  } = $props();

  /** The side card's step, as SideSurface takes it. */
  const sideLevel = rise("panel");
  let panel = $state<HTMLElement | undefined>(undefined);
  let open = $state(true);
</script>

<div class="@container/shell w-full bg-bg-2 p-space-4 contain-layout">
  <section
    bind:this={panel}
    style:--side-room="var(--spacing-bar-band)"
    aria-label="Preview"
    class={floatingSurface({
      class:
        "relative ms-auto flex h-190 max-h-dvh w-full max-w-measure flex-col overflow-hidden rounded-pane p-0",
    })}
    data-level={sideLevel}
  >
    <div
      class="flex h-(--side-room) items-center justify-end gap-space-1 px-bar-inset"
      data-slot="side-head"
    >
      <BarGlass form="group">
        <BarItem icon={IconRefresh} label="Reload" tip={false} />
        <CommentsCard
          label="Comments"
          onOpenChange={(next) => {
            open = next;
          }}
          {open}
          {panel}
        >
          {#snippet trigger(props)}
            <BarItem icon={IconChat} label="Comments" {props} tip={false} />
          {/snippet}
          <ol class="m-0 flex list-none flex-col gap-space-3 p-space-3">
            {#each comments as comment, index (index)}
              <li class="flex flex-col gap-space-1">
                <span class="type-label text-tx">{comment.who}</span>
                <p class="m-0 type-body text-tx-2">{comment.words}</p>
              </li>
            {/each}
          </ol>
        </CommentsCard>
      </BarGlass>
    </div>
    <div class="min-h-0 flex-1 bg-bg-2"></div>
  </section>
</div>
