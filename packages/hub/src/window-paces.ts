/**
 * Each account's window paces as placement and the one decision read them: made by
 * forecast.ts (`accountPaces`), read by placement.ts's carry test.
 */

import { MINUTE_MS } from "@cawco/core/time";

/**
 * The shortest stretch a window's pace is read over. A turn's spend lands
 * whole, so a window minutes old has a use and no rate yet: 3% seen 5
 * seconds after 0% read as 2,100% an hour (2026-12-27).
 */
// @limit measured: over nine days of six Claude accounts' readings (136 five-hour windows, to 2026-12-27) the use over the time since a window opened missed the next hour's by 34 points an hour in its first 10 minutes and 19 in the next 10; over half an hour at least, by 9 and 10; past 40 minutes the two are one
const MIN_PACE_SPAN_MS = 30 * MINUTE_MS;

/**
 * Where the stretch starts that a window opened at `opened` is read over at
 * `now`: its opening, or {@link MIN_PACE_SPAN_MS} back while it is younger
 * than that. What is known of the time before it opened is what each session
 * there burned, which placement.ts `arrivingBurn` counts for it.
 */
export const paceFrom = (opened: number, now: number): number =>
  Math.min(opened, now - MIN_PACE_SPAN_MS);

/** One window's pace for placement and rebalancing, and what one percent of it costs. */
export interface WindowPace {
  kind: string;
  /** Percent per hour since the window opened, over half an hour at least ({@link paceFrom}); 0 when nothing runs there, null when not measured. */
  pace: number | null;
  scopeLabel: string | null;
  /** Weighted tokens (turn-weight.ts `weightedTokens`) one percent of the window took; null when unmeasured. */
  tokensPerPct: number | null;
}

/** Each account's window paces, by account id. */
export type AccountPaces = ReadonlyMap<string, WindowPace[]>;
