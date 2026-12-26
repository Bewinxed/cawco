/**
 * An agent's sign-in request, grown out of the composer (Component Story
 * Format 3, live components), with who stays signed in.
 */
import { askWords, signInShareWords } from "@cawco/core/words/asks";
import { http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import {
  SIGN_IN_ALONE,
  SIGN_IN_ASK,
  SIGN_IN_NO_PROJECT,
} from "./gate-fixtures";
import ParkedPromptLive from "./parked-prompt-live.svelte";

/** The person's events, as the stage plays them in a story's `play`. */
interface Play {
  userEvent: {
    click: (element: Element) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

/** Longer than the card takes to grow out of the composer. */
const SETTLED_MS = 700;

/** The hub's answer to Take over: taken, but for an agent alone, whose own browser opens the page elsewhere. */
const takeover = http.post(
  "*/api/browsers/:key/takeover",
  async ({ request }) => {
    const { share } = (await request.json()) as { share?: string };
    return share === "agent"
      ? Response.json(
          {
            code: "sign-in-page-moved",
            detail: signInShareWords.pageMoved(
              "https://accounts.google.com",
              "https://www.google.com",
              "agent",
              "project"
            ),
            status: 409,
          },
          {
            headers: { "content-type": "application/problem+json" },
            status: 409,
          }
        )
      : Response.json({ artifactId: null });
  }
);

export default {
  title: "Composer/Sign-in request",
  component: ParkedPromptLive,
  args: { items: [], gate: SIGN_IN_ASK, height: 820 },
  async beforeEach() {
    await standHub({ http: [takeover] });
  },
};

/** An agent asks you to sign in: the whole project stays signed in unless you change it. */
export const SignIn = {};

/** An agent in a chat with no project asks: the other chats with no project on its machine stay signed in unless you change it. */
export const NoProject = { args: { gate: SIGN_IN_NO_PROJECT } };

/** The agent asked to keep it to itself, and says why. */
export const AgentAsksForLess = { args: { gate: SIGN_IN_ALONE } };

/** The page opened elsewhere in the agent's own browser: you're told before you type, and can still change who keeps it. */
export const OpensElsewhere = {
  args: { gate: SIGN_IN_ALONE },
  from: "AgentAsksForLess",
  async play({ userEvent }: Play) {
    await userEvent.wait(SETTLED_MS);
    const press = [...document.querySelectorAll("button")].find((button) =>
      button.textContent?.includes(askWords.takeOver)
    );
    if (!press) {
      throw new Error("Take over was never drawn");
    }
    await userEvent.click(press);
    await userEvent.wait(SETTLED_MS);
  },
};
