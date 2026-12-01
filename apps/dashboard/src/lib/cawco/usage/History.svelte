<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { descriptorOf } from "@cawco/core/harness/kinds";
  import { traitsOf } from "@cawco/core/harness/traits";
  import { HOUR_MS } from "@cawco/core/time";
  /**
   * History: what each harness cost over the
   * page's range, as two small charts — one per harness, each on its own
   * scale, never one chart with two axes, because the two are not the same
   * kind of money. Hours for a window or a day, the hub's days for a week or
   * a month. Table swaps both charts for their figures.
   */
  import type { UsageHarness, UsageSummary } from "@cawco/core/usage/types";
  import { USAGE_HARNESSES } from "@cawco/core/usage/types";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import usageHistoryPlotBones from "#lib/components/ui/skeleton/bones/usage-history-plot.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { ListSwap } from "#lib/platform/motion/list-swap.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import { usageStore } from "../stores/usage.svelte";
  import { hubMidnight, money, summaryReader } from "../usage";
  import HistoryPlot from "./HistoryPlot.svelte";
  import ReadFailed from "./ReadFailed.svelte";

  type Harness = UsageHarness;

  let {
    hourly,
    since,
  }: {
    /** Hours (a window, a day) rather than days (a week, a month). */
    hourly: boolean;
    /**
     * Where the range starts for each harness: null when it has no such
     * window, undefined while that is not known yet.
     */
    since: Record<Harness, number | null | undefined>;
  } = $props();

  let view = $state<"chart" | "table">("chart");

  interface Point {
    at: number;
    cost: number;
  }

  /**
   * What the charts draw: a read together with the range it was read for, so
   * a new range keeps the old charts up until its own read lands whole.
   */
  interface Shown {
    hourly: boolean;
    series: Record<Harness, UsageSummary | null>;
    since: Record<Harness, number | null>;
  }

  const summaryOf = summaryReader();
  let shown = $state<Shown | null>(null);
  let failed = $state(false);

  const readOne = (
    harness: Harness,
    start: number | null
  ): Promise<UsageSummary | null> =>
    start === null ? Promise.resolve(null) : summaryOf(harness, "start", start);

  const reads = newestRead();
  async function read(): Promise<void> {
    const newest = reads.next();
    const { claude, opencode } = since;
    const per = hourly;
    if (claude === undefined || opencode === undefined) {
      return;
    }
    try {
      const [c, o] = await Promise.all([
        readOne("claude", claude),
        readOne("opencode", opencode),
      ]);
      if (newest()) {
        shown = {
          hourly: per,
          series: { claude: c, opencode: o },
          since: { claude, opencode },
        };
        failed = false;
      }
    } catch {
      if (newest()) {
        failed = true;
      }
    }
  }

  $effect(() => {
    detach(read(), "read");
  });

  /**
   * Every hour from the range's start to now, counted from that start (a
   * midnight in the hub's zone, or the quarter a window opened in), so each
   * hour takes four whole quarter-hour buckets in any zone.
   */
  const hoursFrom = (start: number): number[] => {
    const out: number[] = [];
    const now = Date.now();
    for (let at = start; at <= now;) {
      out.push(at);
      at += HOUR_MS;
    }
    return out;
  };

  /**
   * The hub's midnights from the range's start to today, oldest first: the
   * days every device folds spend into, the same days the spend line counts.
   */
  const hubDaysFrom = (start: number): number[] => {
    const { spend } = usageStore;
    if (!spend) {
      return [];
    }
    const out: number[] = [];
    for (let back = 0; ; back += 1) {
      const at = hubMidnight(spend, back);
      if (at < start) {
        return out;
      }
      out.unshift(at);
    }
  };

  /** Every period from the range's start to now, empty ones at zero. */
  function pointsOf(
    summary: UsageSummary | null,
    start: number | null,
    hours: boolean
  ): Point[] {
    if (!summary || start === null) {
      return [];
    }
    const periods = hours ? hoursFrom(start) : hubDaysFrom(start);
    const costs = periods.map(() => 0);
    for (const row of summary.rows) {
      const at = Number(row.key);
      // The last period that starts at or before the row's bucket.
      let i = periods.length - 1;
      while (i >= 0 && periods[i] > at) {
        i -= 1;
      }
      if (i >= 0) {
        costs[i] += row.costUsd;
      }
    }
    return periods.map((at, i) => ({ at, cost: costs[i] }));
  }

  /** Labels on the hub's clock, so a day reads the same day on every device. */
  const timeZone = $derived(usageStore.spend?.timeZone);
  const hourLabel = $derived(
    new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    })
  );
  const dayLabel = $derived(
    new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone,
    })
  );
  const byHour = $derived(shown?.hourly ?? hourly);
  const periodLabel = (at: number): string =>
    byHour ? hourLabel.format(at) : dayLabel.format(at);

  const charts = $derived(
    USAGE_HARNESSES.map((harness) => {
      const start = shown?.since[harness] ?? null;
      const points = pointsOf(shown?.series[harness] ?? null, start, byHour);
      return {
        harness,
        title: `${descriptorOf(harness).words.usageName}, ${
          traitsOf(harness).costMeaning === "estimated"
            ? "at API prices"
            : "real spend"
        }`,
        approx: traitsOf(harness).costMeaning === "estimated" ? "~" : "",
        points,
        total: points.reduce((sum, p) => sum + p.cost, 0),
        peak: Math.max(0, ...points.map((p) => p.cost)),
        missing: shown !== null && start === null,
      };
    })
  );

  type Chart = (typeof charts)[number];

  const ready = $derived(shown !== null);

  /**
   * Chart ⇄ Table swaps each chart's body in its slot (motion/list-swap,
   * the switches' one relay): the old body leaves over the slot's top and
   * the new one arrives once it has gone; the caption stays.
   */
  const bodySwap = new ListSwap<{
    harness: Harness;
    view: "chart" | "table";
  }>();

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<section
  data-level={ownLevel}
  class={elevatedVariants({
    look: "panel",
    class: "flex flex-col gap-space-4",
  })}
  data-slot="history-card"
  aria-labelledby="history-title"
