/**
 * Settings › Browsers (Component Story Format 3, live components): the
 * sign-ins the person gave one agent alone or every project, over the stream
 * relay, and taking one back.
 */
import type { RelayJourneyView } from "@cawco/core/stream-relay";
import { http } from "msw";
import { googleIcon } from "../preview/passkey-fixture";
import {
  CHAMBER,
  GITHUB_LEFT,
  GOOGLE,
  LINEAR,
  NOTION_LEFT,
  PORKBUN,
  takingBack,
} from "./browser-sign-ins-fixtures";
import BrowserSignInsLive from "./browser-sign-ins-live.svelte";

/** The person's events, as the stage plays them in a story's `play`. */
interface Play {
  userEvent: {
    click: (element: Element) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

/** Longer than a question's unfold. */
const SETTLED_MS = 700;

/** The fleet's stream relay before anyone set it up. */
const RELAY: RelayJourneyView = {
  answered: false,
  asks: false,
  candidates: 2,
  done: false,
  machine: null,
  open: false,
  revision: 1,
  steps: [],
  summary: null,
  urls: [],
};
const relay = http.get("*/api/stream-relay", () =>
  Response.json({ domain: null, journey: RELAY })
);

export default {
  title: "Configure/Browsers",
  component: BrowserSignInsLive,
  args: { signIns: [GOOGLE, LINEAR, PORKBUN, CHAMBER] },
  async beforeEach() {
    const { standHub } = await import("#lib/cawco/hub/hub-fixture.js");
    await standHub({ http: [relay, takingBack, googleIcon] });
  },
};

/** Two sign-ins every project has, and two only one agent has; Take back asks first. */
export const Several = {};

/** One was taken back while a machine was away, and one a machine couldn't delete yet. */
export const StillOnAMachine = {
  args: { signIns: [GOOGLE, GITHUB_LEFT, NOTION_LEFT] },
};

/** Every sign-in is its project's own: none is shared further or kept by one agent. */
export const None = { args: { signIns: [] } };

/** Take back pressed on one signed in through an identity provider: what goes, and what the site may still count. */
export const TakingBack = {
  from: "Several",
  async play({ userEvent }: Play) {
    const { sharedSignInWords } = await import("@cawco/core/words/browser");
    await userEvent.wait(SETTLED_MS);
    const press = document.querySelector(
      `[aria-label="${sharedSignInWords.takeBackOf("Linear")}"]`
    );
    if (!press) {
      throw new Error("Linear's Take back was never drawn");
    }
    await userEvent.click(press);
    await userEvent.wait(SETTLED_MS);
  },
};
