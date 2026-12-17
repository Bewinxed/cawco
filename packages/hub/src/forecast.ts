import {
  type Account,
  type AccountBench,
  type AccountForecast,
  type AccountReading,
  type CarrySpan,
  type CarryStop,
  type ProviderRouting,
  pushCarry,
  type WindowForecast,
  type WindowRef,
} from "@cawco/core/accounts";
import { DAY_MS, HOUR_MS } from "@cawco/core/time";
import type { LimitWindow } from "@cawco/core/usage/types";
import {
  bearing,
  freshWindows,
  resetMinute,
  windowKey,
  windowResetAt,
  windowSpan,
} from "@cawco/core/usage/windows";
import type { DbShape } from "./db";
import type { UsagePeriod } from "./db/usage-periods";
import { LOOK_AHEAD_MS } from "./decide";
import { floorOf, place } from "./placement";
import { planSize } from "./plan-size";
import type { AccountPaces, WindowPace } from "./window-paces";

/**
 * Where a provider's accounts are heading: each window's pace and when it
 * runs out, what a percent of it costs, and which account carries new
 * sessions until the relay's horizon. Pure over the stored readings, the
 * usage summary's periods (db usage-periods.ts) and the routing, so every
 * reader (the usage screen, placement, the one decision) gets the same
 * answer.
 */

/** How far ahead the carry sequence looks: the relay's horizon, the look-ahead. */
const HORIZON_MS = LOOK_AHEAD_MS;

/**
 * How far back a decision reads the accounts' readings: a weekly window,
 * and a day over for its opening reading.
 */
const LOOKBACK_MS = 8 * DAY_MS;

/**
 * The periods of `accountIds` a forecast reads at `now`, as the readings of
 * the last `lookBackMs` draw them (db usage-periods.ts `periods`): those
 * read since, each from its first reading since.
 */
export const readPeriods = (
  db: Pick<DbShape, "usagePeriods">,
  accountIds: readonly string[],
  now: number,
  lookBackMs = LOOKBACK_MS
): UsagePeriod[] => db.usagePeriods.periods(accountIds, now - lookBackMs);

const resetMs = (window: Pick<LimitWindow, "resetsAt">): number | null =>
  window.resetsAt ? Date.parse(window.resetsAt) : null;

/** Whether `period` is of `accountId`'s window `window` (its kind and scope). */
const ofWindow = (
  period: UsagePeriod,
  accountId: string,
  window: Pick<LimitWindow, "kind" | "scopeLabel">
): boolean =>
  period.accountId === accountId &&
  period.kind === window.kind &&
  period.scopeLabel === window.scopeLabel;

/**
 * Percent per hour across the window's period that is open now (the period
 * of its reset minute, core `resetMinute`): from its first reading to its
 * latest. Null with fewer than two readings in it.
 */
const paceOf = (
  window: LimitWindow,
  periods: readonly UsagePeriod[],
  accountId: string
): number | null => {
  const minute = resetMinute(window);
  const period = periods.find(
    (one) => ofWindow(one, accountId, window) && one.resetMinute === minute
  );
  if (!period || period.lastAt <= period.firstAt) {
    return null;
  }
  return Math.max(
    0,
    (period.lastPercent - period.firstPercent) /
      ((period.lastAt - period.firstAt) / HOUR_MS)
  );
};

/** One window now: use, pace and when it runs out. */
const windowForecast = (
  window: LimitWindow,
  periods: readonly UsagePeriod[],
  accountId: string,
  running: boolean,
  now: number
): WindowForecast => {
  const reset = resetMs(window);
  const base = {
    kind: window.kind,
    group: window.group,
    scopeLabel: window.scopeLabel,
    resetsAt: window.resetsAt,
  };
  if (reset !== null && reset <= now) {
    return { ...base, utilization: 0, pace: null };
  }
  // Nothing runs there: it is heading nowhere, a pace of zero, never unknown.
  const pace = running ? paceOf(window, periods, accountId) : 0;
  const left = 100 - window.percent;
  const runsOutAt =
    pace && pace > 0 ? now + (Math.max(left, 0) / pace) * HOUR_MS : undefined;
  return {
    ...base,
    utilization: window.percent,
    pace,
    ...(runsOutAt !== undefined && (reset === null || runsOutAt < reset)
      ? { runsOutAt }
      : {}),
  };
};

