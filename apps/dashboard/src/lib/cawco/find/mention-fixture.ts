/**
 * The fleet's names as the hub's find answers them while a person types
 * after an "@" (MentionMenu.stories.ts), product-shaped: sessions in every
 * state and on two machines, two of one title, delegates, tasks at each
 * stage, machines online and away, projects, pages, routines, a commit and
 * a file. The hub's own ranking is stood in by the words' order here.
 */
import type {
  FindAnswer,
  FindArtifact,
  FindChange,
  FindConversation,
  FindLiveState,
  FindResult,
  FindTask,
} from "@cawco/core/find";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { HttpResponse, http, type RequestHandler } from "msw";

const NOW = Date.now();
const COCKPIT = { id: "p-cockpit", name: "cockpit" };
const HARBOURLINE = { id: "p-harbourline", name: "Harbourline Bakery" };

const base = (id: string, title: string, ago: number) => ({
  id,
  handle: id,
  lastActivity: NOW - ago,
  matched: [],
  project: COCKPIT as { id: string; name: string } | null,
  score: 1,
  title,
});

const session = (
  id: string,
  title: string,
  state: FindLiveState,
  ago: number,
  more: Partial<FindConversation> = {}
): FindConversation => ({
  ...base(id, title, ago),
  kind: "conversation",
  instanceId: id,
  handle: `cockpit#${id}`,
  cwd: "/home/you/cockpit",
  dir: "cockpit",
  harness: "claude",
  children: { count: 0 },
  lastReport: null,
  machine: { id: "m-build", name: "build-box" },
  moments: [],
  parent: null,
  purpose: null,
  role: "session",
  sessionId: id,
  state,
  task: null,
  ...more,
});

const STUDIO = { id: "m-studio", name: "studio-mac" };

const task = (
  taskId: string,
  title: string,
  stage: string,
  stageKind: FindTask["stageKind"],
  ago: number
): FindTask => ({
  ...base(`p-cockpit:${taskId}`, title, ago),
  kind: "task",
  handle: taskId,
  taskId,
  stage,
  stageKind,
  todos: { done: 2, total: 5 },
});

const machine = (
  id: string,
  name: string,
  online: boolean,
  ago: number
): FindResult => ({
  ...base(id, name, ago),
  kind: "machine",
  handle: name,
  online,
  project: null,
});

const page = (
  id: string,
  title: string,
  more: Partial<FindArtifact>
): FindArtifact => ({
  ...base(id, title, 5 * HOUR_MS),
  kind: "artifact",
  artifactKind: "page",
  conversation: { id: "a1f0c3d2", title: "Fix tray chip overflow" },
  picksToMake: false,
  revision: 3,
  seen: true,
  ...more,
});

const change = (
  kind: FindChange["kind"],
  id: string,
  what: string,
  landed: boolean
): FindChange => ({
  ...base(id, what, 2 * HOUR_MS),
  kind,
  branch: "ws/58cd4b35",
  conversation: { id: "a1f0c3d2", title: "Fix tray chip overflow" },
  landed,
  what,
  workItemId: "w-31",
});

/** What a bare "@" offers, as the hub ranks it: what was last at work first. */
const FLEET: FindResult[] = [
  session("a1f0c3d2", "Fix tray chip overflow", "working", 20_000),
  session("5a167bde", "Orchestrate the release", "needs-you", 4 * MINUTE_MS, {
    children: { count: 6 },
  }),
  session("9d2c61b8", "Fix tray chip overflow", "sleeping", 6 * DAY_MS, {
    machine: STUDIO,
    harness: "codex",
  }),
  session(
    "b6292062",
    "Move the sign-in for stored transcripts onto the hub so a machine that was offline can still open its conversation",
    "idle",
    41 * MINUTE_MS,
    {
      role: "delegate",
      parent: { id: "5a167bde", title: "Orchestrate the release" },
    }
  ),
  task(
    "tsk-151",
    "Sign-in move for stored transcripts",
    "In progress",
    "active",
    3 * HOUR_MS
  ),
  session("c04e7719", "Wholesale order form", "idle", 5 * HOUR_MS, {
    project: HARBOURLINE,
    harness: "opencode",
    machine: { id: "m-nimbus", name: "nimbus-build-02" },
  }),
  machine("m-build", "build-box", true, 0),
  machine("m-studio", "studio-mac", false, 3 * DAY_MS),
  task(
    "tsk-142",
    "Tray chip overflow on a phone",
    "Review",
    "you",
    DAY_MS + HOUR_MS
  ),
  task("tsk-97", "Release health tiles", "Done", "done", 9 * DAY_MS),
];

