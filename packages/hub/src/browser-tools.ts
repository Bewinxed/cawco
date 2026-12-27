/**
 * `browser_ask` (Projects spec §5.11, "A browser ask"): a session asks the
 * person to take over its project's browser for a step only they may do.
 * The ask is a row of the hub's asks (asks.ts, kind `browser`), carrying
 * the browser, the reason and the origin ({@link BrowserAskFrame}), so it
 * lands in Needs you, the transcript and the phone as every ask does. The
 * call answers as it asks, and the ask's answer reaches the session as a
 * message that wakes it; it stays through the session's process ending and
 * a restart of the hub.
 *
 * Before it is put, the ask is pinned to the page the agent has open on the
 * origin it named, the one it drove last (agent shield.ts `askedPage`):
 * a take-over brings that page to the front and no other. An agent with no
 * page open there is refused, in words naming what to do, and the person
 * never hears of it.
 *
 * An ask for a sign-in (`sign_in`) names who the agent would have keep it
 * (core `SignInShare`), and its card offers the person that choice; their
 * pick stands. Every other ask shows none: a payment, a CAPTCHA, a code or a
 * consent leaves nothing to keep.
 *
 * Take over (browsers.ts `/takeover`) takes the ask off every screen as
 * answered, and the private period starts. What keeps the agent out of the
 * browser through it is the browser's gate on its machine, closed from the
 * take-over to the hand-back whatever the session does meanwhile (agent
 * shield.ts), a restart of the agent or the hub included. The hand-back
 * tells the session the page's origin and nothing else of the page; the
 * machine keeps the ask's id with the take-over, so one that ended while
 * the hub was away is told as the machine comes back. Decline tells it the
 * person's words. A session has one browser ask at a time; one whose
 * session ends for good before the person took it is withdrawn.
 */

import type { BrowserAskFrame } from "@cawco/core/act-asks";
import type { AskedBrowser, AskRecord } from "@cawco/core/asks";
import type {
  BrowserKey,
  SharedBrowserKey,
  SignInHandedBack,
  SignInShare,
} from "@cawco/core/browser";
import type { InstanceRow } from "@cawco/core/protocol";
import { browserAskWords } from "@cawco/core/words/browser";
import { z } from "zod";
import type { Asks } from "./asks";
import type { answered } from "./browser-answered";
import { defineTool, sentence } from "./mcp-tool";
import type { ProblemsOf } from "./refusal";

/** The session tools browsers give, by name: what a call is routed by (delegation-mcp.ts). */
export const BROWSER_TOOLS: ReadonlySet<string> = new Set(["browser_ask"]);

/** Whether `value` is an origin alone: a scheme, a host and perhaps a port, no path, query or fragment. */
const isOrigin = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.origin === value
    );
  } catch {
    return false;
  }
};

const DESCRIPTION =
  "Hands your browser to the person for what only they may do (a sign-in, a one-time code, a CAPTCHA, a payment, a consent), with nothing they type or see reaching you; the answer arrives later as a message while you carry on. " +
  "Use it when your work reaches such a step, with that page open.";

/** How browser asks reach the rest of the hub. */
export interface BrowserAsksDeps {
  /** The hub's asks (asks.ts), which keep each one and tell its answer. */
  readonly asks: Pick<
    Asks,
    "act" | "acted" | "oneAtATime" | "outcome" | "standing"
  >;
  /**
   * The browser the session shares, the one it uses and its artifact in the session's panel
   * (browsers.ts): its project's on its machine, else its machine's. Throws
   * the sentence when the session has no browser to ask about.
   */
  readonly browserFor: (actor: InstanceRow) => {
    artifactId: string;
    key: SharedBrowserKey;
    machineId: string;
    uses: BrowserKey;
  };
  /**
   * The person handed back the browser session `instanceId`'s ask had them
   * take over (delegate-waits.ts tells its parent).
   */
  readonly handedBack: (
    instanceId: string,
    requestId: string,
    ask: BrowserAskFrame,
    origin: string | null
  ) => void;
  /**
   * The page of browser `key` on `machineId` that `actor` has open on
   * `origin` (core `BROWSER_PAGE`, agent shield.ts `askedPage`): the ask is
   * pinned to it. Its machine's refusal, the sentence the agent reads, when
   * the browser has none to give.
   */
  readonly pageOf: (
    actor: InstanceRow,
    key: BrowserKey,
    machineId: string,
    origin: string
  ) => Promise<string | ProblemsOf<ReturnType<typeof answered<string>>>>;
}

