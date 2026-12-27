/**
 * The Usage page's limits on a fleet whose accounts hold unused resets
 * (runway-fleet.ts "offers", "all-out"), or with none, two of a ChatGPT account's beside Claude's,
 * and the hub that answers the page there: it uses a reset as the real one
 * does (hub routes/accounts.ts), the limits it clears read empty at the next
 * read, and the reset one fewer. `Client`'s never gets an answer.
 */
import {
  type AccountResetUse,
  CHATGPT_PROVIDER,
  type ProviderForecast,
} from "@cawco/core/accounts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { delay, HttpResponse, http } from "msw";
import { standHub } from "../hub/hub-fixture";
import { seedSidebar } from "../sidebar-fixture";
import type { AccountsView } from "../stores/accounts.svelte";
import { type FleetKind, runwayFleet, standFleet } from "./runway-fleet";

const CHATGPT = "acct-chatgpt";
/** The account whose use no answer comes back for. */
const SILENT = "acct-client";
/** How long a use takes to be answered. */
const USE_MS = 900;

/** `view` with a ChatGPT account and its two resets. */
const withChatgpt = (view: AccountsView, now: number): AccountsView => {
  const [first] = view.accounts;
  if (!first) {
    return view;
  }
  const window = (
    group: "session" | "weekly",
    used: number,
    hours: number
  ) => ({
    group,
    isActive: false,
    kind: group === "session" ? "session" : "weekly_all",
    percent: used,
    resetsAt: new Date(now + hours * HOUR_MS).toISOString(),
    scopeLabel: null,
    severity: "normal",
  });
  return {
    ...view,
    accounts: [
      ...view.accounts,
      {
        ...first,
        email: "maya@northwind.dev",
        hue: "amber",
        id: CHATGPT,
        label: null,
        order: view.accounts.length,
        provider: CHATGPT_PROVIDER,
      },
    ],
    offers: [
      ...view.offers,
      {
        accountId: CHATGPT,
        notices: [],
        resets: [9, 23].map((days) => ({
          clears: [
            { group: "session", scopeLabel: null },
            { group: "weekly", scopeLabel: null },
          ],
          endsAt: now + days * DAY_MS,
          givesBackWeek: false,
          id: `credit-${days}`,
          left: 1,
          request: `redeem-${days}`,
          waits: null,
        })),
      },
    ],
    readings: [
      {
        accountId: CHATGPT,
        lastSeenAt: now - 2 * MINUTE_MS,
        overage: null,
        subscription: "plus",
        windowKinds: ["session", "weekly_all"],
        windows: [window("session", 64, 3), window("weekly", 52, 98)],
      },
    ],
  };
};

/** Stands the page on `kind`'s fleet and its hub. */
export async function standLimits(kind: FleetKind): Promise<void> {
  const now = Date.now();
  const fleet = runwayFleet(kind, now);
  let view = withChatgpt(fleet.view, now);
  let { forecast }: { forecast: ProviderForecast } = fleet;

  /** `reset` of `accountId` used: what it clears reads empty, and one fewer is left. */
  const used = (accountId: string, reset: string): AccountResetUse => {
    const offer = view.offers.find((one) => one.accountId === accountId);
    const held = offer?.resets.find((one) => one.id === reset);
    if (!held) {
      return { outcome: "gone", reading: null };
    }
    const cleared = new Set(held.clears.map((one) => one.group));
    view = {
      ...view,
      offers: view.offers.map((one) =>
        one === offer
          ? {
              ...one,
              resets: one.resets
                .map((each) =>
                  each === held ? { ...each, left: each.left - 1 } : each
                )
                .filter((each) => each.left > 0),
            }
          : one
      ),
      readings: view.readings.map((one) =>
        one.accountId === accountId
          ? {
              ...one,
              windows: one.windows.map((window) =>
                cleared.has(window.group) ? { ...window, percent: 0 } : window
              ),
            }
          : one
      ),
    };
    forecast = {
      ...forecast,
      accounts: forecast.accounts.map((one) =>
        one.accountId === accountId
          ? {
              ...one,
              windows: one.windows.map(({ runsOutAt, ...window }) =>
                cleared.has(window.group)
                  ? { ...window, utilization: 0 }
                  : { ...window, ...(runsOutAt ? { runsOutAt } : {}) }
              ),
            }
          : one
      ),
      stops: forecast.stops.filter((one) => one.accountId !== accountId),
    };
    return { outcome: "used", reading: null };
  };

  await standHub({
    http: [
      http.get("*/api/accounts/forecast", () => HttpResponse.json(forecast)),
      http.get("*/api/accounts/providers", () => HttpResponse.json([])),
      http.get("*/api/accounts", () => HttpResponse.json(view)),
      http.post<{ id: string; reset: string }>(
        "*/api/accounts/:id/resets/:reset/use",
        async ({ params }) => {
          await delay(USE_MS);
          return HttpResponse.json<AccountResetUse>(
            params.id === SILENT
              ? { outcome: "unknown", reading: null }
              : used(params.id, params.reset)
          );
        }
      ),
    ],
  });
  // The sessions that run on the accounts, as the sidebar's own states file seeds them.
  seedSidebar();
  const accounts = await import("../stores/accounts.svelte");
  standFleet(kind, {
    accounts,
    board: await import("../stores/board.svelte"),
    forecast: await import("./forecast.svelte"),
    limits: await import("../stores/usage.svelte"),
  });
  accounts.accountsState.accounts = view;
}
