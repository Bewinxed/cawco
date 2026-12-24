/**
 * The ask in the composer's grown shape (Component Story Format 3, live
 * components): a permission Caw parks, as the hub presents it (core
 * presentPermission), its parts up (`shown`), on a hub reached: the card
 * as the person answers it, its buttons enabled. The same ask with the hub
 * away is PromptReconnecting.stories.ts. The meta's args are every story's;
 * a story's own are what it changes.
 */

import { presentPermission } from "@cawco/core/permission-presentation";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import Prompt from "./Prompt.svelte";
import { ASK_ARGS, ASKED_FROM } from "./prompt-ask-fixture";
import {
  NEW_SET_REQUEST,
  TRIM_REQUEST,
  TYPE_SET_REQUEST,
} from "./set-change-fixture";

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
  presentation: presentPermission("AskUserQuestion", openInput, ASKED_FROM),
  requestId: "probe-open-question",
  toolName: "AskUserQuestion",
};

/**
 * A session's two questions in one ask: one pick from options with a line
 * each, the first recommended (its `recommended` flag), then several picks.
 */
const choiceInput = {
  questions: [
    {
      question:
        "Where should the release checklist live: beside the board, or as a section on it?",
      header: "Place",
      options: [
        {
          label: "Separate page",
          recommended: true,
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
  presentation: presentPermission("AskUserQuestion", choiceInput, ASKED_FROM),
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
          label: "Archive them",
          recommended: true,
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
  presentation: presentPermission("AskUserQuestion", contextInput, ASKED_FROM),
  requestId: "probe-context-question",
  toolName: "AskUserQuestion",
};

/**
 * An ask stored before the flag, whose label says "(Recommended)" in its
 * words and carries no `recommended`: its words stand as written, and no
 * badge is drawn from them.
 */
const labelOnlyInput = {
  blocks: true,
  waiting: "Moving the nightly backup",
  questions: [
    {
      question: "Where should the nightly backup of the hub's database go?",
      header: "Backup",
      options: [
        {
          label: "The NAS in the office (Recommended)",
          description: "On the tailnet, 4 TB free, snapshots kept 30 days.",
        },
        {
          label: "An S3 bucket",
          description: "Off-site; about $3 a month at today's size.",
        },
      ],
      multiSelect: false,
    },
  ],
};

const labelOnlyRequest = {
  heard: 0,
  input: labelOnlyInput,
  instanceId: "probe-instance",
  presentation: presentPermission(
    "AskUserQuestion",
    labelOnlyInput,
    ASKED_FROM
  ),
  requestId: "probe-label-only-question",
  toolName: "AskUserQuestion",
};

export default {
  title: "Transcript/Ask",
  component: Prompt,
  args: ASK_ARGS,
  parameters: { viewport: 400 },
  // The hub reached (hub/hub-fixture.ts): the page's socket met at the
  // network's edge, its board sent.
  async beforeEach() {
    await standHub({});
  },
};

/** The hub live: Caw's ask as the person answers it, Approve and Deny enabled. */
export const Connected = {};

/** Claude Code names what "Always allow" would save for the command: two rules in the project, a folder, and the session's file changes. */
export const StandingGrants = {
  name: "Always allow, everything it saves",
  args: {
    request: {
      ...ASK_ARGS.request,
      grants: [
        {
          kind: "rule",
          rule: "Bash(bun run --cwd apps/dashboard *)",
          scope: "project",
        },
        { kind: "rule", rule: "Bash(mkdir -p build *)", scope: "project" },
        {
          kind: "folder",
          path: "/home/omar/.cache/vite-build/apps-dashboard",
          scope: "restart",
        },
        { kind: "edits", scope: "session" },
      ],
    },
  },
};

/** Codex remembers the one command, until its process ends. */
export const StandingCommand = {
  name: "Always allow, this command",
  args: {
    request: {
      ...ASK_ARGS.request,
      grants: [{ kind: "command", scope: "restart" }],
    },
  },
};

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

/** Two questions in one ask, the first up: one pick from options with a line each, its keycap at its row's end. The pick brings up the next. */
export const OneAndSeveral = {
  args: { request: choiceRequest, asker: "Claude Code" },
};

/** A question with what the person needs to answer it over its line: a table and a sentence, then the two ways. */
export const WithItsContext = {
  name: "With its context",
  args: { request: contextRequest },
};

/** An ask stored before the flag: its label's "(Recommended)" stays its words, and no badge is drawn from them. */
export const LabelSaysRecommended = {
  name: "Label says recommended, no flag",
  args: { request: labelOnlyRequest },
};
