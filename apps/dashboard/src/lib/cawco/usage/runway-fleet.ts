/**
 * Accounts shaped like a real fleet's, as the hub answers them
 * (`/api/accounts`, its forecast, its limit readings), for the sidebar
 * usage meter's states file: five at different use, one at its week's limit
 * and one about to start again; the same five nearly out, and all spent; one
 * account, and one that lasts; an account signed out; six with plenty of room, six about to run out, six that just did, and ten with room; six with plenty of room, six about to run out, and six that just did; a fleet with only other plans; and one with nothing signed in. Each
 * fleet's spans are what the hub's own walk (packages/hub/src/forecast.ts
 * `carrySequence`, `carryStops`) answers for its readings.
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
import type { LimitWindow, UsageLimitsResponse } from "@cawco/core/usage/types";
import type { AccountsView } from "../stores/accounts.svelte";

/** One limit: percent used, when it starts again (ms from now), and its pace in percent an hour. */
type Limit = [used: number, resetsIn: number, pace?: number];

interface Seed {
  five: Limit;
  hue: AccountHue;
  name: string;
  week: Limit;
}

interface Fleet {
  claude: Seed[];
  /** opencode Go's 5-hour window, where the fleet has the plan. */
  go?: Limit;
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

/** Two accounts trading turns from now until `until`, each a percent of use long. */
const traded = (
  names: [string, string],
  until: number,
  each: number
): Fleet["spans"] =>
  Array.from({ length: Math.floor(until / each) }, (_, i) => [
    names[i % 2 === 0 ? 0 : 1],
    (i + 1) * each,
  ]);

/** Which fleet a story stands on. */
export type FleetKind =
  | "alone"
  | "busy"
  | "level"
  | "crunch"
  | "low"
  | "none"
  | "one"
  | "out"
  | "plans"
  | "plenty"
  | "signed-out"
  | "spent"
  | "ten";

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
  ten: {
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
  busy: {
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
        five: [88, at(0, 8), 12],
        week: [60, 4 * DAY_MS, 2],
      },
      {
        name: "Research",
        hue: "green",
        five: [55, at(4, 50)],
        week: [71, 2 * DAY_MS],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [20, at(2, 5)],
        week: [100, DAY_MS + at(6)],
      },
    ],
    go: [36, at(1, 25)],
    spans: [
      ["Research", at(0, 2)],
      ["Personal", at(0, 8)],
      ["Work", at(0, 9)],
      ["Personal", at(0, 49)],
      ["Research", at(1, 4)],
      ["Work", at(2, 39)],
      ["Research", at(2, 51)],
      ["Work", at(2, 52)],
      [null, at(4, 40)],
      ["Personal", at(4, 50)],
      ["Research", at(4, 51)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", at(0, 46), "session"],
      ["Work", 0, "session"],
      ["Research", at(0, 30), "session"],
      ["Studio", 0, "weekly_all"],
    ],
  },
  // Placed by Spread: each new percent of use hands new sessions to the other.
  level: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [34, at(3, 30), 14],
        week: [30, 3 * DAY_MS, 2],
      },
      {
        name: "Work",
        hue: "blue",
        five: [33, at(4, 12), 12],
        week: [28, 4 * DAY_MS, 2],
      },
    ],
    spans: [
      ...traded(["Work", "Personal"], at(3, 35), at(0, 2.3)),
      ["Personal", at(4, 12)],
      ["Work", at(4, 42)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", at(1, 46), "session"],
      ["Work", at(1, 48), "session"],
    ],
  },
  low: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [58, at(1, 50), 38],
        week: [52, 3 * DAY_MS, 5],
      },
      {
        name: "Work",
        hue: "blue",
        five: [88, at(2, 30), 12],
        week: [64, 4 * DAY_MS, 2],
      },
      {
        name: "Research",
        hue: "green",
        five: [58, at(3, 15)],
        week: [71, 2 * DAY_MS],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [20, at(2, 5)],
        week: [100, DAY_MS + at(6)],
      },
    ],
    go: [80, at(1, 25)],
    spans: [
      ["Research", at(0, 2)],
      ["Personal", at(0, 29)],
      ["Research", at(0, 53)],
      [null, at(1, 50)],
      ["Personal", at(2, 30)],
      ["Work", at(2, 31)],
      ["Personal", at(3, 27)],
      ["Work", at(4, 20)],
      ["Research", at(4, 28)],
      ["Work", at(5)],
    ],
    stops: [
      ["Personal", at(0, 26), "session"],
      ["Work", 0, "session"],
      ["Research", at(0, 26), "session"],
      ["Studio", 0, "weekly_all"],
    ],
  },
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
  plans: { claude: [], go: [36, at(1, 25)], spans: [], stops: [] },
  spent: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [100, at(0, 40)],
        week: [58, 3 * DAY_MS],
      },
      {
        name: "Work",
        hue: "blue",
        five: [100, at(1, 55)],
        week: [66, 4 * DAY_MS],
      },
      {
        name: "Research",
        hue: "green",
        five: [100, at(2, 30)],
        week: [74, 2 * DAY_MS],
      },
      {
        name: "Studio",
        hue: "violet",
        five: [20, at(2, 5)],
        week: [100, DAY_MS + at(6)],
      },
    ],
    go: [100, at(3, 12)],
    spans: [
      [null, at(0, 40)],
      ["Personal", at(5)],
    ],
    stops: [
      ["Personal", 0, "session"],
      ["Work", 0, "session"],
      ["Research", 0, "session"],
      ["Studio", 0, "weekly_all"],
    ],
  },
  one: {
    claude: [
      {
        name: "Personal",
        hue: "orange",
        five: [42, at(2, 10), 22],
        week: [38, 3 * DAY_MS, 3],
      },
    ],
    spans: [
      ["Personal", at(1, 44)],
      [null, at(2, 10)],
      ["Personal", at(5)],
    ],
    stops: [["Personal", at(1, 44), "session"]],
  },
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
      seed.week[0] > seed.five[0]
        ? { kind: "weekly_all", scopeLabel: null }
        : { kind: "session", scopeLabel: null },
    lastSeenAt: now - 2 * MINUTE_MS,
    windows: [
      window("session", "session", seed.five),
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
  kind: FleetKind,
  { accounts, board, forecast, limits }: FleetStores
): void {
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
