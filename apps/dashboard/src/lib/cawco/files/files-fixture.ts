/**
 * Sessions' Files as the hub answers them, for the states file of
 * FilesList (FilesList.stories.ts): each session's artifacts and its
 * attachments, at the hub's routes Files reads them from (files.svelte.ts
 * `listFiles`), answered at the network's edge (hub/hub-fixture.ts
 * `http`), one session per story.
 */
import type { ArtifactSummary, SessionAttachments } from "@cawco/core/protocol";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type RequestHandler } from "msw";
import { hub } from "#lib/platform/hub.js";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();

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

const NO_ATTACHMENTS: SessionAttachments = {
  attachments: [],
  harness: "claude",
};

/** A story's session: what it made. */
export const SESSIONS = {
  one: "737fdc24-one-preview",
  mixed: "737fdc24-several",
} as const;
const MADE: Record<string, ArtifactSummary[]> = {
  [SESSIONS.one]: ONE,
  [SESSIONS.mixed]: MIXED,
};

/** The hub's routes Files reads, answered for each session above. */
export const FILES_HUB: RequestHandler[] = Object.entries(MADE).flatMap(
  ([id, made]) => {
    const route = hub.api.instances({ id });
    return [
      http.get(`*${hubPath(route.artifacts.files)}`, () =>
        HttpResponse.json(made)
      ),
      http.get(`*${hubPath(route.attachments)}`, () =>
        HttpResponse.json(NO_ATTACHMENTS)
      ),
    ];
  }
);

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
  http.get(`*${ANY.artifacts.files["~path"]}`, ({ params }) => {
    const answered = ANSWERED.get(String(params.id));
    return answered ? HttpResponse.json(answered.made) : undefined;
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
export function servedText(
  hash: string,
  text: string
): { handler: RequestHandler; ref: string } {
  const ref = hubPath(hub.api.files({ hash }));
  return {
    ref,
    handler: http.get(`*${ref}`, () => HttpResponse.text(text)),
  };
}
