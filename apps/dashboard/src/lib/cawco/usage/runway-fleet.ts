/**
 * Accounts shaped like a real fleet's, as the hub answers them
 * (`/api/accounts`, its forecast, its limit readings), for the sidebar
 * usage meter's states file: six with plenty of room, six about to run
 * out, six that just did, five, seven and ten with room, one account, an account signed
 * out, a fleet with only other plans, one with nothing signed in, one
 * whose accounts hold unused resets while an offer runs, and one whose every
 * week runs out before it is full again. Each
 * fleet's spans and stops are what the hub's own walk
 * (packages/hub/src/forecast.ts `carrySequence`, `carryStops`) answers for
 * its readings, ending a turn at the account's reserve.
 */
import {
  ACCOUNT_RESERVE,
  ACCOUNT_RULES,
  type Account,
  type AccountForecast,
  type CarrySpan,
  CLAUDE_PROVIDER,
  type ProviderForecast,
  type WindowForecast,
} from "@cawco/core/accounts";
import type { AccountHue } from "@cawco/core/accounts/kinds";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import type {
  LimitReset,
  LimitWindow,
  UsageLimitsResponse,
} from "@cawco/core/usage/types";
import type { AccountsView } from "../stores/accounts.svelte";
// Anthropic's own words, as its setting carried them on 2026-12-27.
import NOTICE from "./anthropic-notice.txt?raw";

/** One limit: percent used, when it starts again (ms from now), and its pace in percent an hour. */
type Limit = [used: number, resetsIn: number, pace?: number];

/** Unused resets an account holds: what each clears, how many are left, when they end (ms from now), and why one can't be used now. */
interface SeedReset {
  clears: readonly ("session" | "weekly")[];
  endsIn: number;
  left: number;
  waits?: LimitReset["waits"];
}

interface Seed {
  /** None on an account whose plan has no 5-hour window. */
  five?: Limit;
  hue: AccountHue;
  name: string;
  resets?: SeedReset[];
  /** How long ago its reading came, ms; two minutes when not said. */
  seen?: number;
  week: Limit;
}

interface Fleet {
  claude: Seed[];
  /** opencode Go's 5-hour window, where the fleet has the plan. */
  go?: Limit;
  /** What Anthropic says of the week, as its setting carries it. */
  notice?: string;
  /** The accounts sessions run on now, one live session each, the first two if the board has them. */
  running?: string[];
  /** The account signed in on no machine. */
  signedOut?: string;
  /** Who carries new sessions, each until that many ms from now. */
  spans: [name: string | null, until: number][];
  /** When each account would stop taking new sessions, ms from now, and the window that stops it. */
  stops: [name: string, at: number, window: "session" | "weekly_all"][];
}

const at = (hours: number, minutes = 0) =>
  hours * HOUR_MS + minutes * MINUTE_MS;

/** Which fleet a story stands on. */
export type FleetKind =
  | "all-out"
  | "alone"
  | "crunch"
  | "five"
  | "none"
  | "offers"
  | "out"
  | "plans"
  | "plenty"
  | "seven"
  | "signed-out"
  | "ten"
  | "three";

