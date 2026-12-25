/**
 * What Needs you holds while a build waits on the owner, shaped as
 * home-state gathers it: four conversations with what waits in each (a
 * delegate's question and its decision page of two open cards under the
 * build's conversation; a question on a pin; a design graph's pick; a
 * permission), a machine that stopped answering, and a task in review.
 * The states of tsk-521 (ConversationAsks) draw Caw's panel and the
 * conversations on it.
 */

import { decisionOption } from "@cawco/core/decisions";
import type { ParkedCard, ParkedItem } from "@cawco/core/parked";
import { presentPermission } from "@cawco/core/permission-presentation";
import { contactWords } from "@cawco/core/words/contact";
import { markHue } from "../mark";
import { TWO_DIRECTIONS } from "../transcript/parked-fixtures";
import {
  type ArtifactItem,
  type AskItem,
  type ConversationItem,
  type NeedsEntry,
  type ProjectMarking,
  type WaitingItem,
  waitingIn,
} from "./home-state.svelte";

const CWD = "/home/you/cockpit";
const PROJECT: ProjectMarking = { name: "Cawco-Dev", hue: markHue(CWD) };
const BUILD_BOX = { name: "build-box", os: "linux-x64" };
const MACBOOK = { name: "studio-mac", os: "darwin-arm64" };

const ago = (minutes: number) => Date.now() - minutes * 60_000;

/** Where an ask is asked from, as the hub presents it. */
const context = (asker: string) => ({
  asker,
  project: PROJECT.name,
  current: () => undefined,
  memory: () => undefined,
  projectName: () => undefined,
});

const question = (over: {
  key: string;
  title: string;
  machine: { name: string; os: string };
  minutes: number;
  input: Record<string, unknown>;
}): AskItem => {
  const raisedAt = ago(over.minutes);
  const presentation = presentPermission(
    "AskUserQuestion",
    over.input,
    context(over.title)
  );
  return {
    kind: "ask",
    key: over.key,
    instanceId: `s-${over.key}`,
    cwd: CWD,
    origin: null,
    machineId: over.machine.name,
    machine: over.machine,
    title: over.title,
    place: `${PROJECT.name} on ${over.machine.name}`,
    project: PROJECT,
    isQuestion: true,
    ask: presentation.summary,
    raisedAt,
    request: {
      heard: 0,
      input: over.input,
      instanceId: `s-${over.key}`,
      presentation,
      raisedAt,
      requestId: `r-${over.key}`,
      toolName: "AskUserQuestion",
    },
    stale: false,
  };
};

/** The harness's sign-in, asked by the session building it. */
const ACCOUNT_QUESTION = question({
  key: "ask-account",
  title: "Antigravity harness: sign-in route",
  machine: BUILD_BOX,
  minutes: 4,
  input: {
    blocks: true,
    waiting: "the sign-in step of the build",
    task: "tsk-340",
    questions: [
      {
        question:
          "Which Google account should the Antigravity harness sign in with on build-box?",
        header: "Account",
        multiSelect: false,
        options: [
          {
            label: "builds@harbourline.studio",
            description: "Its use counts against your own quota.",
          },
          {
            label: "A new workspace account",
            description:
              "Keeps the harness off your quota. An admin has to create it before the build goes on.",
          },
          {
            label: "Hold until the account risk is clear",
            description: "",
          },
        ],
      },
    ],
  },
});

/** The page of the same build: how its sessions are billed. */
const BILLING_PAGE: ArtifactItem = {
  kind: "artifact",
  key: "artifact:antigravity-billing",
  artifactId: "antigravity-billing",
  artifactKind: "page",
  artifactTitle: "Antigravity billing",
  cwd: CWD,
  href: "/s/s-ask-account?artifact=antigravity-billing",
  instanceId: "s-ask-account",
  machine: BUILD_BOX,
  machineId: BUILD_BOX.name,
  ownSend: true,
  projectId: null,
  pending: [{ kind: "answers", asked: 3, answered: 1 }],
  place: `${PROJECT.name} on ${BUILD_BOX.name}`,
  project: PROJECT,
  raisedAt: ago(18),
  stale: false,
  stop: { card: "quota" },
  title: "Pick how Antigravity sessions are billed",
  unsent: 0,
};

