<script lang="ts">
  /**
   * The Comments card (CommentsCard) in a frame of its own
   * (CommentsCard.stories.ts): a side card as SideSurface stands it (a
   * panel one step above the page with a float's edge (`stands: "step"`),
   * its head's glass a
   * `form="group"` BarGlass in its `side-head`), the card open from
   * the glass's Comments item. Stand-in comments, no store read.
   */
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChat, IconRefresh } from "#lib/icons.js";
  import CommentsCard from "./CommentsCard.svelte";

  let {
    comments,
    threaded = false,
  }: {
    /** The comments the card lists: who wrote each, and its words. */
    comments: readonly { who: string; words: string }[];
    /** The first comment's thread stands open beside the list. */
    threaded?: boolean;
  } = $props();

  let open = $state(true);
</script>

{#snippet thread()}
  {#each comments as comment, index (index)}
    <span class="px-space-3 type-label text-tx">{comment.who}</span>
    <p class="m-0 px-space-3 type-body text-tx-2">{comment.words}</p>
  {/each}
{/snippet}

<div class="@container/shell w-full p-space-4 contain-layout">
  <section
    style:--side-room="var(--spacing-bar-band)"
    aria-label="Preview"
    class={floatingSurface({
      stands: "step",
      class:
        "relative ms-auto flex h-190 max-h-dvh w-full max-w-measure flex-col rounded-pane p-0",
    })}
  >
    <div
      class="flex h-bar-band items-center justify-end gap-space-1 px-bar-inset"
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
          thread={threaded ? thread : null}
          threadKey="first"
          threadLabel="Comment 1"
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
    <div
      class={wellVariants({
        flush: true,
        class: "min-h-0 flex-1 rounded-b-pane",
      })}
    ></div>
  </section>
</div>
