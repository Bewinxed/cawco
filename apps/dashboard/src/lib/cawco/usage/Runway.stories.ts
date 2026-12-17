/**
 * The sidebar's usage meter (Component Story Format 3, live components) at
 * the foot of the real sidebar (runway-live): the next five hours of new
 * sessions, a lane of dots per account, in one row that opens each account.
 * Each story stands on its own fleet of accounts (runway-fleet.ts), written
 * through the stores the meter reads.
 */

import { HttpResponse, http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { type FleetKind, runwayFleet } from "./runway-fleet";
import RunwayLive from "./runway-live.svelte";

/** The stores the meter reads, each story's own copy of them. */
interface Stores {
  accounts: typeof import("../stores/accounts.svelte");
  forecast: typeof import("./forecast.svelte");
  limits: typeof import("../stores/usage.svelte");
}

/** Stands a story on a fleet of accounts, as the hub's reads would bring it. */
function stand(kind: FleetKind, { accounts, forecast, limits }: Stores): void {
  const now = Date.now();
  const fleet = runwayFleet(kind, now);
  accounts.accountsState.accounts = fleet.view;
  limits.adoptUsageLimits(fleet.limits);
  forecast.holdForecast(fleet.forecast, now);
}

export default {
  title: "Sidebar/Usage meter",
  component: RunwayLive,
  args: { opened: false },
  parameters: { crop: { selector: '[data-slot="meter-room"]' } },
  async beforeEach() {
    // The forecast is the story's own: the hub's read of it brings none.
    await standHub({
      http: [
        http.get("*/api/accounts/forecast", () =>
          HttpResponse.json(null, { status: 503 })
        ),
      ],
    });
  },
};

/** Five accounts: one in use, two waiting, one at its limit, and a plan beside them. */
export const Live = {
  async beforeEach() {
    stand("busy", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Pressed: who new sessions start on, and when. */
export const Opened = {
  args: { opened: true },
  async beforeEach() {
    stand("busy", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Pressed with two accounts about level, new sessions going to each in turn. */
export const TakingTurnsOpened = {
  args: { opened: true },
  async beforeEach() {
    stand("level", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Less than an hour left on every account. */
export const NearlyOut = {
  async beforeEach() {
    stand("low", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Pressed with less than an hour left. */
export const NearlyOutOpened = {
  args: { opened: true },
  async beforeEach() {
    stand("low", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Every account is at its limit, so it says when the first is back. */
export const AllAtLimit = {
  async beforeEach() {
    stand("spent", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Pressed with every account at its limit: when each is back. */
export const AllAtLimitOpened = {
  args: { opened: true },
  async beforeEach() {
    stand("spent", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** I have one account. */
export const OneAccount = {
  async beforeEach() {
    stand("one", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Pressed with one account. */
export const OneAccountOpened = {
  args: { opened: true },
  async beforeEach() {
    stand("one", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** One of my two accounts is signed out. */
export const SignedOutOpened = {
  args: { opened: true },
  async beforeEach() {
    stand("signed-out", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** I have no Claude account, only another plan. */
export const PlansOnly = {
  async beforeEach() {
    stand("plans", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** The limits are on their way. */
export const Loading = {
  async beforeEach() {
    // Nothing read yet: each store as the page starts.
    const accounts = await import("../stores/accounts.svelte");
    accounts.accountsState.accounts = null;
  },
};

/** Nothing is signed in yet. */
export const NotSignedIn = {
  args: { opened: true },
  async beforeEach() {
    stand("none", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** The row by itself: point at a lane. */
export const Row = {
  args: { alone: true },
  async beforeEach() {
    stand("busy", {
      accounts: await import("../stores/accounts.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};