const card = (
  id: string,
  over: Omit<ParkedCard["card"], "id" | "after" | "mockup" | "section">
): ParkedCard => ({
  kind: "card",
  pick: "quick",
  shared: [],
  shows: {},
  key: `card:${id}`,
  artifact: {
    id: BILLING_PAGE.artifactId,
    name: "antigravity-billing",
    title: BILLING_PAGE.artifactTitle,
  },
  askedAt: new Date(ago(18)).toISOString(),
  askedBy: BILLING_PAGE.instanceId,
  state: "open",
  dismissed: null,
  words: null,
  answer: null,
  card: { id, after: [], mockup: null, section: null, ...over },
});

/** The page's two cards still open; its third is picked. */
const BILLING_CARDS: ParkedCard[] = [
  card("quota", {
    question: "Which quota do Antigravity sessions draw from?",
    why: "Each machine already carries its own sign-in, so nothing new is asked of you.",
    kind: "behaviour",
    multiple: false,
    options: [
      {
        id: "machine",
        keycap: 1,
        label: "The machine's own sign-in",
        next: "Each machine pays for the sessions it runs. A machine with no sign-in can't run one.",
        recommended: true,
      },
      {
        id: "project",
        keycap: 2,
        label: "One account per project",
        next: "A project's sessions draw from one account wherever they run. You pick an account for each project once.",
        recommended: false,
      },
    ].map(decisionOption),
  }),
  card("out-of-quota", {
    question: "When the quota runs out mid-turn, what happens?",
    why: "A turn that moves accounts on its own spends where you didn't choose.",
    kind: "behaviour",
    multiple: false,
    options: [
      {
        id: "pause",
        keycap: 1,
        label: "Pause and ask you",
        next: "The turn stops where it is and waits here. Work stands still until you answer.",
        recommended: true,
      },
      {
        id: "next",
        keycap: 2,
        label: "Move to the next account",
        next: "The turn goes on with your next signed-in account. Spend lands on an account you didn't pick for it.",
        recommended: false,
      },
    ].map(decisionOption),
  }),
];

/** A question standing on pin 3 of the routines page. */
export const PIN_QUESTION = question({
  key: "ask-routine-failures",
  title: "Routines shape",
  machine: MACBOOK,
  minutes: 26,
  input: {
    blocks: true,
    waiting: "the routine form's failure rule",
    pin: { artifact: "routines-shape", id: "p-3", number: 3 },
    questions: [
      {
        question:
          "A routine that failed twice in a row: does it keep running on its schedule?",
        header: "Failures",
        multiSelect: false,
        options: [
          {
            label: "Stop it until you look",
            description: "It waits here with both runs' logs.",
          },
          {
            label: "Keep running on schedule",
            description: "Each failure lands in Notices; nothing waits on you.",
          },
        ],
      },
    ],
  },
});

const permitInput = {
  command: "bun run check",
  description: "Run the repo's checks before finishing",
};
const permitAt = ago(41);

/** A permission, answered on its row as today. */
const CHECK_PERMISSION: AskItem = {
  kind: "ask",
  key: "ask-check",
  instanceId: "s-ask-check",
  cwd: CWD,
  origin: null,
  machineId: BUILD_BOX.name,
  machine: BUILD_BOX,
  title: "Fix the tray chip overflow",
  place: `${PROJECT.name} on ${BUILD_BOX.name}`,
  project: PROJECT,
  isQuestion: false,
  ask: "Run bun run check",
  raisedAt: permitAt,
  request: {
    heard: 0,
    input: permitInput,
    instanceId: "s-ask-check",
    presentation: presentPermission(
      "Bash",
      permitInput,
      context("Fix the tray chip overflow")
    ),
    raisedAt: permitAt,
    requestId: "r-ask-check",
    toolName: "Bash",
  },
  stale: false,
};

