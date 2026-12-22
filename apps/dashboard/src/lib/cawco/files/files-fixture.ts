/**
 * Sessions' Files as the hub answers them, for the states file of
 * FilesList (FilesList.stories.ts): each session's artifacts and its
 * attachments, at the hub's routes Files reads them from (files.svelte.ts
 * `listConversation`), answered at the network's edge (hub/hub-fixture.ts
 * `http`), one session per story.
 */
import type { FindConversation, FindSessionsAnswer } from "@cawco/core/find";
import type {
  ArtifactSummary,
  ConversationArtifacts,
  SessionAttachments,
} from "@cawco/core/protocol";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type RequestHandler } from "msw";
import { hub } from "#lib/platform/hub.js";
import statusRows from "../transcript/block-fixtures/status-rows-24-light.png?url";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();

/** A conversation whose Library lists every artifact it made. */
const allListed = (made: ArtifactSummary[]): ConversationArtifacts => ({
  artifacts: made,
  library: made.map(({ id }) => id),
});

const artifact = (
  id: string,
  kind: ArtifactSummary["kind"],
  title: string,
  age: number,
  more: Partial<ArtifactSummary> = {}
): ArtifactSummary => ({
  ask: "",
  createdAt: ago(age),
  does: kind === "page" ? "pick" : "try",
  id,
  kind,
  name: id,
  madeBy: null,
  pending: null,
  promoted: null,
  sent: false,
  shownAt: null,
  thumbnail: null,
  title,
  updatedAt: ago(age),
  waiting: false,
  ...more,
});

const ONE = [
  artifact(
    "a1f3",
    "browser",
    "The Files panel at desk popover width, after the masonry's column count was fixed",
    2 * HOUR_MS
  ),
];

const MIXED = [
  artifact(
    "b2c4",
    "page",
    "Pick the head for the phone project page",
    3 * HOUR_MS,
    {
      pending: {
        pending: [{ kind: "answers", answered: 1, asked: 3 }],
        raisedAt: now,
      },
      waiting: true,
    }
  ),
  ...ONE,
  artifact("c3d5", "preview", "Settings, Machines tab", 5 * HOUR_MS, {
    promoted: { at: ago(4 * HOUR_MS), commit: "df2ad38fc5a1" },
  }),
  artifact(
    "d4e6",
    "canvas",
    "How a handoff reaches a cold session",
    26 * HOUR_MS
  ),
  artifact("e5f7", "component", "Tray chip, every state", 40 * MINUTE_MS),
];

/** The orchestrator whose Library the handed-up story reads, and the delegates of its tree that made its artifacts. */
const ORCHESTRATOR = "737fdc24-orchestrator";
const DELEGATES = {
  elevations: {
    id: "182030e6-d69a-4acd-b34c-14fbd3d20862",
    title: "Build Home elevation dials graph",
  },
  switcher: {
    id: "bc9554c1-6b1f-4af0-b318-b066f3ed87a3",
    title: "Phone tab switcher: hold, slide and lift on a tab",
  },
  meter: {
    id: "ef740eb9-fd91-4f86-bc25-6d94887abb76",
    title: "Draw two single-lane usage meters for a pick",
  },
} as const;

/** The orchestrator's Library: its own page, a graph a delegate handed up to its panel, and two its delegates kept in their own. */
const HANDED = [
  artifact("f1a0", "component", "Home elevations", 25 * MINUTE_MS, {
    madeBy: DELEGATES.elevations.id,
  }),
  artifact("f2b1", "component", "Phone tab switcher", 50 * MINUTE_MS, {
    madeBy: DELEGATES.switcher.id,
  }),
  artifact("f3c2", "page", "Changes pane pitch", 3 * HOUR_MS, {
    madeBy: ORCHESTRATOR,
    pending: {
      pending: [{ kind: "answers", answered: 0, asked: 1 }],
      raisedAt: now,
    },
    waiting: true,
  }),
  artifact(
    "f4d3",
    "component",
    "Usage meter: what each account has left",
    20 * HOUR_MS,
    { madeBy: DELEGATES.meter.id }
  ),
];

/** The delegates as the hub's names answer them (`POST /api/find/sessions`), so each chip reads its title. */
const conversationOf = (
  delegate: (typeof DELEGATES)[keyof typeof DELEGATES]
): FindConversation => ({
  kind: "conversation",
  id: delegate.id,
  instanceId: delegate.id,
  handle: `cawco-${delegate.id.slice(0, 8)}#${delegate.id.slice(0, 8)}`,
  title: delegate.title,
  lastActivity: now - 20 * MINUTE_MS,
  matched: [],
  score: 0,
  project: { id: "70ac3d41", name: "Cawco-Dev" },
  children: { count: 0 },
  cwd: `/home/omar/.worktrees/cawco-${delegate.id.slice(0, 8)}`,
  dir: `cawco-${delegate.id.slice(0, 8)}`,
  harness: "claude",
  lastReport: null,
  machine: { id: "e23f317f2b28c3f3", name: "obelisk-of-light" },
  moments: [],
  parent: { id: ORCHESTRATOR, title: "Orchestrate CawCo web fixes" },
  purpose: delegate.title,
  role: "delegate",
  sessionId: null,
  state: "sleeping",
  task: null,
});
const NAMED = new Map<string, FindConversation>(
  Object.values(DELEGATES).map((one) => [one.id, conversationOf(one)])
);

