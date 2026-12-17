<script lang="ts">
  /**
   * The sidebar meter's one row (Runway): the next five hours as a dot
   * matrix, a row of dots per Claude account in its colour, bright while new
   * sessions start on it and dim while it waits, and beside it how long they
   * can start, or when an account is back. Pointing at a lane names its
   * account (DotLanes). With no Claude account, what the plans have left.
   */
  import { HOUR_MS } from "@cawco/core/time";
  import { DotLanes } from "#lib/components/ui/dot-chart/index.js";
  import type { LaneStretch } from "./runway";

  /** Less than this left is worth a look: the phrase takes the warning ink. */
  const SOON_MS = HOUR_MS;

  let {
    lanes,
    phrase,
    out = false,
    lastsMs = null,
    quiet = false,
  }: {
    lanes: {
      color: string;
      id: string;
      stretches: LaneStretch[];
      tip?: { label: string; title: string };
    }[];
    phrase: string;
    /** Nothing can start now. */
    out?: boolean;
    /** How long new sessions can start, where that ends inside the five hours. */
    lastsMs?: number | null;
    /** Its list stands open, with every name in it. */
    quiet?: boolean;
  } = $props();
</script>

<span class="flex min-h-row-compact w-full min-w-0 items-center gap-space-3">
  {#if lanes.length > 0}
    <span class="min-w-0 flex-1"
      ><DotLanes
        {lanes}
        {quiet}
        reach="row"
        rows={lanes.length < 3 ? 2 : 1}
      /></span
    >
  {/if}
  <span
    class="num min-w-0 type-meta whitespace-nowrap text-tx data-soon:text-caution data-out:text-danger"
    data-out={out || undefined}
    data-soon={(!out && lastsMs !== null && lastsMs < SOON_MS) || undefined}
    >{phrase}</span
  >
</span>
