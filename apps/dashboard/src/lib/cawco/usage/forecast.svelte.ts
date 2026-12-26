/**
 * The usage forecast's reader: `/api/accounts/forecast?provider=anthropic`,
 * read whenever the hub's accounts signal fires (on connect, and each
 * `kind: 'usage'` frame: `followAccounts`), and the minute clock every
 * Rings surface counts down by. Every surface (the rail strip, the phone
 * strip, the popover, the sheet, the Usage page, the New session chip)
 * reads the one view derived here, so they never disagree.
 *
 * `cause` says why the view last moved: a new reading ("data") eases arcs
 * and morphs figures; the minute moving on ("clock") changes the words in
 * place, with nothing animated for it.
 */

import {
  accountNames,
  type CarrySpan,
  CHATGPT_PROVIDER,
  type ProviderForecast,
} from "@cawco/core/accounts";
import { AGY_PROVIDER } from "@cawco/core/harness/agy-account";
import { traitsOf } from "@cawco/core/harness/traits";
import { hub } from "#lib/platform/hub.js";
import { hubAsk } from "#lib/platform/hub-read.js";
import {
  accountsStore,
  followAccounts,
  servedUsage,
} from "../stores/accounts.svelte";
import { boardStore } from "../stores/board.svelte";
import { usageStore } from "../stores/usage.svelte";
import { speakingReading } from "../usage";
import {
  antigravityRings,
  type ClaudeRings,
  chatgptRings,
  claudeRings,
  openCodeRing,
  type RingAccount,
} from "./rings";

const state = $state<{
  forecast: ProviderForecast | null;
  read: boolean;
  now: number;
  cause: "data" | "clock";
}>({
  forecast: null,
  /** The forecast has been read once: none since means none, not not-yet. */
  read: false,
  now: Date.now(),
  cause: "data",
});

async function readForecast(): Promise<void> {
  try {
    const answer = await hubAsk(
      hub.api.accounts.forecast.get({
        query: { provider: "anthropic" },
      })
    );
    if (!answer.ok) {
      return;
    }
    holdForecast(answer.value, Date.now());
  } catch {
    // A failed read keeps what was there; the next signal reads again.
  }
}

/** The forecast drawn: the page's own reading, else the server's for this page. */
const forecastNow = (): ProviderForecast | null =>
  state.read ? state.forecast : (servedUsage()?.forecast ?? null);

/**
 * The minute clock's time; on the server, the request's own: its module
 * outlives every request, and its clock never moves there.
 */
const nowRead = (): number =>
  typeof window === "undefined" ? Date.now() : state.now;

/** Keeps a forecast as the hub's read brings it, read at `now`. */
export function holdForecast(forecast: ProviderForecast, now: number): void {
  state.forecast = forecast;
  state.read = true;
  state.cause = "data";
  state.now = now;
}

/** The surfaces drawing the forecast now, and the minute clock they share. */
let drawing = 0;
let clock: ReturnType<typeof setInterval> | undefined;

/** Starts the reader and its minute clock for the first Rings surface to mount; every one calls it as it mounts, and the stop it returns, the last one's, ends both. */
export function startForecast(): () => void {
  drawing += 1;
  if (drawing === 1) {
    followAccounts(() => {
      readForecast();
    });
    readForecast();
    clock = setInterval(() => {
      state.cause = "clock";
      state.now = Date.now();
    }, 60_000);
  }
  return () => {
    drawing -= 1;
    if (drawing === 0) {
      clearInterval(clock);
      followAccounts(null);
    }
  };
}

