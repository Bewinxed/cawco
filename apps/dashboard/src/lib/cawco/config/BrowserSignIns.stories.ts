/**
 * Settings › Browsers (Component Story Format 3, live components): the
 * sites the person signed in to for their agents, over the stream relay, and
 * signing the agents out of one.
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
  STRIPE,
  signingOut,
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
  args: { signIns: [GOOGLE, STRIPE, LINEAR, PORKBUN, CHAMBER] },
  async beforeEach() {
    const { standHub } = await import("#lib/cawco/hub/hub-fixture.js");
    await standHub({ http: [relay, signingOut, googleIcon] });
  },
};

/** Sites every project is signed in to, one of a single project, and two of one agent each; Sign out asks first. */
export const Several = {};

/** Signed out of one while a machine was offline, and of one a machine couldn't sign out of yet. */
export const StillOnAMachine = {
  args: { signIns: [GOOGLE, GITHUB_LEFT, NOTION_LEFT] },
};

/** You signed in to nothing for an agent yet. */
export const None = { args: { signIns: [] } };

/** Sign out pressed on a site signed in to through another: both go. */
export const SigningOut = {
  from: "Several",
  async play({ userEvent }: Play) {
    const { agentSignInWords } = await import("@cawco/core/words/browser");
    await userEvent.wait(SETTLED_MS);
    const press = document.querySelector(
      `[aria-label="${agentSignInWords.signOutOf("Linear")}"]`
    );
    if (!press) {
      throw new Error("Linear's Sign out was never drawn");
    }
    await userEvent.click(press);
    await userEvent.wait(SETTLED_MS);
  },
};