/** What a kind's word widens the menu to: pages, routines, commits and files. */
const THINGS: FindResult[] = [
  page("art-release", "Release health", {}),
  page("art-heads", "Which head fits the phone page", {
    kind: "decision",
    picksToMake: true,
  }),
  page("art-canvas", "Where the sign-in move touches the hub", {
    artifactKind: "canvas",
    seen: false,
  }),
  {
    ...base("r-trim", "Unused skills and servers", 2 * DAY_MS),
    kind: "routine",
    enabled: true,
    lastOutcome: "ok",
    nextRun: NOW + 14 * HOUR_MS,
  },
  {
    ...base("r-nightly", "Nightly migration check", 11 * HOUR_MS),
    kind: "routine",
    enabled: true,
    lastOutcome: "failed",
    nextRun: NOW + 9 * HOUR_MS,
  },
  change("commit", "4be1c0a", "Tray chips wrap under one row", true),
  change(
    "file",
    "f-chip",
    "apps/dashboard/src/lib/components/ui/chip/chip.svelte",
    false
  ),
  {
    ...base("p-harbourline", "Harbourline Bakery", 5 * HOUR_MS),
    kind: "project",
    project: null,
  },
];

const SPACES = /\s+/u;

/** The hub's names: every word typed is in a result's title, its id or its machine; "page" widens to the rest. */
const answer = (q: string): FindAnswer => {
  const typed = q.trim().toLowerCase();
  const results =
    typed === "page"
      ? THINGS
      : FLEET.filter((one) =>
          typed
            .split(SPACES)
            .every((word) =>
              `${one.title} ${one.handle}`.toLowerCase().includes(word)
            )
        );
  return {
    coverage: { asked: false, machines: [] },
    leftOut: [],
    next: null,
    query: q,
    results,
    timing: { namesMs: 4, transcriptsMs: null },
  };
};

/** The hub's find, over these names. */
export const MENTIONS_HUB: RequestHandler[] = [
  http.get("*/api/find", ({ request }) =>
    HttpResponse.json(answer(new URL(request.url).searchParams.get("q") ?? ""))
  ),
];

/** The machines and projects those names are on, held as the page holds them once its board has come: two machines up, the studio's away. */
export async function holdPlaces(): Promise<void> {
  const { holdMachines } = await import("../stores/board.svelte");
  const { projectsState } = await import("../stores/projects.svelte");
  const { machine: held, project } = await import("../sidebar-fixture");
  holdMachines([
    held("m-build", "build-box", "linux-x64", "online", NOW),
    held("m-studio", "studio-mac", "darwin-arm64", "offline", NOW),
    held("m-nimbus", "nimbus-build-02", "linux-x64", "online", NOW),
  ]);
  // Each at its own folder, which its hue is read off.
  const at = (id: string, name: string, on: string, path: string) => {
    const row = project([id, name, null, on], NOW);
    return { ...row, places: row.places.map((place) => ({ ...place, path })) };
  };
  projectsState.projects = [
    at(COCKPIT.id, COCKPIT.name, "m-build", "/home/you/cockpit"),
    at(HARBOURLINE.id, HARBOURLINE.name, "m-nimbus", "/home/you/harbourline"),
  ];
  projectsState.projectsRead = true;
}