/**
 * The window that limits an account at its pace: among the windows bearing
 * on it (core `bearing`, every model's with the account read as a whole),
 * whichever it has, the one that runs out soonest at its pace; when none
 * runs out before its reset, the one that resets latest. A window with no
 * known reset resets latest of all. Null when none bears.
 */
const bindingWindow = (
  all: WindowForecast[],
  now: number
): WindowRef | null => {
  const windows = bearing(all, undefined, now, null);
  const ref = (window: WindowForecast | undefined): WindowRef | null =>
    window ? { kind: window.kind, scopeLabel: window.scopeLabel } : null;
  const runningOut = windows.filter(
    (window): window is WindowForecast & { runsOutAt: number } =>
      window.runsOutAt !== undefined
  );
  if (runningOut.length > 0) {
    return ref(
      runningOut.reduce((soonest, window) =>
        window.runsOutAt < soonest.runsOutAt ? window : soonest
      )
    );
  }
  const resets = (window: WindowForecast) =>
    resetMs(window) ?? Number.POSITIVE_INFINITY;
  return ref(
    windows.reduce<WindowForecast | undefined>(
      (latest, window) =>
        !latest || resets(window) > resets(latest) ? window : latest,
      undefined
    )
  );
};

/**
 * The fewest percent a window must have moved, summed over its periods,
 * before what a percent costs is taken from it: a reading rounds to whole
 * percents, so one or two of them say little.
 */
const MIN_PCT_MEASURED = 3;

/**
 * What one percent of an account's window costs, by `measure` of the turns
 * CawCo saw on it: over its periods (a usage summary row each), the percent
 * each moved from its first reading to its latest, laid beside the turns
 * recorded between them. A period that moved nothing, or whose turns
 * measured nothing, says nothing. Null until the window has moved
 * {@link MIN_PCT_MEASURED} percent across periods that measured anything.
 */
const perPercent = (
  window: Pick<LimitWindow, "kind" | "scopeLabel">,
  periods: readonly UsagePeriod[],
  accountId: string,
  measure: "tokens" | "usd"
): number | null => {
  let pct = 0;
  let measured = 0;
  for (const period of periods) {
    const spent = period[measure];
    if (
      ofWindow(period, accountId, window) &&
      period.lastPercent > period.firstPercent &&
      spent > 0
    ) {
      pct += period.lastPercent - period.firstPercent;
      measured += spent;
    }
  }
  return pct >= MIN_PCT_MEASURED ? measured / pct : null;
};

/**
 * What one percent of an account's window costs in dollars
 * ({@link perPercent}): the `turn_usage` cost (Claude Code's own `costUSD`)
 * of the turns in its periods.
 */
export const usdPerPercent = (
  window: Pick<LimitWindow, "kind" | "scopeLabel">,
  periods: readonly UsagePeriod[],
  accountId: string
): number | null => perPercent(window, periods, accountId, "usd");

/**
 * Each account's windows as placement and the one decision read them: the
 * pace of each (null on an account nothing runs on, as
 * {@link accountForecasts} has it) and what one percent of it costs in
 * weighted tokens (turn-weight.ts `weightedTokens`). Use CawCo never saw
 * (another client on the account) makes a percent look cheaper than it is,
 * so re-reads priced from it are priced high.
 */
export const accountPaces = (
  accounts: Account[],
  readings: AccountReading[],
  periods: readonly UsagePeriod[],
  running: ReadonlySet<string>,
  now: number
): Map<string, WindowPace[]> =>
  new Map(
    accountForecasts(accounts, readings, periods, running, now).map(
      (forecast) => [
        forecast.accountId,
        forecast.windows.map((window) => ({
          kind: window.kind,
          scopeLabel: window.scopeLabel,
          pace: window.pace,
          tokensPerPct: perPercent(
            window,
            periods,
            forecast.accountId,
            "tokens"
          ),
        })),
      ]
    )
  );

