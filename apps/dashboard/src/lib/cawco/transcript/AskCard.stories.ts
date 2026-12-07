/**
 * One ask card, read cold (Component Story Format 3, live components;
 * tsk-676): where it comes from and how long it waited, what waits on it,
 * what changed since he left, the question, the thing itself, the
 * recommendation, the options as actions with what happens next, and a
 * reply of his own. Each request is what the hub parks (hub pending.ts
 * `askEnvelope`: the card's fields, each option's line kept as the shipped
 * app reads it), presented as the hub presents it (core
 * presentPermission). The held pictures are this file's clips
 * (AskShownStandIn), the hub a stand-in (hub-stand-in `hubAs`).
 */
import { waitsOf } from "@cawco/core/ask-card";
import { presentPermission } from "@cawco/core/permission-presentation";
import { hubAs } from "../hub-stand-in";
import AskShownStandIn from "./AskShownStandIn.svelte";
import AskCardLive from "./ask-card-live.svelte";
import beforeLogo from "./block-fixtures/hero-cut-before-logo.mp4?url";
import onLogo from "./block-fixtures/hero-cut-on-logo.mp4?url";

/** Now, as each story reads it: the cards' waits are counted from here. */
const NOW = Date.now();
const MINUTE = 60_000;

/** Where an ask is asked from, as the hub presents it. */
const from = (asker: string, project: string) => ({
  asker,
  project,
  current: () => undefined,
  memory: () => undefined,
  projectName: () => undefined,
});

/** A question as the hub parks it (pending.ts `askEnvelope`). */
const question = (
  id: string,
  input: Record<string, unknown>,
  where: ReturnType<typeof from>,
  waited: number
) => ({
  heard: 0,
  input,
  instanceId: `probe-${id}`,
  presentation: presentPermission("AskUserQuestion", input, where),
  raisedAt: NOW - waited,
  requestId: `ask_${id}`,
  toolName: "AskUserQuestion",
});

/** The landing's hero cut: where its six seconds end. */
const lookInput = {
  blocks: true,
  waits: {
    stopped: "The hero export for the launch page is stopped.",
    goesOn: "The captions keep rendering.",
  },
  since:
    "You asked for a six-second hero that ends on Caw&Co. The logo animation runs to 6.4 s, so a six-second cut either ends on a still logo or before it lands.",
  questions: [
    {
      question: "The logo lands after six seconds: where should the cut end?",
      kind: "look",
      header: "",
      multiSelect: false,
      recommend: {
        option: "End on the logo",
        why: "The page's first frame after the video is the wordmark, so the cut hands over to it.",
        doubt:
          "I haven't seen it on a phone, where the wordmark sits under the fold.",
      },
      options: [
        {
          label: "End on the logo",
          next: "I bring the logo in at 4.2 s so it holds for the last second; the Caw's flight is cut short by 0.8 s.",
          description:
            "I bring the logo in at 4.2 s so it holds for the last second; the Caw's flight is cut short by 0.8 s.",
          shows: {
            video: "/home/me/hero/cut-on-logo.mp4",
            alt: "The six-second cut ending on the Caw&Co wordmark",
          },
        },
        {
          label: "End before the logo",
          next: "The Caw's whole flight plays and the page's own wordmark follows it; the video ends with no logo.",
          description:
            "The Caw's whole flight plays and the page's own wordmark follows it; the video ends with no logo.",
          shows: {
            video: "/home/me/hero/cut-before-logo.mp4",
            alt: "The six-second cut ending on the Caw at its desk, before the wordmark",
          },
        },
      ],
    },
  ],
};