>
  <header
    data-slot="head"
    class="flex flex-wrap items-center justify-between gap-space-3"
  >
    <h2 data-slot="title" class="type-label text-tx-2" id="history-title">
      History
    </h2>
    <Tabs
      onValueChange={(next) => {
        if ((next !== "chart" && next !== "table") || next === view) {
          return;
        }
        if (ready) {
          bodySwap.swap(
            charts
              .filter((c) => !c.missing)
              .map((c) => ({ harness: c.harness, view })),
            next === "table" ? 1 : -1
          );
        }
        view = next;
      }}
      value={view}
    >
      <TabsList aria-label="Show as">
        <TabItem label="Chart" value="chart" />
        <TabItem label="Table" value="table" />
      </TabsList>
    </Tabs>
  </header>

  {#if failed && !ready}
    <ReadFailed {read} said="Could not read the history from the hub." />
  {:else}
    <div class="grid grid-cols-2 gap-space-6 max-phone:grid-cols-1">
      {#each charts as chart (chart.harness)}
        <figure class="flex min-w-0 flex-col gap-space-2">
          <figcaption class="flex items-baseline justify-between gap-space-2">
            <span data-slot="name" class="type-label text-tx"
              >{chart.title}</span
            >
            {#if ready && !chart.missing}
              <span data-slot="num" class="type-label num text-tx"
                >{chart.approx}{money(chart.total)}</span
              >
            {/if}
          </figcaption>
          {#if chart.missing}
            <p data-slot="note" class="type-meta text-tx-2">
              This range follows a 5-hour window, and none is running.
            </p>
          {:else}
            {@const i = USAGE_HARNESSES.indexOf(chart.harness)}
            <SkeletonOf
              loading={!ready}
              bones={usageHistoryPlotBones}
              place="usage:history-plot"
            >
              <!-- One slot: the old view leaves over its top while the new one
                 waits for it, and the slot's height morphs to the new. -->
              <div data-slot="body" class="relative" {@attach morph()}>
                {#each bodySwap.leaving.filter((l) => l.harness === chart.harness) as gone (gone.harness)}
                  <div
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-x-0 top-0"
                    inert
                    style:animation={bodySwap.leaveAnim()}
                  >
                    {#if gone.view === "chart"}
                      <HistoryPlot {chart} label={periodLabel} live={false} />
                    {:else}
                      {@render figures(chart)}
                    {/if}
                  </div>
                {/each}
                {#key bodySwap.gen}
                  <div style:animation={bodySwap.rowAnim(i)}>
                    {#if view === "chart"}
                      <HistoryPlot {chart} label={periodLabel} live={true} />
                    {:else}
                      {@render figures(chart)}
                    {/if}
                  </div>
                {/key}
              </div>
            </SkeletonOf>
          {/if}
        </figure>
      {/each}
    </div>
  {/if}
</section>

{#snippet figures(chart: Chart)}
  <table class="type-meta w-full border-collapse">
    <thead>
      <tr>
        <th
          class="type-label border-b border-b-ui px-0 py-space-1 text-start text-tx-2"
          scope="col">{byHour ? "Hour" : "Day"}</th
        >
        <th
          data-slot="num"
          class="type-label num border-b border-b-ui px-0 py-space-1 text-end text-tx-2"
          scope="col"
        >
          {traitsOf(chart.harness).costMeaning === "estimated"
            ? "API price"
            : "Spend"}
        </th>
      </tr>
    </thead>
    <tbody>
      {#each chart.points as point (point.at)}
        <tr>
          <td class="border-b border-b-ui px-0 py-space-1 text-tx"
            >{periodLabel(point.at)}</td
          >
          <td
            data-slot="num"
            class="num border-b border-b-ui px-0 py-space-1 text-end text-tx"
            >{chart.approx}{money(point.cost)}</td
          >
        </tr>
      {/each}
    </tbody>
  </table>
{/snippet}