/** Every account's windows as a forecast. `running`: accounts with a live session. */
export const accountForecasts = (
  accounts: Account[],
  readings: AccountReading[],
  periods: readonly UsagePeriod[],
  running: ReadonlySet<string>,
  now: number
): AccountForecast[] =>
  accounts.map((account) => {
    const reading = readings.find((one) => one.accountId === account.id);
    // A lapsed window the account's set names is its fresh one (core
    // `freshWindows`), so every reader of the forecast walks it.
    const windows = freshWindows(
      reading?.windows ?? [],
      reading?.windowKinds ?? null,
      now
    ).map((window) =>
      windowForecast(window, periods, account.id, running.has(account.id), now)
    );
    return {
      accountId: account.id,
      bindingWindow: bindingWindow(windows, now),
      lastSeenAt: reading?.lastSeenAt ?? null,
      windows,
    };
  });

export interface CarryInput {
  accounts: Account[];
  bench: AccountBench[];
  forecasts: AccountForecast[];
  kind: "yours" | "delegates";
  now: number;
  /** What one percent of each account's windows takes ({@link accountPaces}). */
  paces: AccountPaces;
  readings: AccountReading[];
  routing: ProviderRouting;
  /** Accounts signed in on at least one machine. */
  signedIn: ReadonlySet<string>;
}

/** One window of an account as the walk moves it. */
interface WalkWindow {
  group: string;
  key: string;
  /** Percent used at which placement puts no new session on it: 100 less the floor its account keeps (placement.ts `floorOf`). */
  limit: number;
  ref: WindowRef;
  /** Null: none ahead is known. */
  reset: number | null;
  use: number;
}

/** A moment an account's window reaches its {@link WalkWindow.limit}. */
interface Crossing {
  at: number;
  window: WalkWindow;
}

/**
 * What one percent of a window takes on each account that has it, by account
 * id, so that one account's percent can be spent in another's: a percent of
 * a large plan is more work than a percent of a small one.
 */
interface PercentSizes {
  of: ReadonlyMap<string, number>;
  /** They are weighted tokens; false: plan sizes alone, which only compare accounts' windows of this one kind. */
  tokens: boolean;
}

/**
 * The window `key`'s {@link PercentSizes}: the weighted tokens a percent took
 * on each account, as its own turns measured it. On an account with no
 * measure yet they are estimated by its plan's size (plan-size.ts
 * `planSize`), at the tokens the measured accounts' percents took for
 * theirs; with none measured, the plan sizes stand by themselves.
 */
const percentSizes = (input: CarryInput, key: string): PercentSizes => {
  const holders = input.accounts.flatMap((account) => {
    const window = input.forecasts
      .find((one) => one.accountId === account.id)
      ?.windows.find((one) => windowKey(one) === key);
    return window
      ? [
          {
            id: account.id,
            plan: planSize(
              account,
              input.readings.find((one) => one.accountId === account.id),
              window.group
            ),
            tokens:
              input.paces.get(account.id)?.find((one) => windowKey(one) === key)
                ?.tokensPerPct ?? null,
          },
        ]
      : [];
  });
  let measured = 0;
  let plans = 0;
  for (const { plan, tokens } of holders) {
    if (tokens !== null) {
      measured += tokens;
      plans += plan;
    }
  }
  const tokens = plans > 0;
  const perPlan = tokens ? measured / plans : 1;
  return {
    of: new Map(
      holders.map((one) => [one.id, one.tokens ?? one.plan * perPlan])
    ),
    tokens,
  };
};

/** Percent an hour into each window, by window ({@link windowKey}). */
type Burns = ReadonlyMap<string, number>;

/**
 * The fleet's whole burn as each account would spend it, percent an hour of
 * its own windows, by account id. Every account's pace in a window is
 * turned into what it takes ({@link percentSizes}), summed, and turned back
 * at the rate of the account it lands on, so a Max account's burn fills a Pro
 * account five times as fast.
 *
 * An account without the window (a verified Ultra one has no 5 hours) burns
 * what its other windows say it does, where both kinds are in tokens; the
 * most of them, as a long window's pace averages in its idle hours. In plan
 * sizes alone two kinds of window don't compare, and it adds nothing.
 */
