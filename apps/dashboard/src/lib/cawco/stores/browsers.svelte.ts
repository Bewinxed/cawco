/**
 * Every machine's browsers as the hub lists them: the `browser_list` frame
 * the socket opens with, then one on each change; the person taking one
 * over; and the sign-ins they shared from one (`kept_sign_ins`), listed and
 * taken back.
 */

import type { BrowserAskFrame } from "@cawco/core/act-asks";
import type {
  KeptSignIn,
  ListedBrowser,
  SignInShare,
} from "@cawco/core/browser";
import { askWords, signInShareWords } from "@cawco/core/words/asks";
import { hub } from "#lib/platform/hub.js";
import { failureWords, hubDone } from "#lib/platform/hub-read.js";
import type { FrameOf } from "../hub/frames";

const browsersState = $state<{
  /**
   * Every machine's browsers as the hub lists them: the `browser_list`
   * frame the socket opens with, then each one on a change; undefined until
   * the first.
   */
  browsers: ListedBrowser[] | undefined;
  /** The sign-ins the person gave one agent alone or every project; undefined until the hub's first word. */
  keptSignIns: KeptSignIn[] | undefined;
}>({
  browsers: undefined,
  keptSignIns: undefined,
});

// A browser changed (a take-over, its state, its page's origin): every view of one follows.
export function takeBrowsers(frame: FrameOf<"browser_list">): void {
  browsersState.browsers = frame.browsers;
}

// The sign-ins the person shared, whole, on each change.
export function takeKeptSignIns(frame: FrameOf<"kept_sign_ins">): void {
  browsersState.keptSignIns = frame.signIns;
}

/** Sign-in `id` taken back from everyone who has it; throws the hub's refusal in its words. */
export async function signAgentsOut(id: string): Promise<void> {
  await hubDone(hub.api["browser-sign-ins"]({ id })["take-back"].post());
}

/** The status a refusal ends on (hub-read.ts), which tells the person nothing where its words say what to press. */
const HTTP_STATUS = / \(\d{3}\)/u;

/**
 * Take over on a browser ask (core `BrowserAskFrame`), from its transcript
 * card or its Needs you row alike: the hub's `/takeover` (browsers.ts)
 * starts the private period for that ask, takes it off every screen and
 * opens the session's panel on its browser. `share`: who the person picked
 * to keep a sign-in; with none (a surface that offers no pick), the hub goes
 * by the agent's ask. Answers null once the hub has
 * it, else the line the refusal reads, the hub's own sentence inside it
 * (WORDS, the error formula).
 */
export async function takeOverBrowser(
  requestId: string,
  browserAsk: BrowserAskFrame,
  share?: SignInShare
): Promise<string | null> {
  try {
    await hubDone(
      hub.api.browsers({ key: browserAsk.key }).takeover.post({
        requestId,
        machineId: browserAsk.machineId,
        ...(share ? { share } : {}),
      })
    );
    return null;
  } catch (error) {
    const why = failureWords(error);
    if (signInShareWords.saysNext(why)) {
      return why.replace(HTTP_STATUS, "");
    }
    return `${askWords.cantTakeOver} ${error instanceof Error ? error.message : String(error)} ${askWords.stillWaiting}`;
  }
}

/** Every machine's browsers as the hub last told them. */
export const browsersStore = {
  /** Every machine's browsers as the hub last told them; undefined until its first frame. */
  get browsers(): ListedBrowser[] | undefined {
    return browsersState.browsers;
  },
  /** The sign-ins the person gave one agent alone or every project; undefined until the hub's first word of them. */
  get keptSignIns(): KeptSignIn[] | undefined {
    return browsersState.keptSignIns;
  },
};

/**
 * How far the browser of a session's agents is while its machine gets what
 * it needs before it first runs, for the call that waits on it: undefined
 * while nothing is on its way. The one its project's agents share, else its
 * machine's: an agent's own is made only beside one that ran.
 */
export const browserOnItsWay = (
  session: { machineId: string; projectId?: string | null } | null
): ListedBrowser["progress"] => {
  if (!session) {
    return;
  }
  const { machineId, projectId } = session;
  const key = projectId ? `project:${projectId}` : `machine:${machineId}`;
  return browsersState.browsers?.find(
    (one) => one.key === key && one.machineId === machineId
  )?.progress;
};