/** Ten accounts with room. */
const TEN: Fleet = {
  claude: [
    {
      name: "Personal",
      hue: "orange",
      five: [18, at(4, 30), 10],
      week: [12, 3 * DAY_MS, 1],
    },
    {
      name: "Work",
      hue: "blue",
      five: [20, at(3, 10), 5],
      week: [36, 4 * DAY_MS, 1],
    },
    {
      name: "Research",
      hue: "green",
      five: [41, at(1, 50)],
      week: [30, 2 * DAY_MS],
    },
    {
      name: "Studio",
      hue: "violet",
      five: [8, at(2, 35)],
      week: [53, 5 * DAY_MS],
    },
    {
      name: "Client",
      hue: "cyan",
      five: [62, at(3, 55)],
      week: [40, DAY_MS + at(8)],
    },
    {
      name: "Nightly",
      hue: "rose",
      five: [29, at(4, 40)],
      week: [22, 2 * DAY_MS],
    },
    {
      name: "Evals",
      hue: "amber",
      five: [88, at(1, 15)],
      week: [45, 6 * DAY_MS],
    },
    {
      name: "Agency",
      hue: "blue",
      five: [100, at(0, 50)],
      week: [61, 3 * DAY_MS],
    },
    {
      name: "Sandbox",
      hue: "green",
      five: [4, at(4, 55)],
      week: [10, 6 * DAY_MS],
    },
    {
      name: "Team",
      hue: "violet",
      five: [33, at(2, 20)],
      week: [45, 4 * DAY_MS],
    },
  ],
  running: ["Personal", "Client"],
  spans: [
    ["Personal", at(4, 8)],
    ["Work", at(4, 30)],
    ["Personal", at(5)],
  ],
  stops: [
    ["Personal", at(4, 8), "session"],
    ["Client", at(1, 12), "session"],
    ["Nightly", at(3, 24), "session"],
    ["Evals", 0, "session"],
    ["Agency", 0, "session"],
  ],
};

/** The first `count` accounts of a fleet. */
const firstOf = (fleet: Fleet, count: number): Fleet => {
  const claude = fleet.claude.slice(0, count);
  const names = new Set(claude.map((seed) => seed.name));
  return {
    ...fleet,
    claude,
    stops: fleet.stops.filter(([name]) => names.has(name)),
  };
};

