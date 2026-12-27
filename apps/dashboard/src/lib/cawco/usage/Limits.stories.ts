/**
 * The Usage page's Limits card (Component Story Format 3, live components),
 * each story on a fleet of accounts shaped as the hub answers them
 * (runway-fleet.ts).
 */
import { HttpResponse, http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import LimitsLive from "./limits-live.svelte";
import { type FleetKind, standFleet } from "./runway-fleet";

const stand = async (kind: FleetKind) =>
  standFleet(kind, {
    accounts: await import("../stores/accounts.svelte"),
    board: await import("../stores/board.svelte"),
    forecast: await import("./forecast.svelte"),
    limits: await import("../stores/usage.svelte"),
  });

export default {
  title: "Usage/Limits",
  component: LimitsLive,
  args: { fleet: "plenty" },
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

/** Every account runs out before its week starts again, while an offer runs. */
export const WeeksRunOut = {
  args: { fleet: "weeks" },
  beforeEach: () => stand("weeks"),
};

/** I have six accounts and a plan, with room on most. */
export const Plenty = {
  args: { fleet: "plenty" },
  beforeEach: () => stand("plenty"),
};

/** Every account is low, one is past its reserve and one hasn't reported. */
export const Crunch = {
  args: { fleet: "crunch" },
  beforeEach: () => stand("crunch"),
};

/** Every account is at a limit. */
export const NothingLeft = {
  args: { fleet: "out" },
  beforeEach: () => stand("out"),
};