const burnsOf = (input: CarryInput): Map<string, Burns> => {
  const windows = new Map(
    input.forecasts.map((one) => [
      one.accountId,
      bearing(one.windows, null, input.now, null),
    ])
  );
  const sizes = new Map(
    [...new Set([...windows.values()].flat().map(windowKey))].map((key) => [
      key,
      percentSizes(input, key),
    ])
  );
  const spends = (id: string, window: WindowForecast): number =>
    (window.pace ?? 0) * (sizes.get(windowKey(window))?.of.get(id) ?? 0);
  const burns = new Map<string, Map<string, number>>();
  for (const [key, size] of sizes) {
    let fleet = 0;
    for (const [id, own] of windows) {
      const window = own.find((one) => windowKey(one) === key);
      if (window) {
        fleet += spends(id, window);
      } else if (size.tokens) {
        fleet += Math.max(
          0,
          ...own
            .filter((one) => sizes.get(windowKey(one))?.tokens)
            .map((one) => spends(id, one))
        );
      }
    }
    for (const [id, percent] of size.of) {
      const into = burns.get(id) ?? new Map<string, number>();
      burns.set(id, into.set(key, fleet / percent));
    }
  }
  return burns;
};

/**
 * The walk's state: each account's windows' use and reset as time moves.
 * Who can take a session is placement's to say ({@link Walk.carrier}): the
 * walk holds no rule of its own for an account that is out.
 */
class Walk {
  readonly #input: CarryInput;
  /**
   * Each account's windows that bear on a session of no model, by account
   * id: those placement reads for the session the walk places (core
   * `bearing`), so one model's own week neither stops nor shortens it.
   */
  readonly #windows = new Map<string, WalkWindow[]>();

  constructor(input: CarryInput) {
    this.#input = input;
    for (const account of input.accounts) {
      const forecast = input.forecasts.find(
        (one) => one.accountId === account.id
      );
      this.#windows.set(
        account.id,
        bearing(forecast?.windows ?? [], null, input.now, null).map(
          (window) => ({
            key: windowKey(window),
            group: window.group,
            limit: 100 - floorOf(account, window.group),
            ref: { kind: window.kind, scopeLabel: window.scopeLabel },
            use: window.utilization,
            reset: windowResetAt(window),
          })
        )
      );
    }
  }

  /** Windows that reset by `t` start fresh, each to reset again a span of its own later (none ahead for one of no known length). */
  freshen(t: number): void {
    for (const windows of this.#windows.values()) {
      for (const window of windows) {
        if (window.reset !== null && window.reset <= t) {
          const span = windowSpan({
            group: window.group,
            resetsAt: new Date(window.reset).toISOString(),
          });
          window.use = 0;
          window.reset = span === null ? null : window.reset + span;
        }
      }
    }
  }

  /** The readings as the walk has moved them, for placement to read. */
  #readings(): AccountReading[] {
    return this.#input.readings.map((reading) => {
      const walked = new Map(
        (this.#windows.get(reading.accountId) ?? []).map((one) => [
          one.key,
          one,
        ])
      );
      return {
        ...reading,
        windows: reading.windows.map((window) => {
          const at = walked.get(windowKey(window));
          return at
            ? {
                ...window,
                percent: at.use,
                resetsAt:
                  at.reset === null ? null : new Date(at.reset).toISOString(),
              }
            : window;
        }),
      };
    });
  }

  /** Who placement puts a new session on at `t`; null when it puts it on none. */
  carrier(t: number): string | null {
    const input = this.#input;
    const placed = place({
      accounts: input.accounts,
      bench: input.bench,
      kind: input.kind,
      machineId: "fleet",
      now: t,
      readings: this.#readings(),
      routing: input.routing,
      signins: input.accounts
        .filter((account) => input.signedIn.has(account.id))
        .map((account) => ({
          accountId: account.id,
          machineId: "fleet",
          state: "signed-in" as const,
          movedAt: null,
          movedFrom: null,
          reason: null,
          refusalReach: null,
          checkedAt: t,
        })),
    });
    return placed.ok ? placed.accountId : null;
  }

  /**
   * The next window of `id` to reach its limit, carrying from `t` at
   * `burns`; null when none is heading for one. A window already past it is
   * no moment ahead: placement still puts sessions there (on extra usage).
   */
  crossing(id: string, burns: Burns, t: number): Crossing | null {
    let soonest: Crossing | null = null;
    for (const window of this.#windows.get(id) ?? []) {
      const burn = burns.get(window.key) ?? 0;
      if (burn <= 0 || window.use >= window.limit) {
        continue;
      }
      const at = t + ((window.limit - window.use) / burn) * HOUR_MS;
      if (!soonest || at < soonest.at) {
        soonest = { at, window };
      }
    }
    return soonest;
  }

  /** Spends `burns` into `id`'s windows from `t` to `until`; the window `crossed` there stands at its limit exactly. */
  spend(
    id: string,
    burns: Burns,
    t: number,
    until: number,
    crossed: WalkWindow | null
  ): void {
    for (const window of this.#windows.get(id) ?? []) {
      window.use =
        window === crossed
          ? window.limit
          : window.use + ((burns.get(window.key) ?? 0) * (until - t)) / HOUR_MS;
    }
  }

  /** The window of `id` at or past its limit that resets last: the one that keeps new sessions off it; null when none is. */
  stopping(id: string): WindowRef | null {
    let last: WalkWindow | null = null;
    for (const window of this.#windows.get(id) ?? []) {
      if (
        window.use >= window.limit &&
        (!last ||
          (window.reset ?? Number.POSITIVE_INFINITY) >
            (last.reset ?? Number.POSITIVE_INFINITY))
      ) {
        last = window;
      }
    }
    return last?.ref ?? null;
  }

  /** The next moment after `t` an account may come back: a bench ends or a window resets. */
  nextBack(t: number): number {
    const later = [
      ...this.#input.bench.map((one) => one.until),
      ...[...this.#windows.values()]
        .flat()
        .map((window) => window.reset)
        .filter((at): at is number => at !== null),
    ].filter((at) => at > t);
    return later.length > 0 ? Math.min(...later) : Number.POSITIVE_INFINITY;
  }
}