const FLEETS: Record<FleetKind, Fleet> = {
  plenty: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [38, at(4, 30), 14],
        week: [34, 3 * DAY_MS, 1],
      },
      {
        name: "Work",
        hue: "blue",
        five: [12, at(4, 5), 6],
        week: [41, 4 * DAY_MS, 1],
      },
      {
        name: "Research",
        hue: "green",
        five: [55, at(1, 50)],
        week: [62, 2 * DAY_MS],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [30, at(2, 35)],
        week: [48, 5 * DAY_MS],
      },
      {
        name: "Client",
        hue: "cyan",
        five: [90, at(0, 55)],
        week: [70, DAY_MS + at(8)],
      },
      {
        name: "Nightly",
        hue: "rose",
        five: [8, at(4, 40)],
        week: [100, DAY_MS + at(2)],
      },
    ],
    go: [36, at(1, 25)],
    running: ["Personal", "Research"],
    spans: [
      ["Personal", at(2, 6)],
      ["Work", at(4, 30)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", at(2, 6), "session"],
      ["Work", at(3, 24), "session"],
      ["Research", at(1, 15), "session"],
      ["Studio", at(2, 30), "session"],
      ["Client", 0, "session"],
      ["Nightly", 0, "weekly_all"],
    ],
  },
  crunch: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [72, at(3, 40), 6],
        week: [52, 3 * DAY_MS, 0.5],
      },
      {
        name: "Work",
        hue: "blue",
        five: [74, at(4, 10), 3],
        week: [64, 4 * DAY_MS, 0.5],
      },
      {
        name: "Research",
        hue: "green",
        five: [76, at(4, 25)],
        week: [49, 2 * DAY_MS],
        seen: at(1, 25),
      },
      {
        name: "Studio",
        hue: "violet",
        five: [93, at(4, 40)],
        week: [44, 5 * DAY_MS],
      },
      {
        name: "Client",
        hue: "cyan",
        five: [20, at(2, 5)],
        week: [100, DAY_MS + at(6)],
      },
      {
        name: "Nightly",
        hue: "rose",
        five: [88, at(4, 50)],
        week: [92, DAY_MS + at(6)],
      },
    ],
    go: [82, at(1, 25)],
    running: ["Research", "Work"],
    spans: [
      ["Personal", at(0, 53)],
      ["Research", at(1, 20)],
      ["Work", at(2)],
      [null, at(3, 40)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", at(0, 53), "session"],
      ["Work", at(0, 40), "session"],
      ["Research", at(0, 27), "session"],
      ["Studio", 0, "session"],
      ["Client", 0, "weekly_all"],
      ["Nightly", 0, "weekly_all"],
    ],
  },
  out: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [100, at(1, 10), 14],
        week: [58, 3 * DAY_MS, 1],
      },
      {
        name: "Work",
        hue: "blue",
        five: [100, at(2)],
        week: [66, 4 * DAY_MS],
      },
      {
        name: "Research",
        hue: "green",
        five: [100, at(2, 50)],
        week: [74, 2 * DAY_MS],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [100, at(3, 30)],
        week: [61, 5 * DAY_MS],
      },
      {
        name: "Client",
        hue: "cyan",
        five: [20, at(2, 5)],
        week: [100, DAY_MS + at(6)],
      },
      {
        name: "Nightly",
        hue: "rose",
        five: [100, at(4, 20)],
        week: [80, DAY_MS + at(6)],
      },
    ],
    go: [100, at(2, 40)],
    spans: [
      [null, at(1, 10)],
      ["Personal", at(4, 20)],
      ["Research", at(5)],
    ],
    stops: [
      ["Personal", 0, "session"],
      ["Work", 0, "session"],
      ["Research", 0, "session"],
      ["Studio", 0, "session"],
      ["Client", 0, "weekly_all"],
      ["Nightly", 0, "session"],
    ],
  },
  five: firstOf(TEN, 5),
  seven: firstOf(TEN, 7),
  ten: TEN,
  three: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [38, at(4, 30), 14],
        week: [34, 3 * DAY_MS, 1],
      },
      {
        name: "Work",
        hue: "blue",
        five: [12, at(4, 5), 6],
        week: [41, 4 * DAY_MS, 1],
      },
    ],
    go: [36, at(1, 25)],
    running: ["Personal", "Work"],
    spans: [
      ["Personal", at(2, 6)],
      ["Work", at(4, 30)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", at(2, 6), "session"],
      ["Work", at(3, 24), "session"],
    ],
  },
  alone: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [42, at(2, 10), 8],
        week: [38, 3 * DAY_MS, 1],
      },
    ],
    running: ["Personal"],
    spans: [["Personal", at(5)]],
    stops: [],
  },

  // Placed by Spread: each new percent of use hands new sessions to the other.

  "signed-out": {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [42, at(4, 40), 38],
        week: [34, 3 * DAY_MS, 5],
      },
      {
        name: "Work",
        hue: "blue",
        five: [0, at(4, 55)],
        week: [17, 4 * DAY_MS],
      },
    ],
    signedOut: "Work",
    spans: [
      ["Personal", at(1)],
      [null, at(4, 40)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", at(1), "session"],
      ["Work", at(2, 6), "session"],
    ],
  },
  none: { claude: [], spans: [], stops: [] },
  "all-out": {
    notice: NOTICE,
    claude: [
      {
        name: "Personal",
        hue: "orange",
        week: [69, 4 * DAY_MS + at(18), 1.6],
        resets: [{ clears: ["weekly"], left: 1, endsIn: 12 * DAY_MS }],
      },
      {
        name: "Work",
        hue: "blue",
        five: [41, at(2, 25), 14],
        week: [66, 3 * DAY_MS + at(17), 1.2],
        resets: [
          { clears: ["session"], left: 1, endsIn: DAY_MS + at(6) },
          { clears: ["weekly"], left: 2, endsIn: 12 * DAY_MS },
        ],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [20, at(3, 25), 5],
        week: [73, 2 * DAY_MS + at(21), 1.4],
      },
      {
        name: "Research",
        hue: "green",
        five: [20, at(3, 45), 6],
        week: [56, 5 * DAY_MS + at(7), 1.1],
      },
      {
        name: "Client",
        hue: "cyan",
        five: [39, at(1, 25), 9],
        week: [80, 2 * DAY_MS + at(6), 1.3],
      },
      {
        name: "Nightly",
        hue: "rose",
        five: [43, at(1, 5)],
        week: [100, at(16)],
        resets: [{ clears: ["weekly"], left: 1, endsIn: 12 * DAY_MS }],
      },
    ],
    running: ["Personal", "Work"],
    spans: [
      ["Personal", at(3, 40)],
      ["Work", at(5)],
    ],
    stops: [
      ["Work", at(2, 25), "session"],
      ["Nightly", 0, "weekly_all"],
    ],
  },
  offers: {
    notice: NOTICE,
    claude: [
      {
        name: "Personal",
        hue: "orange",
        week: [69, 4 * DAY_MS + at(18), 1.6],
        resets: [{ clears: ["weekly"], left: 1, endsIn: 12 * DAY_MS }],
      },
      {
        name: "Work",
        hue: "blue",
        five: [41, at(2, 25), 14],
        week: [66, 3 * DAY_MS + at(17), 1.2],
        resets: [
          { clears: ["session"], left: 1, endsIn: DAY_MS + at(6) },
          { clears: ["weekly"], left: 2, endsIn: 12 * DAY_MS },
        ],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [39, at(1, 25)],
        week: [100, 2 * DAY_MS + at(6)],
        resets: [{ clears: ["weekly"], left: 1, endsIn: 12 * DAY_MS }],
      },
      {
        name: "Research",
        hue: "green",
        five: [20, at(3, 25), 5],
        week: [23, 4 * DAY_MS, 0.4],
        resets: [
          {
            clears: ["session", "weekly"],
            left: 1,
            endsIn: 9 * DAY_MS,
            waits: "needs-limit",
          },
        ],
      },
      {
        name: "Client",
        hue: "cyan",
        five: [43, at(1, 5)],
        week: [57, 2 * DAY_MS, 0.5],
        resets: [{ clears: ["weekly"], left: 1, endsIn: 12 * DAY_MS }],
      },
      {
        name: "Nightly",
        hue: "rose",
        five: [12, at(3, 45)],
        week: [36, 5 * DAY_MS],
      },
    ],
    running: ["Personal", "Work"],
    spans: [["Personal", at(5)]],
    stops: [
      ["Work", at(2, 25), "session"],
      ["Studio", 0, "weekly_all"],
    ],
  },
  plans: { claude: [], go: [36, at(1, 25)], spans: [], stops: [] },
};

