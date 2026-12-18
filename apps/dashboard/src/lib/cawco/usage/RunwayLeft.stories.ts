/**
 * The sidebar's usage meter as what each account has left, in its two
 * directions (Component Story Format 3, live components): `look`
 * "bars", one for each account and plan, and "tank", one for them all. Each
 * story stands on a fleet of accounts (runway-fleet.ts) whose spans are the
 * hub's own walk over its readings, at the foot of the real sidebar
 * (runway-live). The fleet is an arg, which the graph sets on the drawing
 * as the person steps between stories; each story's `beforeEach` gives it
 * stores of its own where all are drawn at once.
 */
import { HttpResponse, http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { standFleet } from "./runway-fleet";
import RunwayLive from "./runway-live.svelte";

export default {
  title: "Sidebar/Usage meter as what is left",
  component: RunwayLive,
  args: { fleet: "plenty", look: "bars", pointed: false },
  parameters: { crop: { selector: '[data-slot="meter-foot"]' } },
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

/** Six accounts, plenty of room: press the meter for each account. */
export const Plenty = {
  // The whole sidebar, with the room its list opens in.
  parameters: { crop: { selector: '[data-slot="meter-room"]' } },
  args: { fleet: "plenty" },
  async beforeEach() {
    standFleet("plenty", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Every account is low, and work stops in about 2 hours. */
export const Crunch = {
  args: { fleet: "crunch" },
  async beforeEach() {
    standFleet("crunch", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** I'm pointing at one account. */
export const AccountPointed = {
  args: { fleet: "crunch", pointed: true },
  async beforeEach() {
    standFleet("crunch", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** I pressed the meter while every account is low. */
export const CrunchOpened = {
  // The whole sidebar, with the room its list opens in.
  parameters: { crop: { selector: '[data-slot="meter-room"]' } },
  args: { fleet: "crunch", opened: true },
  async beforeEach() {
    standFleet("crunch", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** Nothing can start now: the first account is back in 1h 10m. */
export const NothingLeft = {
  args: { fleet: "out" },
  async beforeEach() {
    standFleet("out", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** I have one account. */
export const OneAccount = {
  args: { fleet: "alone" },
  async beforeEach() {
    standFleet("alone", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};

/** I have ten accounts. */
export const TenAccounts = {
  args: { fleet: "ten" },
  async beforeEach() {
    standFleet("ten", {
      accounts: await import("../stores/accounts.svelte"),
      board: await import("../stores/board.svelte"),
      forecast: await import("./forecast.svelte"),
      limits: await import("../stores/usage.svelte"),
    });
  },
};
