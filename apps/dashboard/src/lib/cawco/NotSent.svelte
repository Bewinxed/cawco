<script lang="ts">
  /**
   * That what the person wrote reached no session, and why, under it: a
   * page's comment (PinCard) or a task's (ActivityStream). Held on its
   * project (core held-sends.ts) it goes by itself, so no try again stands
   * beside it; while it waits on Caw his switch does (`wake`, CawWake).
   */
  import type { HeldSends } from "@cawco/core/held-sends";
  import { notSent } from "@cawco/core/words/held-sends";
  import type { Snippet } from "svelte";

  let {
    why,
    held = null,
    wake,
    children,
  }: {
    /** What it waits for, or what refused it, in sentences of its own. */
    why: string;
    /** What it waits for on its project; null when it is not held there. */
    held?: HeldSends | null;
    /** The switch that wakes Caw. */
    wake?: Snippet;
    /** What he can do about one not held: Try again. */
    children?: Snippet;
  } = $props();
</script>

<div
  data-slot="not-sent"
  data-not-sent=""
  class="flex shrink-0 flex-wrap items-baseline gap-x-items gap-y-inside type-meta"
>
  <p class="m-0 min-w-0 text-pretty wrap-anywhere text-danger" role="status">
    {notSent(why)}
  </p>
  {#if held?.cause === "asleep" && wake}
    <div class="basis-full">{@render wake()}</div>
  {:else if held === null}
    {@render children?.()}
  {/if}
</div>