const idOf = (name: string) => `acct-${name.toLowerCase()}`;

const forecastOf = (seed: Seed, now: number): AccountForecast => {
  const window = (
    kind: "session" | "weekly_all",
    group: "session" | "weekly",
    [used, resetsIn, pace]: Limit
  ): WindowForecast => {
    const out = pace ? ((100 - used) / pace) * HOUR_MS : resetsIn;
    return {
      kind,
      group,
      pace: pace ?? null,
      resetsAt: new Date(now + resetsIn).toISOString(),
      scopeLabel: null,
      utilization: used,
      ...(out < resetsIn ? { runsOutAt: now + out } : {}),
    };
  };
  return {
    accountId: idOf(seed.name),
    bindingWindow:
      seed.week[0] > (seed.five?.[0] ?? 0)
        ? { kind: "weekly_all", scopeLabel: null }
        : { kind: "session", scopeLabel: null },
    lastSeenAt: now - (seed.seen ?? 2 * MINUTE_MS),
    windows: [
      ...(seed.five ? [window("session", "session", seed.five)] : []),
      window("weekly_all", "weekly", seed.week),
    ],
  };
};

const accountOf = (seed: Seed, order: number, now: number): Account => ({
  atPlanLimit: "move",
  createdAt: now - 60 * DAY_MS,
  email: `${seed.name.toLowerCase()}@northwind.dev`,
  hue: seed.hue,
  id: idOf(seed.name),
  identity: null,
  kind: "oauth",
  label: seed.name,
  neverBackup: false,
  order,
  provider: CLAUDE_PROVIDER,
  reservePct: ACCOUNT_RESERVE.weeklyPct,
  sessionReservePct: ACCOUNT_RESERVE.sessionPct,
});

/** An account's unused resets, as its provider's reading gives them. */
const resetsOf = (seed: Seed, now: number): LimitReset[] =>
  (seed.resets ?? []).map((reset, i) => ({
    clears: reset.clears.map((group) => ({ group, scopeLabel: null })),
    endsAt: now + reset.endsIn,
    givesBackWeek: false,
    id: `reset-${seed.name.toLowerCase()}-${i}`,
    left: reset.left,
    request: `use-${seed.name.toLowerCase()}-${i}-${reset.left}`,
    waits: reset.waits ?? null,
  }));

