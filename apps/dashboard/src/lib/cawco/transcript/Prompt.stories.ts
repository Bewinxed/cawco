/**
 * The ask in the composer's grown shape (Component Story Format 3, live
 * components): a permission Caw parks, as the hub presents it (core
 * presentPermission), its parts up (`shown`). The hub is a stand-in each
 * story names (hub-stand-in `hubAs`): live, the card as the person answers
 * it, its buttons enabled; reconnecting, its buttons held and its wait line
 * said. The meta's args are every story's; a story's own are what it
 * changes.
 */
import { presentPermission } from "@cawco/core/permission-presentation";
import { hubAs } from "../fixtures/hub-stand-in";
import Prompt from "./Prompt.svelte";
import {
  NEW_SET_REQUEST,
  TRIM_REQUEST,
  TYPE_SET_REQUEST,
} from "./set-change-fixture";

const input = {
  command: "bun run --cwd apps/dashboard build",
  description: "Build the dashboard to check the new panel compiles",
};

/** Where Caw asks from, as the hub presents it. */
const context = {
  asker: "Caw",
  project: "cockpit",
  current: () => undefined,
  memory: () => undefined,
  projectName: () => undefined,
};

/** The ask as the client holds it parked (its PendingPermission). */
const request = {
  heard: 0,
  input,
  instanceId: "probe-instance",
  presentation: presentPermission("Bash", input, context),
  requestId: "probe-request",
  toolName: "Bash",
};

/**
 * A new project's first question, as project-setup opens one whose first
 * words leave the aim open: a CawCo `ask` with no options that blocks.
 */
const openInput = {
  blocks: true,
  questions: [
    {
      question:
        "What should Harbourline Bakery's order tracker do first: take wholesale orders from the four cafés, or plan the overnight bake from them?",
      header: "Aim",
      options: [],
      multiSelect: false,
    },
  ],
};

const openRequest = {
  heard: 0,
  input: openInput,
  instanceId: "probe-instance",
  presentation: presentPermission("AskUserQuestion", openInput, context),
  requestId: "probe-open-question",
  toolName: "AskUserQuestion",
};

/**
 * A session's two questions in one ask, as Claude Code asks them: one pick
 * from options with a line each, then several picks.
 */
const choiceInput = {
  questions: [
    {
      question:
        "Where should the release checklist live: beside the board, or as a section on it?",
      header: "Place",
      options: [
        {
          label: "Separate page (Recommended)",
          description:
            "Its own page next to the board. The board stays fast, and you judge the checklist on its own.",
        },
        {
          label: "Section on the board",
          description:
            "One more section on the board. Everything is in one place, but the board, already slow to load, gets heavier.",
        },
      ],
      multiSelect: false,
    },
    {
      question: "Which checks go on it first?",
      header: "Checks",
      options: [
        {
          label: "Session",
          description: "Tab strip, transcript, composer, delegate tray",
        },
        {
          label: "Shell",
          description: "Sidebar, top bar, session cards, Home",
        },
        {
          label: "Projects",
          description: "Task board columns and cards, task pane, routines",
        },
      ],
      multiSelect: true,
    },
  ],
};

const choiceRequest = {
  heard: 0,
  input: choiceInput,
  instanceId: "probe-instance",
  presentation: presentPermission("AskUserQuestion", choiceInput, context),
  requestId: "probe-choice-question",
  toolName: "AskUserQuestion",
};

/**
 * A CawCo `ask` that carries what the person needs to answer it: what was
 * found, the figures and what each way means, drawn over its question.
 */
const contextInput = {
  blocks: true,
  waiting: "Pruning the old session logs on obelisk",
  questions: [
    {
      context:
        "The hub's disk on **obelisk** is at 91%. Most of it is session logs:\n\n" +
        "| Kept | Size | Sessions |\n| --- | --- | --- |\n" +
        "| Last 30 days | 18 GB | 412 |\n| 30 to 90 days | 41 GB | 1,206 |\n| Older | 67 GB | 3,870 |\n\n" +
        "Archived logs still open from search, a few seconds slower. Deleted ones are gone, transcripts included.",
      question: "What should happen to session logs older than 30 days?",
      header: "Old logs",
      options: [
        {
          label: "Archive them (Recommended)",
          description:
            "Frees about 95 GB; each one opens again in a few seconds.",
        },
        {
          label: "Delete them",
          description: "Frees 108 GB; their transcripts can't be opened again.",
        },
      ],
      multiSelect: false,
    },
  ],
};

const contextRequest = {
  heard: 0,
  input: contextInput,
  instanceId: "probe-instance",
  presentation: presentPermission("AskUserQuestion", contextInput, context),
  requestId: "probe-context-question",
  toolName: "AskUserQuestion",
};

export default {
  title: "Transcript/Ask",
  component: Prompt,
  args: {
    request,
    asker: "Caw",
    shown: true,
    onanswer: () => null,
  },
  decorators: [hubAs("connected")],
  parameters: { viewport: 400 },
};

/** The hub live: Caw's ask as the person answers it, Approve and Deny enabled. */
export const Connected = {};

/** The hub away: the same ask held, its buttons dimmed, Reconnecting under them. */
export const Reconnecting = { decorators: [hubAs("connecting")] };

/** A question with no options: its answer field stands open, the keys in it, no "Other" chip to press first. */
export const AQuestionWithNoOptions = {
  name: "A question with no options",
  args: { request: openRequest },
};

/** The routine asks to trim Cawco-Dev's starting set. */
export const Trim = {
  args: { request: TRIM_REQUEST, asker: "Unused skills and servers" },
};

/** Caw asks me to approve Harbourline Bakery's starting set. */
export const NewSet = {
  args: { request: NEW_SET_REQUEST },
};

/** A session asks to change the build type's starting set. */
export const TypeSetChange = {
  args: {
    request: TYPE_SET_REQUEST,
    asker: "Interview owner on Fable 5.2 preferences",
  },
};

/** Two questions in one ask: one pick from options with a line each, then several picks, each option's keycap at its row's end. */
export const OneAndSeveral = {
  args: { request: choiceRequest, asker: "Claude Code" },
};

/** A question with what the person needs to answer it over its line: a table and a sentence, then the two ways. */
export const WithItsContext = {
  name: "With its context",
  args: { request: contextRequest },
};
