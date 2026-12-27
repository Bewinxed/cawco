import {
  type Account,
  type AccountBench,
  type AccountForecast,
  type AccountReading,
  type CarrySpan,
  type CarryStop,
  type ProviderRouting,
  pushCarry,
  scopeBears,
  type WindowForecast,
  type WindowRef,
} from "@cawco/core/accounts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import type { LimitWindow } from "@cawco/core/usage/types";
import {
  bearing,
  freshWindows,
  openedAt,
  resetMinute,
  runOutAt,
  windowKey,
  windowResetAt,
  windowSpan,
} from "@cawco/core/usage/windows";
import type { DbShape } from "./db";
import type { UsagePeriod, UsageSummary, WindowCost } from "./db/usage-periods";
import { LOOK_AHEAD_MS } from "./decide";
import { type Arrival, arrivingBurn, floorOf, place } from "./placement";
import { planSize } from "./plan-size";
import { type AccountPaces, paceFrom, type WindowPace } from "./window-paces";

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
 * The usage summary of `accountIds` a forecast reads at `now`, as the
 * readings of the last {@link LOOKBACK_MS} draw it (db usage-periods.ts
 * `summary`): the periods read since, each from its first reading since, and
 * what each window's latest use took.
 */
export const readSummary = (
  db: Pick<DbShape, "usagePeriods">,
  accountIds: readonly string[],
  now: number
): UsageSummary => db.usagePeriods.summary(accountIds, now - LOOKBACK_MS);

const resetMs = (window: Pick<LimitWindow, "resetsAt">): number | null =>
  window.resetsAt ? Date.parse(window.resetsAt) : null;

/** Whether `period`, or a cost, is of `accountId`'s window `window` (its kind and scope). */
const ofWindow = (
  period: Pick<UsagePeriod, "accountId" | "kind" | "scopeLabel">,
  accountId: string,
  window: Pick<LimitWindow, "kind" | "scopeLabel">
): boolean =>
  period.accountId === accountId &&
  period.kind === window.kind &&
  period.scopeLabel === window.scopeLabel;

/**
 * The fewest percent a window must have moved, summed over its periods,
 * before what a percent costs is taken from it: a reading rounds to whole
 * percents, so one or two of them say little.
 */
const MIN_PCT_MEASURED = 3;

/**
 * What one percent of `window` costs now, by `measure` of the turns CawCo
 * saw in its latest use (db usage-periods.ts `WindowCost`). Null until that
 * use is {@link MIN_PCT_MEASURED} percent, or where its turns measured none.
 */
const perPercent = (
  cost: WindowCost | undefined,
  measure: "tokens" | "usd"
): number | null =>
  cost && cost.percent >= MIN_PCT_MEASURED && cost[measure] > 0
    ? cost[measure] / cost.percent
    : null;

/** The latest use of `accountId`'s `window`. */
const costOf = (
  window: Pick<LimitWindow, "kind" | "scopeLabel">,
  costs: readonly WindowCost[],
  accountId: string
): WindowCost | undefined =>
  costs.find((one) => ofWindow(one, accountId, window));

/**
 * What one percent of an account's window costs in dollars
 * ({@link perPercent}): the `turn_usage` cost (Claude Code's own `costUSD`)
 * of the turns in its latest use.
 */
export const usdPerPercent = (
  window: Pick<LimitWindow, "kind" | "scopeLabel">,
  costs: readonly WindowCost[],
  accountId: string
): number | null => perPercent(costOf(window, costs, accountId), "usd");

/**
 * Percent per hour of `window` since it opened, nothing used then, up to
 * `now`, over the stretch a pace is read over (window-paces.ts `paceFrom`).
 * One whose use was cleared before its reset opened anew there (db
 * usage-periods.ts: the period that ended then is of another reset minute),
 * and one of no known length is read from its first reading, null before one.
 *
 * In percents as they cost now: what it moved before its latest use began
 * was moved at whatever a percent took then, so that part is its turns'
 * tokens at today's {@link perPercent}.
 */
