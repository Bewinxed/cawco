<script lang="ts">
  /**
   * A project's Who decides head: the title, the lede counting the kinds the
   * project handed over itself with the way to put them all back, and the
   * legend for the tiles' scope glyphs. Props in, the put-back out.
   */
  import { decidesWords } from "@cawco/core/words/decides";
  import { IconFolder, IconGlobe } from "#lib/icons.js";

  let {
    name,
    own,
    asking,
    onputback,
  }: {
    /** The project's name. */
    name: string;
    /** The kinds this project set itself. */
    own: string[];
    /** A write the hub has not answered: the put-back waits on it. */
    asking: boolean;
    /** Puts every one of `own` back on the fleet's choice. */
    onputback: () => void;
  } = $props();
</script>

<header class="flex min-w-0 flex-col gap-space-2">
  <h1 class="m-0 type-title text-balance text-tx wrap-anywhere">
    {decidesWords.title(name)}
  </h1>
  <p class="m-0 type-body text-pretty text-tx-2">
    {own.length === 0
      ? decidesWords.follows(name)
      : decidesWords.except(name, own.length)}
    {#if own.length > 0}
      <button
        aria-disabled={asking || undefined}
        class="text-accent underline underline-offset-2 can-hover:hover:not-aria-disabled:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid rounded-xs aria-disabled:text-tx-2"
        onclick={() => {
          if (!asking) {
            onputback();
          }
        }}
        type="button">{decidesWords.putAllBack(own.length)}</button
      >
    {/if}
  </p>
  <ul
    class="m-0 flex list-none flex-wrap items-center gap-x-space-4 gap-y-space-1 p-0 type-meta text-tx-2"
  >
    <li class="mark-line flex items-center gap-x-space-1">
      <IconGlobe aria-hidden="true" class="size-icon-16" />
      <span>{decidesWords.followsFleet}</span>
    </li>
    <li class="mark-line flex min-w-0 items-center gap-x-space-1">
      <IconFolder aria-hidden="true" class="size-icon-16 flex-none" />
      <span class="wrap-anywhere">{decidesWords.own(name)}</span>
    </li>
  </ul>
</header>
