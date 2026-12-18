<script lang="ts">
  /**
   * The sidebar meter's one row (Runway): the next five hours as a dot
   * matrix, a row of dots per Claude account in its colour, bright while new
   * sessions start on it and dim while it waits, and beside it how long they
   * can start, or when an account is back. Pointing at a lane names its
   * account (DotLanes). With no Claude account, what the plans have left.
   */
  import { HOUR_MS } from "@cawco/core/time";
  import { usageMeterWords } from "@cawco/core/words/usage-meter";
  import {
    DotLane,
    DotLanes,
    type LaneRun,
  } from "#lib/components/ui/dot-chart/index.js";
  import RunwayBars from "./RunwayBars.svelte";
  import {
    type Charge,
    chargeSaid,
    type LaneStretch,
    type MeterLook,
    shortNames,
  } from "./runway";

  /** Less than this left is worth a look: the phrase takes the warning ink. */
  const SOON_MS = HOUR_MS;

  let {
    charges = null,
    look = "bars",
    lanes,
    phrase,
    out = false,
    lastsMs = null,
    quiet = false,
  }: {
    /** What is left on each account, drawn in place of a lane per account. */
    charges?: Charge[] | null;
    /** How the charges are drawn. */
    look?: MeterLook;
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

  /** The tank: each account's share of it, what is left end to end, then what is used. */
  const tank = $derived.by((): LaneRun[] => {
    const all = charges ?? [];
    let at = 0;
    const runs = all.map((one) => {
      const from = at;
      at += one.left / 100 / all.length;
      return {
        color: one.color,
        dim: one.blocked !== null,
        from,
        live: one.running,
        to: at,
      };
    });
    return [...runs, { color: null, from: at, to: 1 }];
  });
  /** The tag of the account new sessions go to, where one does. */
  const carrierTag = $derived.by(() => {
    const all = charges ?? [];
    const at = all.findIndex((one) => one.carrying);
    return at === -1 ? null : shortNames(all.map((one) => one.name))[at];
  });
  const sayTank = (run: LaneRun) => {
    const all = charges ?? [];
    const one = run.color === null ? undefined : all[tank.indexOf(run)];
    if (one) {
      return { title: one.name, label: chargeSaid(one, phrase) };
    }
    const left = all.reduce((sum, { left: share }) => sum + share, 0);
    return {
      title: usageMeterWords.together,
      label: `${usageMeterWords.left(`${Math.round(left / all.length)}%`)}\n${phrase}`,
    };
  };
</script>

<span class="flex min-h-row-compact w-full min-w-0 items-center gap-items">
  {#if charges && look === "bars"}
    <RunwayBars {charges} {phrase} {quiet} />
  {:else if charges}
    <span class="min-w-0 flex-1"
      ><DotLane {quiet} runs={tank} say={sayTank} /></span
    >
    {#if carrierTag}
      <!-- The account new sessions go to, by its tag. -->
      <span class="num flex-none type-meta text-tx">{carrierTag}</span>
    {/if}
  {:else if lanes.length > 0}
    <span class="min-w-0 flex-1"
      ><DotLanes
        {lanes}
        {quiet}
        reach="row"
        rows={lanes.length < 3 ? 2 : 1}
      /></span
    >
  {/if}
  {#if !charges}
    <span
      class="num min-w-0 type-meta whitespace-nowrap text-tx data-soon:text-caution data-out:text-danger"
      data-out={out || undefined}
      data-soon={(!out && lastsMs !== null && lastsMs < SOON_MS) || undefined}
      >{phrase}</span
    >
  {/if}
</span>