/** A fleet's accounts, their forecast and the limits read, as the hub answers them at `now`. */
export function runwayFleet(
  kind: FleetKind,
  now: number
): {
  forecast: ProviderForecast;
  limits: UsageLimitsResponse;
  view: AccountsView;
} {
  const fleet = FLEETS[kind];
  let from = now;
  const yours = fleet.spans.map(([name, until]): CarrySpan => {
    const span = {
      accountId: name === null ? null : idOf(name),
      from,
      to: now + until,
    };
    from = span.to;
    return span;
  });
  const { go } = fleet;
  const goWindow = (one: Limit): LimitWindow => ({
    group: "session",
    isActive: true,
    kind: "rolling",
    percent: one[0],
    resetsAt: new Date(now + one[1]).toISOString(),
    scopeLabel: null,
    severity: "normal",
  });
  return {
    forecast: {
      accounts: fleet.claude.map((seed) => forecastOf(seed, now)),
      delegates: yours,
      provider: CLAUDE_PROVIDER,
      stops: fleet.stops.map(([name, until, window]) => ({
        accountId: idOf(name),
        at: now + until,
        window: { kind: window, scopeLabel: null },
      })),
      yours,
    },
    limits: {
      antigravity: [],
      claude: [],
      openCodeGo: go
        ? [
            {
              hostname: "studio-mac",
              machineId: "m-studio-mac",
              plan: {
                error: null,
                fetchedAt: now - MINUTE_MS,
                windows: [goWindow(go)],
              },
            },
          ]
        : [],
    },
    view: {
      access: [],
      accounts: fleet.claude.map((seed, i) => accountOf(seed, i, now)),
      bench: [],
      catalogFaults: [],
      catalogs: [],
      codexLeaving: [],
      codexSignins: [],
      credit: [],
      offers: fleet.claude.map((seed) => ({
        accountId: idOf(seed.name),
        notices: fleet.notice ? [{ group: "weekly", text: fleet.notice }] : [],
        resets: resetsOf(seed, now),
      })),
      pending: [],
      readings: [],
      rebalances: [],
      routing: [
        {
          atLimit: ACCOUNT_RULES.atLimit,
          delegates: { strategy: "spread" },
          provider: CLAUDE_PROVIDER,
          yours: { strategy: "fill-first" },
        },
      ],
      signins: fleet.claude
        .filter((seed) => seed.name !== fleet.signedOut)
        .map((seed) => ({
          accountId: idOf(seed.name),
          checkedAt: now - MINUTE_MS,
          machineId: "m-studio-mac",
          movedAt: null,
          movedFrom: null,
          reason: null,
          refusalReach: null,
          state: "signed-in",
        })),
    },
  };
}

/** The stores the meter reads. */
export interface FleetStores {
  accounts: typeof import("../stores/accounts.svelte");
  board: typeof import("../stores/board.svelte");
  forecast: typeof import("./forecast.svelte");
  limits: typeof import("../stores/usage.svelte");
}

/** Stands the meter on a fleet, as the hub's reads would bring it. */
export function standFleet(
  kind: FleetKind | "loading",
  { accounts, board, forecast, limits }: FleetStores
): void {
  if (kind === "loading") {
    // Nothing read yet: the accounts as the page starts.
    accounts.accountsState.accounts = null;
    return;
  }
  const now = Date.now();
  const fleet = runwayFleet(kind, now);
  accounts.accountsState.accounts = fleet.view;
  // The board's live sessions, each on one of the accounts sessions run on
  // now, and on none past them.
  const running = FLEETS[kind].running ?? [];
  let next = 0;
  board.adoptRows(
    board.boardStore.instances.map((row) => {
      if (row.status !== "running" && row.status !== "starting") {
        return row;
      }
      const name = running[next];
      next += 1;
      return { ...row, accountId: name ? idOf(name) : null };
    })
  );
  limits.adoptUsageLimits(fleet.limits);
  forecast.holdForecast(fleet.forecast, now);
}
