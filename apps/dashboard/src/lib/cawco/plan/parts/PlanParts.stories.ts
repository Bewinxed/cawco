/**
 * The parts a session's plan card and the overview both draw a plan with
 * (Component Story Format 3, live components), on a card's ground in a frame
 * of their own (PlanParts.fixture): the mark that leads a line, how many of
 * its to-dos are done, what it waits on, its question, and the agents on it.
 */

import PlanParts from "./PlanParts.fixture.svelte";
import { waitNames } from "./wait-names";

const now = Date.now();
const MINUTE = 60_000;
/** The session every row here leads to, by a number of its own. */
const session = (n: number) =>
  `/session/5b7e0c14-0000-4000-8000-0000000000a${n}`;
const STUDIO = { id: "m-studio-mac", name: "studio-mac" };
const BUILD = { id: "m-build-box", name: "build-box" };
const NIMBUS = { id: "m-nimbus", name: "nimbus-build-02" };
const QUESTION = "Where does a new machine's approval open on a phone?";

/** What a step waits on, as the plan keeps it, in the names its screen knows. */
const waiting = (...waits: string[]) =>
  waitNames(waits, (target) => {
    if (target.kind === "task") {
      return {
        "tsk-801": "Move sign-ins into each machine's keychain",
        "tsk-804": "Say why a machine went away, on its row",
        "tsk-812": "Write the notes for release 0.15",
      }[target.id];
    }
    return target.kind === "session"
      ? "Check a Linux machine with no desktop"
      : undefined;
  });

export default {
  title: "Conversation/Plan parts",
  component: PlanParts,
};

/** What is going on across the plan, and which agent is on what. */
export const Plan = {
  args: {
    lines: [
      {
        step: "tsk-707",
        name: "Approve a new machine from the phone",
        stands: "needs",
        ask: { question: QUESTION },
      },
      {
        step: "tsk-806",
        name: "Pause a machine until a set time",
        stands: "failed",
        agents: [
          {
            agent: "claude",
            name: "Claude Code",
            state: "failed",
            doing:
              "The update restarted build-box and the session could not be resumed",
            href: session(5),
          },
        ],
      },
      {
        step: "tsk-801",
        name: "Move sign-ins into each machine's keychain",
        stands: "moving",
        still: true,
        done: 2,
        total: 6,
        agents: [
          {
            agent: "claude",
            name: "Claude Code",
            state: "working",
            machine: STUDIO,
            doing: "Moving the Linux tokens onto Secret Service",
            href: session(1),
          },
          {
            agent: "codex",
            name: "Codex",
            state: "idle",
            machine: BUILD,
            about: "Check a Linux machine with no desktop",
            movedAt: now - 41 * MINUTE,
            href: session(3),
          },
        ],
      },
      {
        step: "tsk-801:td-4",
        name: "On Linux, in Secret Service",
        stands: "moving",
      },
      {
        step: "tsk-812",
        name: "Write the notes for release 0.15",
        stands: "ahead",
        canStart: true,
      },
      {
        step: "tsk-815",
        name: "Send the release to the nightly channel",
        stands: "held",
        waits: waiting("tsk-804", "tsk-812"),
      },
    ],
  },
};

/** Every way a task can stand. */
export const Tasks = {
  args: {
    lines: [
      { step: "tsk-1", name: "Not started", stands: "ahead" },
      { step: "tsk-2", name: "Waits on another task", stands: "held" },
      { step: "tsk-3", name: "Being worked on", stands: "moving" },
      {
        step: "tsk-4",
        name: "Everyone on it has gone quiet",
        stands: "quiet",
        done: 3,
        total: 5,
      },
      { step: "tsk-5", name: "Needs you", stands: "needs" },
      { step: "tsk-6", name: "Failed", stands: "failed" },
      { step: "tsk-7", name: "Stopped", stands: "stopped" },
      { step: "tsk-8", name: "Finished", stands: "done" },
    ],
  },
};

/** A task's list fills as its to-dos are done. */
export const Filling = {
  args: {
    lines: [0, 1, 2, 3, 4, 5, 6].map((done) => ({
      step: `tsk-${done + 1}`,
      name: "Move sign-ins into each machine's keychain",
      stands: "moving",
      done,
      total: 6,
    })),
  },
};

/** Every way a to-do can stand, and a note of the plan's own, which is ticked the same. */
export const Todos = {
  args: {
    lines: [
      { step: "tsk-1:td-1", name: "Not started", stands: "ahead" },
      { step: "tsk-1:td-2", name: "Being worked on", stands: "moving" },
      {
        step: "tsk-1:td-3",
        name: "Whoever is on it has gone quiet",
        stands: "quiet",
      },
      { step: "tsk-1:td-4", name: "Needs you", stands: "needs" },
      { step: "tsk-1:td-5", name: "Finished", stands: "done" },
      {
        step: "note-3f2a1b9c",
        name: "A note: wait for the build to pass",
        stands: "held",
      },
    ],
  },
};

const FINISHED = { finished: "tsk-1:td-2" };

/** The to-do being worked on is finished while I look. */
export const Finishing = {
  args: { ...Todos.args, ...FINISHED },
  from: "Todos",
  play: async ({
    update,
  }: {
    update: (next: Record<string, unknown>) => Promise<void>;
  }) => {
    await update(FINISHED);
  },
};

