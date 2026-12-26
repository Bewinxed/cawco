<script lang="ts">
  /**
   * The mark of a question whose subject is being changed (core
   * changing.ts), wherever one stands: the live mark of work under way, or
   * the hourglass, still, where nobody is at work and it only waits. What it
   * means is said beside it or by what holds it.
   */
  import type { ChangingQuestion } from "@cawco/core/changing";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconHourglass } from "#lib/icons.js";

  let { state }: { state: ChangingQuestion["state"] } = $props();
</script>

{#if state === "working"}
  <LiveDot data-slot="glyph" size="md" status="working" />
{:else}
  <IconHourglass
    aria-hidden="true"
    class="size-icon-16 flex-none text-tx-2"
    data-slot="glyph"
  />
{/if}