const paceOf = (
  window: LimitWindow,
  { costs, periods }: UsageSummary,
  accountId: string,
  now: number
): number | null => {
  const minute = resetMinute(window);
  const own = periods.filter((one) => ofWindow(one, accountId, window));
  const period = own.find((one) => one.resetMinute === minute);
  const start = openedAt(window);
  if (start === null && !period) {
    return null;
  }
  const opened = own.reduce(
    (latest, one) =>
      one !== period && one.resetMinute !== null && one.resetMinute <= now
        ? Math.max(latest, one.resetMinute)
        : latest,
    start ?? period?.firstAt ?? now
  );
  const before = start === null ? (period?.firstPercent ?? 0) : 0;
  const cost = costOf(window, costs, accountId);
  const perPct = perPercent(cost, "tokens");
  const moved =
    period && cost && perPct !== null && cost.from > period.firstAt
      ? period.firstPercent +
        (period.tokens - cost.tokens) / perPct +
        cost.percent
      : window.percent;
  return Math.max(
    0,
    (moved - before) / ((now - paceFrom(opened, now)) / HOUR_MS)
  );
};

/**
 * One window now: use, pace and when it runs out. The pace is what the
 * sessions there spend, for placement and the one decision; when it runs out
 * is what a person is told, by the rule of Claude's own page (core
 * `runOutAt`), so the two pages name one moment whatever runs there.
 */
