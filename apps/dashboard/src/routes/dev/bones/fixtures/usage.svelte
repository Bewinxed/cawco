<script lang="ts" module>
  import type { ProjectSpend } from "@cawco/core/project-conversation";
  import { HOUR_MS } from "@cawco/core/time";
  import { accountMark, markColour } from "#lib/cawco/mark.js";
  import type { LimitsTile } from "#lib/cawco/usage/LimitsView.svelte";
  import type { RingAccount } from "#lib/cawco/usage/rings.js";
  import type { Item } from "#lib/cawco/usage/WhereItGoesRow.svelte";

  const NOW = 1_764_500_000_000;

  const SPEND: ProjectSpend = {
    attempts: [
      {
        attempts: 3,
        lastAt: NOW - 2 * HOUR_MS,
        state: "done",
        taskId: "tsk-412",
        title: "Rebuild the routines tray with the board's columns",
        type: "medium",
        usd: 18.42,
      },
      {
        attempts: 1,
        lastAt: NOW - 5 * HOUR_MS,
        state: "running",
        taskId: "tsk-431",
        title: "Capture bones for every route",
        type: "high",
        usd: 6.1,
      },
      {
        attempts: 2,
        lastAt: NOW - 26 * HOUR_MS,
        state: "failed",
        taskId: "tsk-397",
        title: "Migrate the session store",
        type: "medium",
        usd: 4.87,
      },
    ],
    budget: { minutes: 30, turns: 40, usd: 2 },
    cap: {
      from: "project",
      inherited: false,
      onCap: "pause",
      onCapFrom: "fleet",
      period: "month",
      reached: false,
      resetsAt: NOW + 10 * 24 * HOUR_MS,
      spentUsd: 41.2,
      startsAt: NOW - 20 * 24 * HOUR_MS,
      usd: 60,
    },
    caw: { monthUsd: 9.33, todayUsd: 0.8 },
    fleetOnCap: "pause",
    monthStart: NOW - 20 * 24 * HOUR_MS,
    monthUsd: 79.92,
    others: { monthUsd: 41.2, todayUsd: 3.4 },
    todayStart: NOW - 6 * HOUR_MS,
    todayUsd: 6.3,
  };

  const window = (left: number, hours: number) => ({
    left,
    resetsAt: NOW + hours * HOUR_MS,
    runsOutAt: null,
  });
  /** An account's ring in its hue, drawn in that hue's mark colour as rings.ts draws it. */
  const ring = (
    id: string,
    name: string,
    hue: "orange" | "blue",
    color: string
  ): RingAccount =>
    ({
      backAt: null,
      bind: "5h",
      bindName: "5-hour",
      bindOut: null,
      binds: { ...window(62, 3), noun: "5 hours" },
      carryFrom: NOW,
      carryUntil: NOW + 9 * HOUR_MS,
      color,
      email: `${name}@example.com`,
      hue,
      id,
      limitOn: null,
      month: null,
      name,
      neverBackup: false,
      nick: null,
      org: null,
      reserveLeft: null,
      seenAt: NOW,
      sessions: [],
      stale: false,
      state: "ok",
      w5: window(62, 3),
      week: window(48, 71),
    }) as RingAccount;

  export const TILES: LimitsTile[] = [
    {
      figure: { back: false, figure: "9h 40m", label: "left at this pace" },
      ring: ring("acct-1", "jude", "orange", markColour(accountMark("orange"))),
      say: ["Carries new sessions until ", { figure: "Tue 02:10" }, "."],
    },
    {
      figure: { back: false, figure: "6h 5m", label: "left at this pace" },
      ring: ring("acct-2", "studio", "blue", markColour(accountMark("blue"))),
      say: ["Takes over ", { strong: "after jude" }, "."],
    },
  ];

  export const SPEND_READ = SPEND;

  export const ITEMS: Item[] = [
    {
      id: "a",
      label: "Rebuild the routines tray with the board's columns",
      machineId: "all",
      share: 0.82,
      tip: "$18.42 of $22.40",
      value: "$18.42",
    },
    {
      id: "b",
      label: "Capture bones for every route",
      machineId: "all",
      share: 0.31,
      tip: "$6.10 of $22.40",
      value: "$6.10",
    },
  ];
</script>

<script lang="ts">
  import HistoryPlot from "#lib/cawco/usage/HistoryPlot.svelte";
  import LimitLines from "#lib/cawco/usage/LimitLines.svelte";
  import LimitsView from "#lib/cawco/usage/LimitsView.svelte";
  import ProjectSpendView from "#lib/cawco/usage/ProjectSpendView.svelte";
  import WhereItGoesRow from "#lib/cawco/usage/WhereItGoesRow.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import Piece from "../Piece.svelte";

  const points = Array.from({ length: 14 }, (_, k) => ({
    at: NOW - (13 - k) * 24 * HOUR_MS,
    cost: 2 + ((k * 7) % 11) * 1.3,
  }));
  const plot = {
    approx: "~",
    peak: Math.max(...points.map((p) => p.cost)),
    points,
  };
  const day = (at: number) => `${new Date(at).getUTCDate()} Nov`;
</script>

{#snippet setBudget()}
  <Button aria-label="Change budget" size="sm" variant="neutral">Change</Button>
{/snippet}

<Piece name="usage-limits"
  ><LimitsView
    antigravity={[]}
    claudeTiles={TILES}
    claudeUnknown={null}
    delegate={{
      name: "jude",
      why: "Delegates go to the account with the most week left.",
    }}
    extraText=""
    lead={{
      back: false,
      figure: "9h 40m",
      of: "until nothing can carry new sessions",
      say: ["jude carries you, ", { strong: "then studio" }, "."],
    }}
    openCode={null}
    spend={{ all: 412.6, today: 6.3, week: 58.1 }}
    stale={false}
  /></Piece
>
<!-- The lines as the rail's strip draws them: inside its trigger, whose
     padding the skeleton stands in too (UsageMeter `strip`). -->
<Piece name="usage-lines" narrowest={200}
  ><Popover.Root
    ><Popover.Trigger class="w-full" look="strip-lines"
      ><LimitLines
        lines={TILES.map((tile) => ({ name: tile.ring.name, ring: tile.ring }))}
        now={NOW}
      /></Popover.Trigger
    ></Popover.Root
  ></Piece
>
<Piece name="usage-project-spend"
  ><ProjectSpendView
    budgetAction={setBudget}
    budgetLine="$2.00 · 40 turns · 30 min"
    capAction={setBudget}
    capTone="neutral"
    capUnit="this month · 69%"
    capValue="$41.20 / $60.00"
    leadOn={true}
    projectId="cawco"
    projectName="Caw&Co"
    spend={SPEND}
  /></Piece
>
<Piece name="usage-where-it-goes"
  ><div class="flex flex-col overflow-x-clip" data-slot="list">
    <div class="relative flex flex-col" data-slot="group">
      <div class="relative flex flex-col gap-space-1">
        {#each ITEMS as item (item.id)}
          <div><WhereItGoesRow {item} live={true} /></div>
        {/each}
      </div>
    </div>
  </div></Piece
>
<Piece name="usage-where-it-goes.empty"
  ><p class="type-meta text-tx-2" data-slot="note">
    Nothing recorded in this range.
  </p></Piece
>
<Piece name="usage-history-plot"
  ><div data-slot="body" class="relative">
    <HistoryPlot chart={plot} label={day} live={true} />
  </div></Piece
>
