<script lang="ts">
  /**
   * The head over one thing opened in the pane (HIG, Toolbars: Back at the
   * leading edge, the title after it, the actions on the view trailing):
   * Back to where it was opened from, its name, what it is (the page's
   * address, a file's folder and its lines changed), and its one action.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconChevronLeft } from "#lib/icons.js";

  let {
    title,
    sub,
    onback,
    actions,
  }: {
    title: string;
    /** What it is, under its name. */
    sub?: Snippet;
    /** Back to the kinds; none where the pane shows nothing else (a tab of its own). */
    onback?: () => void;
    actions?: Snippet;
  } = $props();
</script>

<div
  class="flex min-w-0 flex-none items-center gap-space-2 px-space-4 py-space-2"
  data-slot="side-item-head"
>
  {#if onback}
    <Button
      aria-label={words.back}
      icon={IconChevronLeft}
      onclick={onback}
      size="icon-sm"
      tone="quiet"
      variant="ghost"
    />
  {/if}
  <div class="flex min-w-0 flex-auto flex-col gap-space-1">
    <span class="truncate type-label text-tx">{title}</span>
    {#if sub}
      <span class="flex min-w-0 items-center gap-space-2 type-meta text-tx-2"
        >{@render sub()}</span
      >
    {/if}
  </div>
  {@render actions?.()}
</div>