const windowForecast = (
  window: LimitWindow,
  summary: UsageSummary,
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
  const pace = running ? paceOf(window, summary, accountId, now) : 0;
  const runsOutAt = runOutAt(window, now);
  return {
    ...base,
    utilization: window.percent,
    pace,
    ...(runsOutAt === null ? {} : { runsOutAt }),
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
  summary: UsageSummary,
  running: ReadonlySet<string>,
  now: number
): Map<string, WindowPace[]> =>
  new Map(
    accountForecasts(accounts, readings, summary, running, now).map(
      (forecast) => [
        forecast.accountId,
        forecast.windows.map((window) => ({
          kind: window.kind,
          scopeLabel: window.scopeLabel,
          pace: window.pace,
          tokensPerPct: perPercent(
            costOf(window, summary.costs, forecast.accountId),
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
  summary: UsageSummary,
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
      windowForecast(window, summary, account.id, running.has(account.id), now)
    );
    return {
      accountId: account.id,
      bindingWindow: bindingWindow(windows, now),
      lastSeenAt: reading?.lastSeenAt ?? null,
      windows,
    };
  });

/** What the walk reads: the figures a start at `now` is placed by (spawns.ts `startsRead`), and the accounts' forecasts and readings. */
export interface CarryInput {
  accounts: Account[];
  arrivals: readonly Arrival[];
  bench: AccountBench[];
  /** What a new session of `kind` is expected to burn, weighted tokens an hour; null when unmeasured. */
  burn: number | null;
  forecasts: AccountForecast[];
  kind: "yours" | "delegates";
  now: number;
  /** Each window's pace and what one percent of it takes ({@link accountPaces}), as {@link summary} gives them. */
  paces: AccountPaces;
  readings: AccountReading[];
  routing: ProviderRouting;
  /** The accounts with a session running. */
  running: ReadonlySet<string>;
  /** Accounts signed in on at least one machine. */
  signedIn: ReadonlySet<string>;
  summary: UsageSummary;
}

/** One window of an account as the walk moves it. */
interface WalkWindow {
  group: string;
  key: string;
  /** Its reset has passed and nothing has run there since: its next turn opens it ({@link Walk.open}). */
  lapsed: boolean;
  /** Percent used at which placement puts no new session on it: 100 less the floor its account keeps (placement.ts `floorOf`). */
  limit: number;
  /** Its open period's row, as the walk's readings move it on; none until one does. */
  period: UsagePeriod | undefined;
  /** Percent used, as its account last reported it: what placement reads. */
  read: number;
  ref: WindowRef;
  /** Null: none ahead is known. */
  reset: number | null;
  use: number;
}

/** When a window's use next comes to `percent`, carrying. */
interface Move {
  at: number;
  percent: number;
  window: WalkWindow;
}

/**
 * The longest the walk goes without asking placement again: between two
 * readings its answer moves with the clock alone (a run-out against a
 * reset, a week's pace line), and the screens tell the spans by the minute.
 */
export const ASK_EVERY_MS = MINUTE_MS;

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

/** An epoch moment as a reading writes a reset. */
const isoOf = (at: number | null): string | null =>
  at === null ? null : new Date(at).toISOString();

/** When a lapsed window that a turn opens at `t` next resets ({@link Walk.open}). */
const nextReset = (
  { group, reset }: Pick<WalkWindow, "group" | "reset">,
  t: number
): number | null => {
  let next = reset;
  while (next !== null && next <= t) {
    const span = windowSpan({ group, resetsAt: isoOf(next) });
    if (span === null) {
      return null;
    }
    next = (group === "session" ? t : next) + span;
  }
  return next;
};

/** Percent an hour into each window, by window ({@link windowKey}). */
type Burns = ReadonlyMap<string, number>;

/** What the fleet burns, as the walk spends it. */
interface Fleet {
  /** By account id: the whole burn, spent on that account. */
  burns: ReadonlyMap<string, Burns>;
  /** By window: what a percent takes on each account. */
  sizes: ReadonlyMap<string, PercentSizes>;
  /** The whole burn, weighted tokens an hour, as the measured windows tell it (the most of them); null with none measured. */
  tokens: number | null;
}

/**
 * The fleet's whole burn as each account would spend it, percent an hour of
 * its own windows, by account id. Every account's pace in a window is
 * turned into what it takes ({@link percentSizes}), with the burn of its
 * sessions the pace does not count yet (placement.ts `arrivingBurn`) where
 * that is in tokens, summed, and turned back at the rate of the account it
 * lands on, so a Max account's burn fills a Pro account five times as fast.
 *
 * An account without the window (a verified Ultra one has no 5 hours) burns
 * what its other windows say it does, where both kinds are in tokens; the
 * most of them, as a long window's pace averages in its idle hours. In plan
 * sizes alone two kinds of window don't compare, and it adds nothing.
 */
const fleetOf = (input: CarryInput): Fleet => {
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
  const spends = (id: string, window: WindowForecast): number => {
    const size = sizes.get(windowKey(window));
    return (
      (window.pace ?? 0) * (size?.of.get(id) ?? 0) +
      (size?.tokens ? arrivingBurn(input.arrivals, id, window, input.now) : 0)
    );
  };
  const burns = new Map<string, Map<string, number>>();
  let tokens: number | null = null;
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
    if (size.tokens) {
      tokens = Math.max(tokens ?? 0, fleet);
    }
    for (const [id, percent] of size.of) {
      const into = burns.get(id) ?? new Map<string, number>();
      burns.set(id, into.set(key, fleet / percent));
    }
  }
  return { burns, sizes, tokens };
};

/**
 * The walk's state: each account's windows as time moves, and what its
 * readings would say of them. Who can take a session is placement's to say
 * ({@link Walk.carrier}): the walk holds no rule of its own for an account
 * that is out, or for which goes first.
 */
class Walk {
  readonly #input: CarryInput;
  readonly #fleet: Fleet;
  /** The accounts with sessions running: those at the start, and each that has carried since. */
  readonly #running: Set<string>;
  /** The accounts' paces by the walk's readings, each read again once it has moved ({@link Walk.carrier}). */
  readonly #paces: Map<string, WindowPace[]>;
  /** The accounts whose paces the walk has moved since placement last asked. */
  readonly #moved = new Set<string>();
  /** The readings as the walk has moved them, for placement to read. */
  readonly #readings: Map<string, AccountReading>;
  /** The input's periods, by account id. */
  readonly #periods = new Map<string, UsagePeriod[]>();
  /**
   * Each account's windows that bear on a session of no model, by account
   * id: those placement reads for the session the walk places (core
   * `bearing`), so one model's own week neither stops nor shortens it.
   */
  readonly #windows = new Map<string, WalkWindow[]>();

  constructor(input: CarryInput, fleet: Fleet) {
    this.#input = input;
    this.#fleet = fleet;
    this.#running = new Set(input.running);
    this.#paces = new Map(input.paces);
    this.#readings = new Map(input.readings.map((one) => [one.accountId, one]));
    for (const period of input.summary.periods) {
      const own = this.#periods.get(period.accountId) ?? [];
      own.push(period);
      this.#periods.set(period.accountId, own);
    }
    for (const account of input.accounts) {
      const reading = input.readings.find(
        (one) => one.accountId === account.id
      );
      const kinds = reading?.windowKinds ?? null;
      this.#windows.set(
        account.id,
        (reading?.windows ?? []).flatMap((window): WalkWindow[] => {
          const key = windowKey(window);
          const reset = windowResetAt(window);
          const lapsed = reset !== null && reset <= input.now;
          // Another model's, or one the account no longer has.
          if (
            !scopeBears(window.scopeLabel, null) ||
            (lapsed && kinds !== null && !kinds.includes(key))
          ) {
            return [];
          }
          const minute = resetMinute(window);
          return [
            {
              key,
              group: window.group,
              lapsed,
              limit: 100 - floorOf(account, window.group),
              period: lapsed
                ? undefined
                : input.summary.periods.find(
                    (one) =>
                      ofWindow(one, account.id, window) &&
                      one.resetMinute === minute
                  ),
              read: window.percent,
              ref: { kind: window.kind, scopeLabel: window.scopeLabel },
              reset,
              use: lapsed ? 0 : window.percent,
            },
          ];
        })
      );
    }
  }

  /** Windows whose reset has come by `t` are over: nothing used, until a turn opens the next. */
  lapse(t: number): void {
    for (const [id, windows] of this.#windows) {
      for (const window of windows) {
        if (!window.lapsed && window.reset !== null && window.reset <= t) {
          window.lapsed = true;
          window.period = undefined;
          window.use = 0;
          this.#moved.add(id);
        }
      }
    }
  }

  /**
   * `id` takes sessions from `t`: its lapsed windows open, a 5-hour one for
   * five hours from this turn, any longer one to its next reset on the
   * schedule it keeps (none known for one of no known length).
   */
  open(id: string, t: number): void {
    if (!this.#running.has(id)) {
      this.#running.add(id);
      this.#moved.add(id);
    }
    for (const window of this.#windows.get(id) ?? []) {
      if (window.lapsed) {
        window.lapsed = false;
        window.read = 0;
        window.reset = nextReset(window, t);
        this.#report(id, window, t, 0);
      }
    }
  }

  /**
   * The weighted tokens the walk spends for a percent of `id`'s `window`: its
   * size, or, where nothing has measured that window yet, what the fleet's
   * burn takes to move it one. Null when nothing measures the burn.
   */
  #tokensPerPct(id: string, window: WalkWindow): number | null {
    const size = this.#fleet.sizes.get(window.key);
    if (size?.tokens) {
      return size.of.get(id) ?? null;
    }
    const burn = this.#fleet.burns.get(id)?.get(window.key) ?? 0;
    return this.#fleet.tokens === null || burn <= 0
      ? null
      : this.#fleet.tokens / burn;
  }

  /** `id`'s account reports `window` at `t`, `percent` used: its reading and its period move, as a report moves the hub's (db usage-periods.ts `notePeriods`). */
  #report(id: string, window: WalkWindow, t: number, percent: number): void {
    const was = window.period;
    const perPct = this.#tokensPerPct(id, window);
    const moved = percent - (was?.lastPercent ?? percent);
    window.period = {
      accountId: id,
      kind: window.ref.kind,
      scopeLabel: window.ref.scopeLabel,
      resetMinute: resetMinute({ resetsAt: isoOf(window.reset) }),
      firstAt: was?.firstAt ?? t,
      firstPercent: was?.firstPercent ?? percent,
      lastAt: t,
      lastPercent: percent,
      // Moved by a burn nothing measures, it measures nothing.
      tokens: perPct === null ? 0 : (was?.tokens ?? 0) + moved * perPct,
      usd: was?.usd ?? 0,
    };
    window.read = percent;
    const resetsAt = isoOf(window.reset);
    const reading = this.#readings.get(id);
    if (reading) {
      this.#readings.set(id, {
        ...reading,
        windows: reading.windows.map((one) =>
          windowKey(one) === window.key ? { ...one, percent, resetsAt } : one
        ),
      });
    }
    this.#moved.add(id);
  }

  /**
   * `id`'s paces at `t`, read from the walk's readings as the hub reads them
   * from its own ({@link accountPaces}). What a percent costs stays as the
   * hub measured it; a window it had no measure of takes the walk's.
   */
  #pacesOf(id: string, t: number): WindowPace[] {
    const open = (this.#windows.get(id) ?? []).flatMap((window) =>
      window.period ? [window.period] : []
    );
    const closed = (this.#periods.get(id) ?? []).filter(
      (one) =>
        !open.some(
          (each) =>
            ofWindow(one, id, each) && one.resetMinute === each.resetMinute
        )
    );
    const measured = this.#input.summary.costs.filter(
      (one) => one.accountId === id && perPercent(one, "tokens") !== null
    );
    const walked = open
      .filter((one) => !measured.some((each) => ofWindow(each, id, one)))
      .map((one) => ({
        ...one,
        from: one.firstAt,
        percent: one.lastPercent - one.firstPercent,
      }));
    return (
      accountPaces(
        this.#input.accounts.filter((one) => one.id === id),
        [...this.#readings.values()].filter((one) => one.accountId === id),
        { costs: [...measured, ...walked], periods: [...closed, ...open] },
        this.#running,
        t
      ).get(id) ?? []
    );
  }

  /**
   * Who placement puts a new session on at `t`; null when it puts it on
   * none. Asked as a start asks it (spawns.ts `placementInput`): the paces
   * its readings give, the burn the session brings, the sessions arriving.
   */
  carrier(t: number): string | null {
    const input = this.#input;
    for (const id of this.#moved) {
      this.#paces.set(id, this.#pacesOf(id, t));
    }
    this.#moved.clear();
    const placed = place({
      accounts: input.accounts,
      arrivals: input.arrivals,
      bench: input.bench,
      burn: input.burn,
      kind: input.kind,
      machineId: "fleet",
      now: t,
      paces: this.#paces,
      readings: [...this.#readings.values()],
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

  /** The burn `id` takes carrying, percent an hour into `window`; none into one already spent (on extra usage). */
  #burn(id: string, window: WalkWindow): number {
    return window.use >= 100
      ? 0
      : (this.#fleet.burns.get(id)?.get(window.key) ?? 0);
  }

  /**
   * The next move of a window of `id` that placement answers to, carrying
   * from `t`; null when none is heading for one. Between accounts it is the
   * next whole percent, when Claude Code reports (core usage/observed.ts);
   * with the account alone (`alone`), only the limit.
   */
  next(id: string, t: number, alone: boolean): Move | null {
    let soonest: Move | null = null;
    for (const window of this.#windows.get(id) ?? []) {
      const burn = this.#burn(id, window);
      const percent =
        alone && window.use < window.limit
          ? window.limit
          : Math.floor(window.read) + 1;
      if (burn > 0) {
        // Use may have come to it by a rounding already: then it is now.
        const at = t + Math.max(0, (percent - window.use) / burn) * HOUR_MS;
        if (!soonest || at < soonest.at) {
          soonest = { at, percent, window };
        }
      }
    }
    return soonest;
  }

  /** Spends the fleet's burn into `id`'s windows from `t` to `until`; the window `moved` then is reported. */
  spend(id: string, t: number, until: number, moved: Move | null): void {
    for (const window of this.#windows.get(id) ?? []) {
      if (window === moved?.window) {
        window.use = moved.percent;
        this.#report(id, window, until, moved.percent);
      } else {
        window.use += (this.#burn(id, window) * (until - t)) / HOUR_MS;
      }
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

/** A step of the walk: who carries over `from`..`to`. */
interface Step {
  carrier: string | null;
  from: number;
  to: number;
  walk: Walk;
}

/**
 * The walk from now to the horizon, a step at a time, placement asked
 * afresh at the top of each, with the walk as it stood then. It is asked
 * again whenever what it reads moves: a window reported at its next
 * percent, a reset, a bench's end, and otherwise every
 * {@link ASK_EVERY_MS}. With one account there is nothing to rank, and with
 * none able to carry nothing spends, so those answers hold until a limit, a
 * reset or a bench's end. The fleet's burn ({@link fleetOf}) moves onto
 * whichever account carries, into its own windows, whichever it has; the
 * others hold where they are, since nothing CawCo sees spends them. Every
 * step ends later than it began or on a whole percent, so the walk ends.
 */
function* steps(input: CarryInput, fleet: Fleet): Generator<Step> {
  const horizon = input.now + HORIZON_MS;
  const alone = input.accounts.length === 1;
  const walk = new Walk(input, fleet);

  let t = input.now;
  while (t < horizon) {
    walk.lapse(t);
    const carrier = walk.carrier(t);
    if (carrier) {
      walk.open(carrier, t);
    }
    const move = carrier ? walk.next(carrier, t, alone) : null;
    const until = Math.min(
      horizon,
      move?.at ?? Number.POSITIVE_INFINITY,
      walk.nextBack(t),
      carrier && !alone ? t + ASK_EVERY_MS : Number.POSITIVE_INFINITY
    );
    yield { carrier, from: t, to: until, walk };
    if (carrier) {
      walk.spend(carrier, t, until, move?.at === until ? move : null);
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
  for (const { carrier, from, to } of steps(input, fleetOf(input))) {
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
  const fleet = fleetOf(input);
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
