/**
 * The Settings view's presses, read one story each: the live story's page and
 * records without the shell round it (settings-page-frame.svelte), each story
 * making one press the person makes there and drawing the answer.
 */

import { bringIntoView } from "@cawco/core/bring-into-view";
import { settingsViewWords as words } from "@cawco/core/words/settings-view";
import { shellFrame } from "./fixtures/shell-seed";
import SettingsPageFrame from "./settings-page-frame.svelte";

export default {
  ...shellFrame,
  title: "Project settings, pressed",
  component: SettingsPageFrame,
  args: { situation: "At rest" },
};

interface Play {
  canvas: {
    getByRole: (role: string, options: { name: string | RegExp }) => Element;
  };
  update: (args: Record<string, unknown>) => Promise<void>;
  userEvent: {
    click: (element: Element) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

/** Longer than a popover takes to open and a pick's pill to glide. */
const SETTLED_MS = 500;
/** Longer than the mock hub takes to answer (settings-page-live `ANSWER_MS`). */
const ANSWERED_MS = 1200;

const press =
  (role: string, name: string | RegExp, wait = SETTLED_MS) =>
  async ({ canvas, userEvent }: Play): Promise<void> => {
    await userEvent.wait(SETTLED_MS);
    const pressed = canvas.getByRole(role, { name });
    // Scrolled to first, as the person does: its answer comes under it.
    bringIntoView(pressed, { at: "third" });
    await userEvent.click(pressed);
    await userEvent.wait(wait);
  };

/** Lantern web as it stands, before anything is pressed. */
export const AtRest = {};

/** I pressed GitHub Issues: its setup opens under the tiles. */
export const GitHubPressed = {
  from: "AtRest",
  play: press("radio", new RegExp(words.tasks.homes.github.name, "u")),
};

/** I pressed Add folder: the row becomes the form to add one. */
export const AddingAFolder = {
  from: "AtRest",
  play: press("button", words.places.addPlace),
};

/** I opened the account picker: each account with the room it has left. */
export const AccountPickerOpen = {
  from: "AtRest",
  play: async ({ userEvent }: Play): Promise<void> => {
    await userEvent.wait(SETTLED_MS);
    // Its trigger by its id: Caw's seat on the project's bar names an account too.
    const trigger = document.getElementById("work-path-account");
    if (!trigger) {
      throw new Error("the account picker was never drawn");
    }
    await userEvent.click(trigger);
    await userEvent.wait(SETTLED_MS);
  },
};

/** I asked for agents to go to another account at the limit, and the server took it. */
export const MovesAtLimit = {
  from: "AtRest",
  play: press(
    "radio",
    new RegExp(words.account.atLimitMove.name, "u"),
    ANSWERED_MS
  ),
};

/** I picked a separate branch for the code, and the server refused it: the pick went back, with why. */
export const LandingRefused = {
  from: "AtRest",
  args: { answer: "refuses it" },
  play: async (on: Play): Promise<void> => {
    // The press is made on the story it starts from, whose hub takes it.
    await on.update({ answer: "refuses it" });
    await press(
      "radio",
      new RegExp(words.lands.options.branch.name, "u"),
      ANSWERED_MS
    )(on);
  },
};