/**
 * The walk from now to the horizon, a step at a time: who carries over
 * `from`..`to`, placement asked afresh at the top of each step, with the
 * walk as it stood then. The fleet's burn (`fleet`, {@link burnsOf}) moves
 * onto whichever account carries, into its own windows, whichever it has;
 * the others hold where they are, since nothing CawCo sees spends them.
 */
function* steps(
  input: CarryInput,
  fleet: ReadonlyMap<string, Burns>
): Generator<{ carrier: string | null; from: number; to: number; walk: Walk }> {
  const horizon = input.now + HORIZON_MS;
  const walk = new Walk(input);

  let t = input.now;
  // A bound on steps: each one ends where a window reaches its limit or
  // resets, of which a handful of accounts have few within the horizon.
  for (let step = 0; step < 64 && t < horizon; step += 1) {
    walk.freshen(t);
    const carrier = walk.carrier(t);
    const burns: Burns = (carrier && fleet.get(carrier)) || new Map();
    const crossing = carrier ? walk.crossing(carrier, burns, t) : null;
    const until = Math.min(
      horizon,
      crossing?.at ?? Number.POSITIVE_INFINITY,
      walk.nextBack(t)
    );
    yield { carrier, from: t, to: until, walk };
    if (carrier) {
      walk.spend(
        carrier,
        burns,
        t,
        until,
        crossing?.at === until ? crossing.window : null
      );
    }
    t = until;
  }
}

/**
 * Which account carries new sessions of `kind` from now to the horizon, as
 * placement chooses at each step ({@link steps}). An account's span ends
 * where placement stops putting new sessions on it: at the floor it keeps,
 * or its limit with none kept. The sessions already on it may burn on past
 * that: its windows' `pace` and `runsOutAt` say so ({@link windowForecast}),
 * and no span does. A span nothing can carry is null.
 */
export const carrySequence = (input: CarryInput): CarrySpan[] => {
  const spans: CarrySpan[] = [];
  for (const { carrier, from, to } of steps(input, burnsOf(input))) {
    pushCarry(spans, carrier, from, to);
  }
  return spans;
};

/**
 * When each account would stop taking new sessions, were it to take them
 * all from now: the same walk with that account alone, whatever the
 * strategy's order and wherever it is signed in. One that lasts the horizon
 * has none.
 */
export const carryStops = (input: CarryInput): CarryStop[] => {
  const fleet = burnsOf(input);
  return input.accounts.flatMap((account) => {
    const alone: CarryInput = {
      ...input,
      accounts: [account],
      bench: input.bench.filter((one) => one.accountId === account.id),
      routing: { ...input.routing, [input.kind]: { strategy: "fill-first" } },
      signedIn: new Set([account.id]),
    };
    for (const { carrier, from, walk } of steps(alone, fleet)) {
      if (!carrier) {
        return [
          {
            accountId: account.id,
            at: from,
            window: walk.stopping(account.id),
          },
        ];
      }
    }
    return [];
  });
};