/** The browser asks of `asks`, each with what it asks. */
const takeOvers = (
  asks: readonly AskRecord[]
): { ask: AskRecord; asked: AskedBrowser }[] =>
  asks.flatMap((ask) =>
    ask.asked.kind === "browser" ? [{ ask, asked: ask.asked }] : []
  );

/** The browser the person holds for a taken ask: the one it was taken over in, else the one its page was open in. */
const heldFor = ({ browser, pinned, taken }: AskedBrowser): BrowserKey =>
  taken?.key ?? pinned ?? browser.key;

export const createBrowserAsks = (deps: BrowserAsksDeps) => {
  const asks = {
    /** Puts `actor`'s browser ask to the person, and answers the words the call says; the browser's problem when it has no page to pin it to. */
    async ask(
      actor: InstanceRow,
      input: {
        origin: string;
        reason: string;
        sign_in?: { who: SignInShare; why?: string };
        site: string;
      },
      toolUseId?: string
    ): Promise<string | ProblemsOf<ReturnType<BrowserAsksDeps["pageOf"]>>> {
      deps.asks.oneAtATime(actor, "browser");
      const { key, machineId, artifactId, uses } = deps.browserFor(actor);
      // Pinned before the person hears of it: an ask about a page the agent
      // has not open would hand them some other tab.
      const targetId = await deps.pageOf(actor, uses, machineId, input.origin);
      if (typeof targetId !== "string") {
        return targetId;
      }
      const { origin, reason, sign_in: signIn, site } = input;
      return deps.asks.act(
        actor,
        {
          kind: "browser",
          browser: {
            artifactId,
            key,
            machineId,
            origin,
            reason,
            site,
            ...(signIn
              ? {
                  share: {
                    share: signIn.who,
                    ...(signIn.why ? { why: signIn.why } : {}),
                  },
                }
              : {}),
          },
          targetId,
          ...(uses === key ? {} : { pinned: uses }),
        },
        toolUseId
      );
    },

    /** The ask `requestId` and the page it is pinned to, while the person has yet to hand back (taken or not). */
    get(requestId: string):
      | (BrowserAskFrame & {
          instanceId: string;
          /** Who the person picked to keep a sign-in, once they took it. */
          keeper?: SignInShare;
          pinned?: BrowserKey;
          targetId: string;
        })
      | undefined {
      const found = takeOvers(deps.asks.standing("browser")).find(
        ({ ask }) => ask.id === requestId
      );
      return (
        found && {
          ...found.asked.browser,
          instanceId: found.ask.instanceId,
          ...(found.asked.taken?.share
            ? { keeper: found.asked.taken.share }
            : {}),
          ...(found.asked.pinned ? { pinned: found.asked.pinned } : {}),
          targetId: found.asked.targetId,
        }
      );
    },

    /** The person took ask `requestId`, holding `taken` for it: off every screen, its session told as they hand back. */
    taken(requestId: string, taken: AskedBrowser["taken"]): void {
      deps.asks.acted(requestId, taken);
    },

    /**
     * The browsers of `machineId` a person took over for an ask whose
     * session is yet to be told of the hand-back.
     */
    takenOn(machineId: string): BrowserKey[] {
      return takeOvers(deps.asks.standing("browser")).flatMap(
        ({ ask, asked }) =>
          ask.state === "answered" && asked.browser.machineId === machineId
            ? [heldFor(asked)]
            : []
      );
    },

    /**
     * The browser of `key` on `machineId` was handed back, and its agents
     * can use it: each session
     * whose ask had it taken over is told, with the page's origin alone.
     * With `requestId`, that ask's session whatever browser it named, its
     * take-over heard of here for the first time included. `stopped`: the
     * browser no longer runs, and its page went with it. `signIn`: what came
     * of a sign-in; `notCarried`, why one for every project did not reach
     * the session's own browser. `unwatched`: its machine took it back.
     */
    handedBack(
      machineId: string,
      key: BrowserKey,
      {
        notCarried,
        origin,
        requestId,
        signIn,
        stopped,
        unwatched,
      }: {
        notCarried?: string;
        origin: string | null;
        requestId?: string;
        signIn?: SignInHandedBack;
        stopped: boolean;
        unwatched: boolean;
      }
    ): void {
      const said = (): string => {
        if (stopped) {
          return browserAskWords.handedBackStopped;
        }
        if (notCarried) {
          return browserAskWords.notCarried(notCarried);
        }
        return signIn
          ? browserAskWords.signedIn(signIn, unwatched)
          : browserAskWords.handedBack(origin, unwatched);
      };
      for (const { ask, asked } of takeOvers(deps.asks.standing("browser"))) {
        const { browser } = asked;
        const its =
          ask.id === requestId ||
          (ask.state === "answered" &&
            heldFor(asked) === key &&
            browser.machineId === machineId);
        if (!its) {
          continue;
        }
        if (ask.state === "open") {
          deps.asks.acted(ask.id);
        }
        if (deps.asks.outcome(ask.id, { said: said() })) {
          deps.handedBack(ask.instanceId, ask.id, browser, origin);
        }
      }
    },

    /** `browser_ask`, bound to the calling session (none for a listing). */
    tools(actor: InstanceRow | undefined, toolUseId?: string) {
      return [
        BROWSER_ASK_DEFINITION.run(async (input) => {
          if (!actor) {
            throw new Error("Discovery cannot execute tools");
          }
          return await asks.ask(actor, input, toolUseId);
        }),
      ];
    },
  };
  return asks;
};