/** Everything an agent can be doing. */
export const Agents = {
  args: {
    lines: [
      {
        step: "tsk-801",
        name: "Move sign-ins into each machine's keychain",
        stands: "moving",
        still: true,
        agents: [
          {
            agent: "claude",
            name: "Claude Code",
            state: "working",
            doing: "Moving the Linux tokens onto Secret Service",
            href: session(1),
          },
          {
            agent: "opencode",
            name: "OpenCode",
            state: "thinking",
            doing:
              "Letting the reason wrap to a second line, then measuring it on a small phone at the largest text size",
            href: session(2),
          },
          {
            agent: "codex",
            name: "Codex",
            state: "working",
            machine: BUILD,
            about: "Check a Linux machine with no desktop",
            doing: "Trying the file only you can read in its place",
            href: session(3),
          },
          { agent: "pi", name: "Pi", state: "working", href: session(4) },
          {
            agent: "claude",
            name: "Claude Code",
            state: "needs",
            href: session(5),
          },
          {
            agent: "opencode",
            name: "OpenCode",
            state: "needs",
            question: QUESTION,
            href: `${session(2)}0`,
          },
          {
            agent: "codex",
            name: "Codex",
            state: "idle",
            movedAt: now - 41 * MINUTE,
            href: session(6),
          },
          { agent: "gemini", name: "Gemini", state: "idle", href: session(7) },
          {
            agent: "claude",
            name: "Claude Code",
            state: "away",
            machine: NIMBUS,
            href: session(8),
          },
          {
            agent: "claude",
            name: "Claude Code",
            state: "away",
            doing: "Stopped by you",
            href: session(9),
          },
          {
            agent: "claude",
            name: "Claude Code",
            state: "failed",
            doing:
              "The update restarted build-box and the session could not be resumed",
            href: `${session(1)}0`,
          },
        ],
      },
    ],
  },
};

const CONVERSATIONS = [
  {
    about: "Move sign-ins into each machine's keychain and off the disk",
    agent: "claude",
    name: "Claude Code",
    state: "working",
    doing: "Moving the Linux tokens onto Secret Service",
    href: session(1),
  },
  {
    about: "Approve a new machine from the phone",
    agent: "opencode",
    name: "OpenCode",
    state: "needs",
    question: QUESTION,
    href: session(2),
  },
  {
    about: "Check a Linux machine with no desktop",
    agent: "codex",
    name: "Codex",
    state: "idle",
    movedAt: now - 41 * MINUTE,
    href: session(3),
  },
  {
    about: "Pause a machine until a set time",
    agent: "claude",
    name: "Claude Code",
    state: "failed",
    doing:
      "The update restarted build-box and the session could not be resumed",
    href: session(5),
  },
  {
    about: "Put an idle session's folder away on Linux",
    agent: "claude",
    name: "Claude Code",
    state: "away",
    machine: NIMBUS,
    href: session(6),
  },
  {
    about: "List what a machine may do before it is approved",
    agent: "pi",
    name: "Pi",
    state: "away",
    doing: "Stopped by you",
    href: session(7),
  },
];

/** My conversations on a phone, a line each, and what needs me under its own. */
export const Conversations = {
  args: {
    conversations: CONVERSATIONS.map((one) => ({ ...one, compact: true })),
  },
};

/** The same conversations, each saying who is on it and what it does. */
export const ConversationsInFull = {
  args: { conversations: CONVERSATIONS },
};

/** A question at its task, one that stands apart from it, and a long one. */
export const Questions = {
  args: {
    lines: [
      {
        step: "tsk-707",
        name: "Approve a new machine from the phone",
        stands: "needs",
        ask: { question: QUESTION },
      },
      {
        step: "tsk-812",
        name: "Write the notes for release 0.15",
        stands: "needs",
        ask: {
          about: "Approve a new machine from the phone",
          question: QUESTION,
        },
      },
      {
        step: "tsk-804",
        name: "Say why a machine went away, on its row",
        stands: "needs",
        ask: {
          question:
            "Should a machine that slept say so in the same words as one that lost its network, or name the lid, the battery and the network each apart?",
        },
      },
    ],
  },
};

/** What is counted, and what can start, under each name. */
export const Facts = {
  args: {
    factsUnder: true,
    lines: [
      {
        step: "tsk-801",
        name: "Move sign-ins into each machine's keychain",
        stands: "moving",
        done: 2,
        total: 6,
      },
      {
        step: "tsk-812",
        name: "Write the notes for release 0.15",
        stands: "ahead",
        canStart: true,
      },
      {
        step: "tsk-811",
        name: "List what a machine may do before it is approved",
        stands: "ahead",
        canStart: true,
        done: 0,
        total: 3,
      },
    ],
  },
};

/** Everything a step can wait on. */
export const Waits = {
  args: {
    lines: [
      ["One task", "tsk-801"],
      ["Three tasks", "tsk-801", "tsk-804", "tsk-812"],
      ["A pull request", "https://github.com/bewinxed/cawco/pull/418"],
      ["A merge request", "https://gitlab.com/nimbus/hub/-/merge_requests/7"],
      ["A run", "https://github.com/bewinxed/cawco/actions/runs/20518844012"],
      ["A session", "cawco#5b7e0c14-0000-4000-8000-0000000000a3"],
      ["A time", "2027-01-04T09:00Z"],
      ["A task and a time", "tsk-812", "2027-01-04T09:00Z"],
    ].map(([name, ...waits], n) => ({
      step: `tsk-${n + 1}`,
      name,
      stands: "held",
      waits: waiting(...waits),
    })),
  },
};
