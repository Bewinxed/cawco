<script lang="ts">
  /**
   * The Comments card (CommentsCard) in a frame of its own
   * (CommentsCard.stories.ts): the real side card (SideSurface) beside a
   * page, its head's glass holding Reload and Comments, the card hung open
   * from the glass's Comments item down to the side card's foot, as a
   * preview's head hangs it. Stand-in comments, no store read; the card is
   * portaled as every BarCard is, standing on the glass by CSS anchor
   * positioning.
   */
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconChat, IconRefresh } from "#lib/icons.js";
  import { HEAD_PRIORITY } from "../side/head";
  import SideSurface from "../side/SideSurface.svelte";
  import CommentsCard from "./CommentsCard.svelte";

  let {
    comments,
  }: {
    /** The comments the card lists: who wrote each, and its words. */
    comments: readonly { who: string; words: string }[];
  } = $props();

  let panel = $state<HTMLElement | undefined>(undefined);
  let open = $state(true);
</script>

{#snippet reloadBar()}
  <BarItem icon={IconRefresh} label="Reload" tip={false} />
{/snippet}
{#snippet reloadMenu()}
  <DropdownMenu.Item><IconRefresh /><span>Reload</span></DropdownMenu.Item>
{/snippet}
{#snippet commentsBar()}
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
{/snippet}
{#snippet commentsMenu()}
  <DropdownMenu.Item><IconChat /><span>Comments</span></DropdownMenu.Item>
{/snippet}

<div class="flex h-190 max-h-dvh w-full bg-bg-2 p-space-4">
  <div class="ms-auto flex w-full max-w-measure min-w-0 flex-col">
    <SideSurface
      items={[
        {
          key: "comments",
          priority: HEAD_PRIORITY.comments,
          bar: commentsBar,
          menu: commentsMenu,
        },
        {
          key: "reload",
          priority: HEAD_PRIORITY.reload,
          bar: reloadBar,
          menu: reloadMenu,
        },
      ]}
      label="Preview"
      of="preview"
      onclose={() => undefined}
      placement="beside"
      title="Pricing page"
      bind:section={panel}
    >
      <div class="size-full bg-bg-2"></div>
    </SideSurface>
  </div>
</div>