/** A design graph of the dark pass: which grey hovered rows take at night. */
const HOVER_GRAPH: ArtifactItem = {
  kind: "artifact",
  key: `artifact:${TWO_DIRECTIONS.artifact.id}`,
  artifactId: TWO_DIRECTIONS.artifact.id,
  artifactKind: "component",
  artifactTitle: TWO_DIRECTIONS.artifact.title,
  cwd: CWD,
  href: `/s/s-dark-pass?artifact=${TWO_DIRECTIONS.artifact.id}`,
  instanceId: "s-dark-pass",
  machine: BUILD_BOX,
  machineId: BUILD_BOX.name,
  ownSend: false,
  projectId: null,
  pending: [{ kind: "answers", asked: 1, answered: 0 }],
  place: `${PROJECT.name} on ${BUILD_BOX.name}`,
  project: PROJECT,
  raisedAt: ago(33),
  stale: false,
  stop: { top: true },
  title: "Pick the grey hovered rows take at night",
  unsent: 0,
};

/** The session each artifact waits on him for, by its title: who asks, on its card in his conversation. */
export const ASKERS: Record<string, string> = {
  [BILLING_PAGE.artifactId]: "Antigravity harness: sign-in route",
  [HOVER_GRAPH.artifactId]: "Dark pass",
};

/** Each artifact's open picks, by its id, as its row answers them. */
export const PICKS: Record<string, ParkedItem[]> = {
  [BILLING_PAGE.artifactId]: BILLING_CARDS,
  [HOVER_GRAPH.artifactId]: [
    { ...TWO_DIRECTIONS, askedBy: HOVER_GRAPH.instanceId },
  ],
};

/** A conversation and what waits on him in it, newest first. */
const conversation = (
  instanceId: string,
  title: string,
  newest: WaitingItem,
  ...rest: WaitingItem[]
): ConversationItem => {
  const items = [newest, ...rest];
  return {
    kind: "conversation",
    key: `conversation:${instanceId}`,
    instanceId,
    title,
    cwd: CWD,
    machineId: newest.machineId,
    project: PROJECT,
    items,
    raisedAt: newest.raisedAt ?? 0,
    stale: false,
    waiting: waitingIn(items),
  };
};

/** The build's conversation: its delegate's question and decision page. */
const ANTIGRAVITY = conversation(
  "s-antigravity",
  "Route Antigravity sign-ins through the hub",
  ACCOUNT_QUESTION,
  BILLING_PAGE
);

/** Each conversation's own words, by its session: what the chat shows above its composer. */
export const CHATS: Record<string, { agent: string; you: string }> = {
  "s-antigravity": {
    you: "Route the Antigravity sign-ins through the hub, and tell me what you need.",
    agent:
      "The harness's sign-in step waits on two things from you: which account it signs in with, and how its sessions are billed.",
  },
  "s-ask-routine-failures": {
    you: "Shape the routine form: what happens when a run fails?",
    agent:
      "I left a question on pin 3 of the routines page: whether a routine that failed twice keeps running.",
  },
  "s-dark-pass": {
    you: "Do a dark pass over the board's rows.",
    agent: "Two greys for hovered rows at night are on the graph to pick from.",
  },
  "s-ask-check": {
    you: "The tray chip overflows at narrow widths. Fix it.",
    agent: "Fixed. I want to run the repo's checks before I finish.",
  },
};

/** Needs you, newest first. */
export const NEEDS: NeedsEntry[] = [
  ANTIGRAVITY,
  {
    kind: "machine",
    key: "machine:studio-mac",
    name: MACBOOK.name,
    hub: false,
    minutes: 10,
    title: contactWords.lostTitle(MACBOOK.name, false),
    place: contactWords.lostMeta,
    raisedAt: ago(8),
  },
  conversation("s-ask-routine-failures", "Routines shape", PIN_QUESTION),
  conversation("s-dark-pass", "Dark pass", HOVER_GRAPH),
  conversation("s-ask-check", "Fix the tray chip overflow", CHECK_PERMISSION),
  {
    kind: "task",
    key: "task:tsk-519",
    href: "/p/cawco-dev/tasks/tsk-519",
    place: PROJECT.name,
    project: PROJECT,
    raisedAt: ago(130),
    reason: "review",
    stage: "Review",
    taskId: "tsk-519",
    title: "Group Needs you by stopped work",
  },
];
