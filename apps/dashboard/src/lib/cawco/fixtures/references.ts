/**
 * What a fixture's words read, over product-shaped records: the names,
 * tasks and plans a reference chip asks the hub for ({@link REFERENCES_HUB}),
 * and the artifacts and pins the panes would hold. A fixture that draws a
 * conversation's words (MessageBody) calls `standInReferences()` as it
 * sets up, and its states file stands the page on these answers
 * (`standHub`, hub/hub-fixture.ts), so its `cawco:` links draw as the
 * dashboard's chips.
 */
import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import type { Pin } from "@cawco/core/comments/model";
import { shortId } from "@cawco/core/short-id";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type RequestHandler } from "msw";
import { hub } from "#lib/platform/hub.js";
import { holdArtifact, noteArtifact } from "../artifact-names.svelte";
import { provideMarkdownFleet } from "../markdown-fleet";
import { liveMarkdown } from "../markdown-live";

/** The sessions a fixture's words name (`cawco:session/<id>`). */
export const SESSION = "f3a91c2e-7b40-4d1e-9a52-0c6e8d417b93";
export const LONG_SESSION = "9d2c61b8-35aa-4e07-b1f4-62e7a0c9d815";

const conversation = (id: string, title: string, cwd: string) => ({
  kind: "conversation",
  id,
  instanceId: id,
  handle: `${cwd.split("/").pop()}#${shortId(id)}`,
  title,
  cwd,
  dir: cwd.split("/").pop(),
  harness: "claude",
  machine: { id: "build-box", name: "build-box" },
  project: null,
  children: { count: 0 },
  lastReport: null,
  moments: [],
  parent: null,
  matched: [],
  score: 1,
  lastActivity: null,
});

const SESSIONS = [
  conversation(SESSION, "Fix tray chip overflow", "/home/you/cockpit"),
  conversation(
    LONG_SESSION,
    "Move the sign-in for stored transcripts onto the hub so a machine that was offline when the session ended can still open its conversation",
    "/home/you/harbourline"
  ),
];

/** A picture in that session's workspace, by its path there. */
export const PICTURE = "docs/brand/logo.svg";

/** The project the words' tasks are in (`cawco:task/cockpit/<id>`). */
const PROJECT = "cockpit";
const TASKS: Record<string, { title: string; stage: string }> = {
  "tsk-142": { title: "Tray chip overflow on a phone", stage: "todo" },
  "tsk-151": {
    title: "Sign-in move for stored transcripts",
    stage: "in-progress",
  },
  "tsk-97": { title: "Release health tiles", stage: "done" },
};

const PLAN = {
  steps: [
    {
      id: "tsk-97",
      task: "tsk-97",
      content: "Release health tiles",
      depth: 0,
      status: "completed",
    },
    {
      id: "tsk-142",
      task: "tsk-142",
      content: "Tray chip overflow on a phone",
      depth: 0,
      status: "in_progress",
    },
    {
      id: "s1",
      content: "Read the chip's markup",
      depth: 1,
      status: "completed",
    },
    {
      id: "s2",
      content: "Draw every chip on the canvas at both widths",
      depth: 1,
      status: "in_progress",
    },
  ],
};

/** A route's address as MSW matches it, on any origin. */
const at = (route: { "~path": string }) => `*${hubPath(route)}`;

/** The hub's answers to the reads a reference chip makes; it holds nothing else. */
export const REFERENCES_HUB: RequestHandler[] = [
  http.get(at(hub.api.find), () => HttpResponse.json({ results: SESSIONS })),
  ...Object.entries(TASKS).map(([id, task]) =>
    http.get(at(hub.api.projects({ id: PROJECT }).tasks({ taskId: id })), () =>
      HttpResponse.json({
        ...task,
        id,
        description: "",
        todos: [],
        comments: [],
      })
    )
  ),
  http.get(at(hub.api.instances({ id: SESSION }).plan), () =>
    HttpResponse.json(PLAN)
  ),
  // The one file the words name by its path, in the session they stand in.
  http.get(at(hub.api.instances({ id: SESSION })["written-file"]), () =>
    HttpResponse.json({ kind: "tree", tree: "ws-cockpit", path: PICTURE })
  ),
  http.get(at(hub.api.workspaces({ id: "ws-cockpit" }).file), () =>
    HttpResponse.text(
      `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" rx="12" fill="#205ea6"/><circle cx="60" cy="60" r="28" fill="#fffcf0"/></svg>`,
      { headers: { "content-type": "image/svg+xml" } }
    )
  ),
  http.all("*/api/*", () =>
    HttpResponse.json({ error: "Not found." }, { status: 404 })
  ),
];

let noted = false;

/**
 * The artifacts the fixtures' words name (a page, a preview, a canvas, a
 * component) and the page's pin, held in the page's artifact names, once a
 * page: what an artifact's, a pin's, a change's and a card's chip read.
 */
export function noteReferenceArtifacts(): void {
  if (noted) {
    return;
  }
  noted = true;
  const named = (title: string, kind: ArtifactKind) => ({
    instanceId: SESSION,
    kind,
    name: title.toLowerCase().replace(/\W+/gu, "-"),
    title,
  });
  noteArtifact("art-page", named("Release health", "page"));
  noteArtifact(
    "art-preview",
    named("Tray chip, as it draws on a phone", "preview")
  );
  noteArtifact(
    "art-canvas",
    named("Where the sign-in move touches the hub", "canvas")
  );
  noteArtifact("art-component", named("Reference chips", "component"));
  holdArtifact("art-page").show({
    choices: {},
    pins: [
      {
        id: "pin-2",
        number: 2,
        kind: "comment",
        by: "person",
        at: "2026-11-12T09:14:00Z",
        anchor: { selector: "h1", source: null },
        elements: [],
        thread: [],
        title: "the heading's second line",
      } satisfies Pin,
    ],
  });
}

/**
 * The fixture's words draw their references as the dashboard does: the
 * artifacts they name held in the page (once a page), and the markdown's
 * fleet provided to what the fixture holds. Call it in the fixture's setup.
 */
export function standInReferences(): void {
  noteReferenceArtifacts();
  provideMarkdownFleet(() => liveMarkdown);
}
