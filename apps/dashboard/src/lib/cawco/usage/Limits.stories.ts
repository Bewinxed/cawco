/**
 * The Usage page's Limits card (Component Story Format 3, live components),
 * on a fleet whose accounts hold unused resets while an offer runs
 * (limits-fixture.ts). A reset used here is answered as the hub answers it.
 */

import { standLimits } from "./limits-fixture";
import LimitsLive from "./limits-live.svelte";

interface Play {
  canvas: {
    getByRole: (role: string, options: { name: RegExp }) => HTMLElement;
  };
  userEvent: {
    click: (element: Element) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

const ON_PERSONAL = /reset on Personal/u;
const ON_CLIENT = /reset on Client/u;
const CONFIRM = /^Use reset$/u;
/** Longer than a use takes to be answered (limits-fixture.ts). */
const ANSWERED_MS = 1800;

const press = async ({ canvas, userEvent }: Play, name: RegExp) => {
  await userEvent.click(canvas.getByRole("button", { name }));
  await userEvent.wait(400);
};

export default {
  title: "Usage/Limits",
  component: LimitsLive,
  beforeEach: () => standLimits("offers"),
};

/** Every account runs out before its week is full again, while an offer runs. */
export const EveryWeekRunsOut = { beforeEach: () => standLimits("all-out") };

/** Some accounts last their week, one is at its limit, and I hold resets. */
export const Resets = {};

/** I pressed Use on Personal's weekly reset. */
export const Asked = {
  from: "Resets",
  play: (play: Play) => press(play, ON_PERSONAL),
};

/** Personal's reset is used, and its week is whole again. */
export const Used = {
  from: "Resets",
  play: async (play: Play) => {
    await press(play, ON_PERSONAL);
    await press(play, CONFIRM);
    await play.userEvent.wait(ANSWERED_MS);
  },
};

/** I used Client's reset and no answer came. */
export const NoAnswer = {
  from: "Resets",
  play: async (play: Play) => {
    await press(play, ON_CLIENT);
    await press(play, CONFIRM);
    await play.userEvent.wait(ANSWERED_MS);
  },
};

/** I have five accounts. */
export const FiveAccounts = { beforeEach: () => standLimits("five") };

/** I have seven accounts. */
export const SevenAccounts = { beforeEach: () => standLimits("seven") };

/** I have ten accounts. */
export const TenAccounts = { beforeEach: () => standLimits("ten") };