/** A delegate's question its parent passed on to the person: the same card, from the delegate. */
const relayedInput = {
  blocks: true,
  waits: {
    stopped: "Merging the sign-in move is stopped.",
    goesOn: "The other three delegates keep building.",
  },
  since:
    "You asked to move every machine's sign-in to the keychain. Two of the five machines run a Claude Code too old to read it.",
  questions: [
    {
      question:
        "Two machines can't read the keychain yet: what happens to their sign-in?",
      kind: "behaviour",
      header: "",
      multiSelect: false,
      recommend: {
        option: "Keep the file on those two",
        why: "Both update on their own within a week, and nothing breaks meanwhile.",
      },
      options: [
        {
          label: "Keep the file on those two",
          next: "Three machines move now; the two follow once they update, with no sign-in asked again.",
          description:
            "Three machines move now; the two follow once they update, with no sign-in asked again.",
        },
        {
          label: "Update them first",
          next: "I update Claude Code on both before the move; their running sessions restart.",
          description:
            "I update Claude Code on both before the move; their running sessions restart.",
        },
      ],
    },
  ],
};

/**
 * A question stored before 2026-12-07, as its row reads now: what waits in
 * `waiting`, each option's line as `description`, no since, no kind. The
 * hub parks it with what waits read the new way (core `waitsOf`).
 */
const oldRow = {
  blocks: true,
  waiting: "Deleting the /v1 routes and their API docs",
  questions: [
    {
      question: "Keep /v1 working for clients that still call it?",
      header: "Routes",
      multiSelect: false,
      options: [
        {
          label: "Redirect for 90 days",
          description:
            "Old clients keep working; the redirect is removed in March.",
        },
        {
          label: "Remove now",
          description: "Old clients get a 410 from today.",
        },
      ],
    },
  ],
};
const oldInput = { ...oldRow, waits: waitsOf(oldRow) };

/** A permission: the exact command it runs, under where it comes from. */
const commandInput = {
  command:
    "bun scripts/invoices.ts resend --batch 2026-12-06 --ids-from stuck-41.txt --provider stripe",
  description: "Resend the 41 invoices stuck half-sent in last night's batch",
};

const billing = from("Fix invoice resend", "Billing sync");

/** The picture of each clip, as the hub held it, by its option's place. */
const clips = () => ({
  Component: AskShownStandIn,
  props: { files: { "q0-o0": onLogo, "q0-o1": beforeLogo } },
});

export default {
  title: "Asks/One card",
  component: AskCardLive,
  args: {
    request: question(
      "hero-cut",
      lookInput,
      from("Cut the launch hero", "Landing"),
      42 * MINUTE
    ),
    asker: "Cut the launch hero",
    shown: true,
    onanswer: () => null,
    onminimize: () => undefined,
  },
  decorators: [hubAs("connected"), clips],
  parameters: { viewport: "desk" },
};

/** A look question: each cut shown as it plays, the recommendation and its doubt, the options as actions. */
export const LookQuestion = {};

/** A permission: where it comes from, the act in words, and the exact command it runs. */
export const Permission = {
  args: {
    request: {
      heard: 0,
      input: commandInput,
      instanceId: "probe-resend",
      presentation: presentPermission("Bash", commandInput, {
        ...billing,
        stance: "stopped",
      }),
      raisedAt: NOW - 3 * 60 * MINUTE,
      requestId: "probe-resend-permission",
      toolName: "Bash",
    },
    asker: "Fix invoice resend",
  },
};

/** A delegate's question its parent passed on: the same card, from the delegate, with nothing lost on the way. */
export const RelayedFromDelegate = {
  args: {
    request: question(
      "sign-in-move",
      relayedInput,
      from("Move sign-ins to the keychain", "Cawco-Dev"),
      18 * MINUTE
    ),
    asker: "Move sign-ins to the keychain",
  },
};

/** A question stored before the card: what waited, and each option's line, read the new way. */
export const OldStoredQuestion = {
  args: {
    request: question(
      "v1-routes",
      oldInput,
      from("Retire the v1 API", "Billing sync"),
      26 * 60 * MINUTE
    ),
    asker: "Retire the v1 API",
  },
};