const claude = $derived.by((): ClaudeRings | null => {
  const view = accountsStore.accounts;
  const forecast = forecastNow();
  if (!(view && forecast)) {
    return null;
  }
  const rings = claudeRings({
    accounts: view.accounts.filter(
      (account) => account.provider === forecast.provider
    ),
    bench: view.bench,
    forecast,
    // The live rows, which are all an account's rings count: the board's
    // two thousand, filtered once per account, ran on every row's change.
    instances: boardStore.runningInstances,
    now: nowRead(),
    routing: view.routing.find((one) => one.provider === forecast.provider),
  });
  // An account nothing has reported on yet has no rings to draw.
  const shown = rings.accounts.filter((ring) => ring.w5 || ring.week);
  return shown.length > 0 ? { ...rings, accounts: shown } : null;
});

/** ChatGPT's accounts as rings; none without a reading of their windows. */
const chatgpt = $derived.by((): RingAccount[] => {
  const view = accountsStore.accounts;
  const read = (view?.accounts ?? [])
    .filter((account) => account.provider === CHATGPT_PROVIDER)
    .flatMap((account) => {
      const reading = view?.readings.find(
        (one) => one.accountId === account.id
      );
      return reading && reading.windows.length > 0
        ? [{ account, reading }]
        : [];
    });
  return chatgptRings(
    read,
    boardStore.runningInstances,
    nowRead(),
    claude?.accounts.map((ring) => ring.hue) ?? []
  );
});

const openCode = $derived.by((): RingAccount | null => {
  const reading = speakingReading(usageStore.openCodeGoLimits)?.reading;
  if (!reading || reading.windows.length === 0) {
    return null;
  }
  return openCodeRing(
    reading,
    boardStore.runningInstances.filter(
      (row) =>
        traitsOf(row.harness).providerLimit === "go" &&
        (row.status === "running" || row.status === "starting")
    ),
    nowRead(),
    // Shown beside these: never in a hue one of them wears.
    [...(claude?.accounts ?? []), ...chatgpt].map((ring) => ring.hue)
  );
});

/**
 * Antigravity's accounts as rings, one per model group (rings.ts
 * `antigravityRings`), in the accounts' order; none without a reading.
 */
const antigravity = $derived.by((): RingAccount[] => {
  const view = accountsStore.accounts;
  if (!view) {
    return [];
  }
  const accounts = view.accounts.filter(
    (account) => account.provider === AGY_PROVIDER
  );
  const names = accountNames(accounts);
  const read = accounts.flatMap((account) => {
    const reading = usageStore.agyLimits[account.id];
    return reading && reading.windows.length > 0
      ? [
          {
            account: {
              id: account.id,
              hue: account.hue,
              name: names.get(account.id) ?? account.id,
            },
            reading,
          },
        ]
      : [];
  });
  return antigravityRings(read, boardStore.runningInstances, nowRead(), [
    ...[...(claude?.accounts ?? []), ...chatgpt].map((ring) => ring.hue),
    ...(openCode ? [openCode.hue] : []),
  ]);
});

export const usage = {
  /** Claude's accounts as Rings, and the carry answer; null without a reading. */
  get claude() {
    return claude;
  },
  /** ChatGPT's accounts as rings; empty without a reading. */
  get chatgpt() {
    return chatgpt;
  },
  /** Opencode Go's plan as one ring; null without a reading. */
  get openCode() {
    return openCode;
  },
  /** Antigravity's accounts as rings, one per model group; empty without a reading. */
  get antigravity() {
    return antigravity;
  },
  /** Who carries your new sessions across the 5-hour horizon, span by span. */
  get spans(): CarrySpan[] {
    return forecastNow()?.yours ?? [];
  },
  /**
   * Everything the view is drawn from has been read once: the forecast and
   * the accounts (`/api/accounts`), which name every ring. Before the
   * accounts land, `claude` is null for want of them, not for want of a
   * reading: the rail's lines read as none then, and a strip read as empty
   * where eight accounts were about to stand (0.0083 of a desk load's CLS).
   */
  get read() {
    return (
      (state.read || servedUsage() !== null) && accountsStore.accounts !== null
    );
  },
  /** The minute clock. */
  get now() {
    return nowRead();
  },
  /** Why the view last moved. */
  get cause() {
    return state.cause;
  },
};
