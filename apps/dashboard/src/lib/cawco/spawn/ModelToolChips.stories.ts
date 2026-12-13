/**
 * The picked model row's chips in New Session (ToolChips, `marks`): its
 * effort and its permission mode, each opening its picker on the row's one
 * popover surface. The form on its fleet (new-session-presses-live over
 * new-session-chips-live, fixtures/new-session-fleet.ts), opened from
 * cockpit, each frame on what its presses leave the form showing.
 */
import NewSessionPressesLive from "./new-session-presses-live.svelte";

/** The model list's n-th row, from 1, as the list orders them. */
const row = (n: number) =>
  `[data-slot="model"] [data-slot="list"] > :nth-child(${n} of :has([data-pick-row])) [data-pick-row]`;
const EFFORT = "#session-effort";
const MODE = "#session-permission";
/** The row and the popover its chips open. */
const WITH_POPOVER = {
  crop: { selector: ['[data-slot="model"]', "[data-ns-pop]"], pad: 8 },
};

export default {
  title: "Spawn/Model row chips",
  component: NewSessionPressesLive,
  args: { presses: [], again: 0 },
  parameters: { viewport: 1440, crop: { selector: '[data-slot="model"]' } },
  async beforeEach() {
    const fleet = await import("./fixtures/new-session-fleet");
    const { standHub } = await import("../hub/hub-fixture");
    fleet.seedNewSession();
    await standHub(fleet.newSessionHub);
  },
};

/** The picked model's chips: its effort and its permission mode. */
export const Chips = {};

/** Opus 5.5's effort, its picker open. */
export const OpusEffort = {
  args: { presses: [EFFORT] },
  parameters: WITH_POPOVER,
};

/** The permission mode's picker open. */
export const Mode = { args: { presses: [MODE] }, parameters: WITH_POPOVER };

/** Sonnet 5.5 picked (the list's fourth row), its effort's picker open. */
export const SonnetEffort = {
  args: { presses: [row(4), EFFORT] },
  parameters: WITH_POPOVER,
};

/** pi's GPT-5 picked, its effort's picker open. */
export const PiEffort = {
  args: {
    presses: [
      '[data-slot="model"] [role="radio"][aria-label="pi"]',
      row(1),
      EFFORT,
    ],
  },
  parameters: WITH_POPOVER,
};

/** On a phone: Opus 5.5's effort, its picker open. */
export const OpusEffortPhone = {
  args: { presses: [EFFORT] },
  parameters: {
    viewport: 390,
    crop: { selector: '[data-slot="drawer-content"]' },
  },
};
