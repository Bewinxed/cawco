/**
 * A comment's composer (Component Story Format 3, live components), with
 * what it takes: a picture and a file, a skill of the session that gets the
 * comment, a thing the hub names, and a file held over it. Its hub is a stand-in (hub-fixture).
 */
import type { FindAnswer, FindConversation } from "@cawco/core/find";
import { HttpResponse, http } from "msw";
import { standHub } from "../hub/hub-fixture";
import type { PendingFile } from "../transcript/composer-draft.svelte";
import CommentComposerFrame from "./comment-composer-frame.svelte";

const skill = (name: string, description: string) => ({
  name,
  description,
  argumentHint: "",
  kind: "skill",
});

const SKILLS = [
  skill(
    "clean-copy",
    "Cut interface copy that shouldn't exist: captions that restate a label, hints nobody needs"
  ),
  skill("motivated-ui", "The test every element and word passes"),
  skill("review-animations", "Review a screen's motion as a whole"),
  skill("interfaces:better-typography", "How text renders"),
];

const conversation = (
  id: string,
  title: string,
  machine: string,
  minutes: number
): FindConversation => ({
  kind: "conversation",
  id,
  instanceId: id,
  handle: `ledger#${id}`,
  title,
  lastActivity: Date.now() - minutes * 60_000,
  matched: [],
  score: 0,
  project: { id: "p-ledger", name: "Ledger" },
  children: { count: 0 },
  cwd: "/home/omar/ledger",
  dir: "ledger",
  harness: "claude",
  lastReport: null,
  machine: { id: machine, name: machine },
  moments: [],
  parent: null,
  purpose: title,
  role: "session",
  sessionId: null,
  task: null,
  state: "idle",
});

/** An invoice's crop, as a thumb: a flat picture, 40 by 40. */
const THUMB = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#dfe7ef"/><rect x="6" y="8" width="28" height="4" fill="#5b6b7b"/><rect x="6" y="17" width="20" height="3" fill="#9aa8b5"/><rect x="6" y="24" width="24" height="3" fill="#9aa8b5"/></svg>')}`;

const FILES: PendingFile[] = [
  {
    id: "f-1",
    as: "image",
    name: "invoice-total-390.png",
    mediaType: "image/png",
    size: 48_213,
    progress: 1,
    ref: "invoice-total",
    preview: THUMB,
    width: 780,
    height: 512,
  },
  {
    id: "f-2",
    name: "march-invoices.pdf",
    mediaType: "application/pdf",
    size: 212_480,
    progress: 1,
    ref: "march-invoices",
  },
];

export default {
  title: "Preview/Comment composer",
  component: CommentComposerFrame,
  async beforeEach() {
    await standHub({
      http: [
        http.get("*/api/instances/:id/skills", () => HttpResponse.json(SKILLS)),
        http.get("*/api/find", () =>
          HttpResponse.json({
            results: [
              conversation("5a167bde", "Fix the invoice total", "nixbox", 4),
              conversation("77ab10c2", "Import March invoices", "studio", 38),
            ],
          } satisfies Pick<FindAnswer, "results">)
        ),
      ],
    });
  },
};

/** Nothing written yet. */
export const Empty = {};

/** "/" typed: the skills of the session that gets the comment, and no command that acts on a chat. */
export const Skills = { args: { types: "/" } };

/** "@" typed: what a message names. */
export const Mentions = { args: { types: "@" } };

/** A skill and a session named in the words, a picture and a file with them. */
export const Written = {
  args: {
    text: "The total jumps a line at 390. Run /clean-copy over the row and match [@Fix the invoice total](cawco:session/ledger#5a167bde) ",
    files: FILES,
  },
};

/** A picture and a file with no words: they send alone. */
export const AttachedAlone = { args: { files: FILES } };

/** A file held over it: its edge says it will be taken. */
export const FileOver = { args: { over: true } };