export type BrowserAsks = ReturnType<typeof createBrowserAsks>;

const BROWSER_ASK_DEFINITION = defineTool(
  "browser_ask",
  DESCRIPTION,
  {
    reason: z
      .string()
      .trim()
      .min(1)
      .describe(
        'One sentence for a person who comes from other work and has not followed yours: what to do, and what it lets you finish for them, e.g. "Sign in so I can publish the 0.1.18 release you asked for."'
      ),
    site: z
      .string()
      .trim()
      .min(1)
      .describe(
        'What the site is, in a few words that follow "Sign in to": its name, and what it is for when they may not know it, e.g. "GitHub" or "Porkbun, the domain registrar".'
      ),
    origin: z
      .string()
      .trim()
      .refine(isOrigin, {
        message:
          "origin is the page's origin alone, scheme and host (and port): https://github.com, never a path or query.",
      })
      .describe("The page's origin, e.g. https://github.com."),
    sign_in: z
      .object({
        who: z
          .enum(["agent", "project", "everyone"])
          .describe(
            "agent: you alone, until this chat ends. project: every agent of your project here, or, in a chat with no project, every such chat on this machine. everyone: every project's agents."
          ),
        why: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            'Why it should not be project, in one sentence to the person, e.g. "I only need your calendar once."'
          ),
      })
      .optional()
      .describe(
        "When the step is a sign-in: who should be able to use it after. project unless the work gives a reason for less or more; the person picks."
      ),
  },
  sentence
);

/** The tools as a listing reads them, before any session's handlers are bound. */
export const BROWSER_DEFINITIONS = [BROWSER_ASK_DEFINITION.listed()];