/** The hub's names, answered for the delegates above and nothing else. */
const NAMES_HUB: RequestHandler = http.post(
  `*${hubPath(hub.api.find.sessions)}`,
  async ({ request }) => {
    const { names } = (await request.json()) as { names: string[] };
    const answer: FindSessionsAnswer = Object.fromEntries(
      names.map((name) => [name, NAMED.get(name) ?? null])
    );
    return HttpResponse.json(answer);
  }
);

const NO_ATTACHMENTS: SessionAttachments = {
  attachments: [],
  harness: "claude",
};

/** A story's session: what it made. */
export const SESSIONS = {
  one: "737fdc24-one-preview",
  mixed: "737fdc24-several",
  carried: "737fdc24-carried",
  sent: "737fdc24-sent-only",
  handed: ORCHESTRATOR,
} as const;
const MADE: Record<string, ArtifactSummary[]> = {
  [SESSIONS.one]: ONE,
  [SESSIONS.mixed]: MIXED,
  [SESSIONS.carried]: MIXED,
  [SESSIONS.sent]: [],
  [SESSIONS.handed]: HANDED,
};

/** The hub's routes Files reads, answered for each session above. */
export const FILES_HUB: RequestHandler[] = [
  NAMES_HUB,
  ...Object.entries(MADE).flatMap(([id, made]) => {
    const route = hub.api.instances({ id });
    return [
      http.get(`*${hubPath(route.artifacts.conversation)}`, () =>
        HttpResponse.json(allListed(made))
      ),
      http.get(`*${hubPath(route.attachments)}`, () =>
        HttpResponse.json(
          id === SESSIONS.carried || id === SESSIONS.sent
            ? CARRIED
            : NO_ATTACHMENTS
        )
      ),
    ];
  }),
];

/** What each session of another states file made and carried, as `answerFilesOf` set it. */
const ANSWERED = new Map<
  string,
  { carried: SessionAttachments; made: ArtifactSummary[] }
>();
/** Any session's route, its id a path parameter (its `~path` as written: `hubPath` would encode the colon). */
const ANY = hub.api.instances({ id: ":id" });
/**
 * The hub's routes Files reads, answered for the sessions `answerFilesOf`
 * names; any other session's read goes on to the handlers after these.
 */
export const FILES_OF: RequestHandler[] = [
  http.get(`*${ANY.artifacts.conversation["~path"]}`, ({ params }) => {
    const answered = ANSWERED.get(String(params.id));
    return answered ? HttpResponse.json(allListed(answered.made)) : undefined;
  }),
  http.get(`*${ANY.attachments["~path"]}`, ({ params }) => {
    const answered = ANSWERED.get(String(params.id));
    return answered ? HttpResponse.json(answered.carried) : undefined;
  }),
];

/** Answers session `id`'s Files reads (`FILES_OF`) with what it made: its artifacts, and what its conversation carried. */
export function answerFilesOf(
  id: string,
  made: ArtifactSummary[],
  carried: SessionAttachments
): void {
  ANSWERED.set(id, { made, carried });
}

/**
 * A text file the hub keeps by the hash of its bytes, as an attachment's
 * `ref` names it (`/api/files/<sha256>`), and the handler that serves its
 * bytes there, for a story's hub to answer (hub/hub-fixture.ts `http`).
 */
function servedText(
  hash: string,
  text: string
): { handler: RequestHandler; ref: string } {
  const ref = hubPath(hub.api.files({ hash }));
  return {
    ref,
    handler: http.get(`*${ref}`, () => HttpResponse.text(text)),
  };
}

const NOTES_TEXT = `# Rail spacing

Every row in Recent and Projects reads railColumns(depth).

- lead column: 28px, the mark centred in it
- tick ends one gap before the tile it reaches
- age column holds its x at 244 on every row

Open: the machines list draws a status dot, not a mark.
`;
/** The notes file the agent attached, as the hub serves its bytes. */
export const NOTES = servedText(
  "5f1c0a9e7d3b42c8a6e1f0b9d2c4e7a1835b6c9d0e2f4a7b1c3d5e8f0a2b4c6d",
  NOTES_TEXT
);

/** What a session's conversation carried, as the hub lists it (`listAttachments`): a picture, a pasted text, a notes file the hub serves, and an audit whose bytes the hub never held, its name long. */
export const CARRIED: SessionAttachments = {
  harness: "claude",
  attachments: [
    {
      id: "m-41:0",
      at: ago(52 * MINUTE_MS),
      kind: "image",
      mediaType: "image/png",
      messageId: "m-41",
      name: "Picture 1",
      src: statusRows,
      who: "person",
    },
    {
      id: "m-33:0",
      at: ago(68 * MINUTE_MS),
      kind: "text",
      mediaType: "text/plain",
      messageId: "m-33",
      name: "Pasted text, 412 chars",
      content: `SessionRow.svelte:41  title x 64, siblings 64
GroupParent.svelte:88  title x 60, siblings 64  <- off by 4
TreeTick.svelte:23     tick ends at 52, tile at 56
MachineRow.svelte:17   dot at 22, marks at 16`,
      who: "person",
    },
    {
      id: "m-12:0",
      at: ago(2 * HOUR_MS),
      kind: "file",
      mediaType: "text/markdown",
      messageId: "m-12",
      name: "rail-spacing-notes.md",
      ref: NOTES.ref,
      size: 2840,
      who: "agent",
    },
    {
      id: "m-7:0",
      at: ago(26 * HOUR_MS),
      kind: "file",
      mediaType: "application/pdf",
      messageId: "m-7",
      name: "northwind-sidebar-audit-before-the-row-grid-migration.pdf",
      size: 184_320,
      who: "person",
    },
  ],
};
