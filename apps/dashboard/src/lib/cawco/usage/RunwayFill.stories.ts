/**
 * The sidebar's usage bars at its real width (Component Story Format 3, live
 * components): four dots wide, side by side, each with its account's tag
 * under it, at the foot of the real sidebar (runway-live) with 7, 3 and 10.
 */
import { HttpResponse, http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { type FleetKind, standFleet } from "./runway-fleet";
import RunwayLive from "./runway-live.svelte";

const stand = async (kind: FleetKind) =>
  standFleet(kind, {
    accounts: await import("../stores/accounts.svelte"),
    board: await import("../stores/board.svelte"),
    forecast: await import("./forecast.svelte"),
    limits: await import("../stores/usage.svelte"),
  });

export default {
  title: "Sidebar/Usage bars",
  component: RunwayLive,
  args: { fleet: "plenty" },
  parameters: {
    crop: { selector: '[data-slot="meter-foot"]' },
    viewport: 1440,
  },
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

/** I have seven accounts and plans, and sessions run on three of them. */
export const Seven = {
  args: { fleet: "plenty" },
  beforeEach: () => stand("plenty"),
};

/** I have three accounts and plans, and sessions run on all of them. */
export const Three = {
  args: { fleet: "three" },
  beforeEach: () => stand("three"),
};

/** I have ten accounts, and sessions run on two of them. */
export const Ten = {
  args: { fleet: "ten" },
  beforeEach: () => stand("ten"),
};
