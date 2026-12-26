/**
 * A task's activity, its comments drawn (Component Story Format 3, live
 * components): a comment carried from GitHub is its words alone under its
 * author's login, with GitHub's mark and a link out to it there. The data
 * is tsk-127's comment by robinvale on Bewinxed/cawco issue #1, as its entry
 * reads once the file pass recast its heading
 * (`### robinvale · github · <url> · <time>`).
 */
import type { ExternalComment } from "@cawco/core/external-items";
import type { HeldSends } from "@cawco/core/held-sends";
import { commentEntry } from "@cawco/core/task-comment-files";
import { HOUR_MS } from "@cawco/core/time";
import { hub } from "#lib/platform/hub.js";
import type { TaskComment } from "../project-tasks";
import { COCKPIT } from "../spawn/fixtures/new-session-fleet";
import TaskActivity from "./TaskActivity.svelte";

const HOOK_TEST_AT = Date.parse("2026-10-25T18:25:48.675Z");

const hookTest: ExternalComment = {
  source: "github",
  externalId: "6401439683",
  url: "https://github.com/Bewinxed/cawco/issues/1#issuecomment-6401439683",
  author: {
    source: "github",
    login: "robinvale",
    name: null,
    avatarUrl: null,
    url: null,
    kind: "person",
    memberId: null,
  },
  at: HOOK_TEST_AT,
  editedAt: null,
  direction: "in",
};

/** tsk-127's carried comment, as its heading names it. */
const carried: TaskComment = {
  at: HOOK_TEST_AT,
  author: { name: "robinvale", mover: null, id: null },
  text: "Hook test: this comment should reach tsk-127 on the CawCo board by itself.",
  via: hookTest,
};

const seeAlso: TaskComment = {
  at: Date.parse("2026-10-26T09:22:41.913Z"),
  author: { name: "hub", mover: "hub", id: null },
  text: "See also: Model external items as structured links on tasks, with comments and state mirrored as data, for any source.",
  via: null,
};

export default {
  title: "Tasks/Activity",
  component: TaskActivity,
  args: {
    projectId: COCKPIT,
    taskId: "tsk-127",
    comments: [carried],
    history: [],
    historyProblem: null,
    rereadHistory: () => undefined,
    reaches: null,
    oncomment: () => Promise.resolve(),
  },
};

/** tsk-127's comment from GitHub: robinvale's words, GitHub's mark, a link out. */
export const CarriedFromGitHub = {};

/** The same comment after robinvale changed its words on GitHub. */
export const EditedOnGitHub = {
  args: {
    comments: [
      {
        ...carried,
        text: "Hook test, again: this comment should reach tsk-127 by itself, and its edit too.",
        via: { ...hookTest, editedAt: HOOK_TEST_AT + HOUR_MS },
      },
    ],
  },
};

/** A comment from GitHub beside one the hub wrote. */
export const BesideTheHubs = { args: { comments: [carried, seeAlso] } };

const ASLEEP: HeldSends = { at: "2026-10-26T09:41:12.000Z", cause: "asleep" };

/** A comment of yours, which no session has yet, and why. */
const yours = (at: string, text: string, waits: HeldSends): TaskComment => ({
  at: Date.parse(at),
  author: { name: "you", mover: "you", id: null },
  text,
  via: null,
  waits,
});

/** Caw asleep: each of your comments since says it isn't sent, his one switch under the last. */
export const WaitsOnCaw = {
  args: {
    comments: [
      seeAlso,
      yours(
        "2026-10-26T09:41:02.000Z",
        "Keep the source's own time on a mirrored comment, not the time we read it.",
        ASLEEP
      ),
      yours(
        "2026-10-26T09:44:30.000Z",
        "And link the author's profile.",
        ASLEEP
      ),
    ],
  },
  async beforeEach() {
    const fleet = await import("../spawn/fixtures/new-session-fleet");
    const { projectsState } = await import("../stores/projects.svelte");
    fleet.seedNewSession();
    projectsState.projects = projectsState.projects.map((project) => ({
      ...project,
      eventsOn: false,
    }));
  },
};

/** No machine online: the comment goes by itself once one is, so nothing is offered. */
export const WaitsOnAMachine = {
  args: {
    comments: [
      yours(
        "2026-10-26T09:41:02.000Z",
        "Keep the source's own time on a mirrored comment, not the time we read it.",
        { at: "2026-10-26T09:41:12.000Z", cause: "machine" }
      ),
    ],
  },
};

const SHOT = "b78aedafb62bb78aedafb62bb78aedafb62bb78aedafb62bb78aedafb62b0001";
const SHEET =
  "6fd1f79555636fd1f79555636fd1f79555636fd1f79555636fd1f79555630002";

/** Yours, with a picture and a file under its words, a skill and a session named in them. */
export const WithFiles = {
  args: {
    comments: [
      {
        at: Date.parse("2026-12-26T10:02:11.480Z"),
        author: { id: null, mover: "you", name: "you" },
        text: commentEntry(
          "The total still jumps a line at 390. See [@Fix the invoice total](cawco:session/ledger#5a167bde) for the last try.",
          [
            {
              height: 512,
              kind: "image",
              mediaType: "image/png",
              name: "invoice-total-390.png",
              ref: hub.api.files({ hash: SHOT })["~path"],
              size: 48_213,
              width: 780,
            },
            {
              kind: "file",
              mediaType: "application/pdf",
              name: "march-invoices.pdf",
              ref: hub.api.files({ hash: SHEET })["~path"],
              size: 212_480,
            },
          ]
        ),
        via: null,
      } satisfies TaskComment,
    ],
  },
};
