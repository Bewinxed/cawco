/**
 * The hub's answers a fixture's words read, held in the page: the names,
 * tasks and plans a reference chip asks for, and the artifacts and pins the
 * panes would hold, over product-shaped records. A fixture that draws a
 * conversation's words (MessageBody) calls `standInReferences()` as it
 * sets up, so its `cawco:` links draw as the dashboard's chips.
 */
import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import type { Pin } from "@cawco/core/comments/model";
import { shortId } from "@cawco/core/short-id";
import { holdArtifact, noteArtifact } from "./artifact-names.svelte";
import { provideMarkdownFleet } from "./markdown-fleet";
import { liveMarkdown } from "./markdown-live";

const TASK_PATH = /^\/api\/projects\/[^/]+\/tasks\/([^/]+)$/u;
const PLAN_PATH = /^\/api\/instances\/[^/]+\/plan$/u;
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
  children: { count: 0, needsYou: 0 },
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

const TASKS: Record<string, { title: string; stage: string }> = {
  "tsk-142": { title: "Tray chip overflow on a phone", stage: "todo" },
  "tsk-151": {
    title: "Sign-in move for stored transcripts",
    stage: "in-progress",
  },
  "tsk-97": { title: "Release health tiles", stage: "done" },
};

const PLAN = {
  source: "cawco",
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
      id: "tsk-142:td-2",
      task: "tsk-142",
      todo: "td-2",
      content: "Draw every chip on the canvas at both widths",
      depth: 1,
      status: "pending",
    },
  ],
};

const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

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

let installed = false;

/** Answers the reference chips' reads in this page, once. */
function install(): void {
  if (installed) {
    return;
  }
  installed = true;
  const real = globalThis.fetch;
  globalThis.fetch = new Proxy(real, {
    apply: (_fetch, _this, [input, init]: Parameters<typeof fetch>) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        location.href
      );
      const path = url.pathname;
      if (path === "/api/find") {
        return Promise.resolve(json({ results: SESSIONS }));
      }
      const task = path.match(TASK_PATH)?.[1];
      if (task) {
        const one = TASKS[task];
        return Promise.resolve(
          one
            ? json({
                ...one,
                id: task,
                description: "",
                todos: [],
                comments: [],
              })
            : json({ error: "No such task." }, 404)
        );
      }
      if (PLAN_PATH.test(path)) {
        return Promise.resolve(json(PLAN));
      }
      if (path.startsWith("/api/")) {
        return Promise.resolve(json({ error: "Not found." }, 404));
      }
      return real(input, init);
    },
  });
  noteReferenceArtifacts();
}

/**
 * The fixture's words draw their references as the dashboard does: the
 * hub's answers stood in (once a page), and the markdown's fleet provided
 * to what the fixture holds. Call it in the fixture's setup.
 */
export function standInReferences(): void {
  install();
  provideMarkdownFleet(() => liveMarkdown);
}
