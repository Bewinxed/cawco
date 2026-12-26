/**
 * The picked model row's chips in New Session (ToolChips, `marks`): its
 * effort and its permission mode, each opening its picker on the row's one
 * popover surface. The form on its fleet (new-session-chips-live,
 * fixtures/new-session-fleet.ts), opened from cockpit, each frame on what its
 * presses leave the form showing.
 */
import { presses } from "../hub/story-presses";
import NewSessionChipsLive from "./new-session-chips-live.svelte";

/** The model list's n-th row, from 1, as the list orders them. */
const row = (n: number) =>
  `[data-slot="model"] [data-slot="list"] > :nth-child(${n} of :has([data-pick-row])) [data-pick-row]`;
const EFFORT = "#session-effort";
const MODE = "#session-permission";

export default {
  title: "Spawn/Model row chips",
  component: NewSessionChipsLive,
  args: { scenario: "project", again: 0 },
  parameters: { viewport: 1440, crop: { selector: "[data-form-window]" } },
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
  play: presses(EFFORT),
};

/** The permission mode's picker open. */
export const Mode = { play: presses(MODE) };

/** Sonnet 5.5 picked (the list's fourth row), its effort's picker open. */
export const SonnetEffort = {
  play: presses(row(4), EFFORT),
};

/** pi's GPT-5 picked, its effort's picker open. */
export const PiEffort = {
  play: presses(
    '[data-slot="model"] [role="radio"][aria-label="pi"]',
    row(1),
    EFFORT
  ),
};

/** On a phone: Opus 5.5's effort, its picker open. */
export const OpusEffortPhone = {
  play: presses(EFFORT),
  parameters: {
    viewport: 390,
    crop: { selector: "[data-form-window]" },
  },
};
