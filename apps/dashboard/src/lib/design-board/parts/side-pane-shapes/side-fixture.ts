/**
 * What the conversation in front has besides its conversation, for the
 * session pane's graph (side-pane-live.svelte), as the hub and its machine
 * would answer it: the parts fleet's open session, "Move the sidebar onto
 * the kit's row grid and glyphs" (fleet.ts `SESSIONS.working`), the five
 * files its folder changed with their text before and after, its pull
 * request and its checks, its plan, its three delegates, the three
 * artifacts it made and the four attachments its conversation carried (a
 * picture, a pasted text, a notes file the hub serves, and a runbook whose
 * bytes the hub never held); and a quiet session's, one file changed and a
 * plan under way, nothing else yet.
 */
import type { SessionPlan } from "@cawco/core/plan";
import type {
  ArtifactSummary,
  SessionAttachments,
  WorkItemSummary,
} from "@cawco/core/protocol";
import type {
  FolderChanges,
  FolderFileSides,
} from "@cawco/core/session/controls";
import type { SessionPull } from "@cawco/core/session-pulls";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { hub } from "#lib/platform/hub.js";
import statusRows from "../../../cawco/transcript/block-fixtures/status-rows-24-light.png?url";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();

const ROW_BEFORE = `<script lang="ts">
  import SessionMark from "./SessionMark.svelte";

  let { agent, status, title, age, href } = $props();
</script>

<a
  class="flex items-center gap-space-2 py-space-1 pl-space-3 pr-space-3"
  {href}
>
  <SessionMark {agent} {status} />
  <span class="flex-auto truncate">{title}</span>
  <span class="num type-meta">{age}</span>
</a>
`;

const ROW_AFTER = `<script lang="ts">
  import SessionMark from "./SessionMark.svelte";
  import { railColumns } from "./rail-columns";

  let { agent, status, title, age, href, depth = 0 } = $props();
</script>

<a
  class="grid items-center"
  style:grid-template-columns={railColumns(depth)}
  {href}
>
  <span aria-hidden="true"></span>
  <SessionMark {agent} {status} />
  <span class="min-w-0 truncate">{title}</span>
  <span class="num type-meta text-tx-2">{age}</span>
</a>
`;

const COLUMNS_AFTER = `/** The rail's row: a lead column, the words, and the end column. */
export const RAIL_ROW = {
  /** The lead column: a mark's box and the gap after it. */
  lead: "var(--spacing-mark-tile)",
  gap: "var(--spacing-space-2)",
  /** The words take the rest and never push the end column. */
  words: "minmax(0, 1fr)",
  /** The end column: the age, as wide as the widest in the tree. */
  end: "max-content",
} as const;

export function railColumns(depth: number): string {
  const indent = \`calc(\${depth} * (\${RAIL_ROW.lead} + \${RAIL_ROW.gap}))\`;
  return [indent, RAIL_ROW.lead, RAIL_ROW.words, RAIL_ROW.end].join(" ");
}
`;

const TREE_BEFORE = `const MARK = 20;
const GAP = 8;

export function tickEnd(depth: number): number {
  return depth * (MARK + GAP) + MARK / 2;
}
`;

const TREE_AFTER = `import { RAIL_ROW } from "./rail-columns";

export function tickEnd(depth: number): string {
  return \`calc(\${depth} * (\${RAIL_ROW.lead} + \${RAIL_ROW.gap}) - \${RAIL_ROW.gap})\`;
}
`;

const GROUP_BEFORE = `<Sidebar.MenuButton class="ps-space-3">
  <IconFolder />
  <span class="truncate">{project.name}</span>
</Sidebar.MenuButton>
`;

const GROUP_AFTER = `<Sidebar.MenuButton>
  <IconFolder />
  <span class="truncate">{project.name}</span>
</Sidebar.MenuButton>
`;

const SIDEBAR_BEFORE = `<div class="flex flex-col gap-space-1 px-space-2">
  <RecentRows />
</div>
<div class="flex flex-col gap-space-2 px-space-3">
  <ProjectRows />
</div>
`;

const SIDEBAR_AFTER = `<RecentRows />
<ProjectRows />
`;

const APP = "apps/dashboard/src/lib/cawco";

interface FileFixture {
  added: number;
  after: string;
  before: string;
  path: string;
  removed: number;
  status: "added" | "modified";
}

const FILES: FileFixture[] = [
  {
    path: `${APP}/SessionRow.svelte`,
    status: "modified",
    added: 9,
    removed: 4,
    before: ROW_BEFORE,
    after: ROW_AFTER,
  },
  {
    path: `${APP}/rail-columns.ts`,
    status: "added",
    added: 16,
    removed: 0,
    before: "",
    after: COLUMNS_AFTER,
  },
  {
    path: `${APP}/tree-lines.ts`,
    status: "modified",
    added: 4,
    removed: 5,
    before: TREE_BEFORE,
    after: TREE_AFTER,
  },
  {
    path: `${APP}/home/GroupParent.svelte`,
    status: "modified",
    added: 1,
    removed: 1,
    before: GROUP_BEFORE,
    after: GROUP_AFTER,
  },
  {
    path: `${APP}/Sidebar.svelte`,
    status: "modified",
    added: 2,
    removed: 6,
    before: SIDEBAR_BEFORE,
    after: SIDEBAR_AFTER,
  },
];

/** The folder's changes as its machine answers them (`CONTROL_FOLDER_CHANGES`). */
export const changesOf = (quiet: boolean): FolderChanges => ({
  repo: true,
  base: "9f3c2e1a7b",
  against: "origin/main",
  branch: "cawco/sidebar-row-grid",
  files: (quiet ? FILES.slice(3, 4) : FILES).map(
    ({ path, status, added, removed }) => ({ path, status, added, removed })
  ),
});

/** One file's two sides as its machine answers them (`CONTROL_FOLDER_FILE_SIDES`). */
export const sidesOf = (path: string): FolderFileSides => {
  const file = FILES.find((one) => one.path === path);
  return {
    binary: false,
    before: file?.before ?? "",
    after: file?.after ?? "",
  };
};

/** The file the diff scene opens. */
export const DIFF_PATH = FILES[0]?.path ?? "";

const artifact = (
  id: string,
  kind: ArtifactSummary["kind"],
  title: string,
  age: number,
  more: Partial<ArtifactSummary> = {}
): ArtifactSummary => ({
  ask: "",
  createdAt: ago(age),
  does: kind === "page" ? "pick" : "judge",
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

/** The artifacts it made, newest first, as the hub lists them (`listFiles`). */
export const ARTIFACTS: ArtifactSummary[] = [
  artifact(
    "ar-rows",
    "preview",
    "Sidebar rows on the kit's grid",
    18 * MINUTE_MS,
    {
      pending: {
        pending: [{ kind: "answers", answered: 0, asked: 1 }],
        raisedAt: now - 11 * MINUTE_MS,
      },
      waiting: true,
    }
  ),
  artifact(
    "ar-measure",
    "page",
    "Row x before and after, at 1440",
    34 * MINUTE_MS
  ),
  artifact("ar-sheet", "browser", "The sidebar sheet at 390px", HOUR_MS),
];

/** The notes file the agent attached, as the hub serves its bytes (`/api/files/<sha256>`). */
export const NOTES_REF = hubPath(
  hub.api.files({
    hash: "5f1c0a9e7d3b42c8a6e1f0b9d2c4e7a1835b6c9d0e2f4a7b1c3d5e8f0a2b4c6d",
  })
);
export const NOTES = `# Rail spacing

Every row in Recent and Projects reads railColumns(depth).

- lead column: 28px, the mark centred in it
- tick ends one gap before the tile it reaches
- age column holds its x at 244 on every row

Open: the machines list draws a status dot, not a mark.
`;

/** What its conversation carried, as the hub lists it (`listAttachments`). */
export const ATTACHMENTS: SessionAttachments = {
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
      ref: NOTES_REF,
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

const step = (
  id: string,
  content: string,
  status: SessionPlan["steps"][number]["status"],
  depth = 0
): SessionPlan["steps"][number] => ({
  id: `note-${id}`,
  task: "",
  words: content,
  content,
  status,
  depth,
});

/** Its plan, as the hub's snapshot holds it. */
export const planOf = (quiet: boolean): SessionPlan => ({
  source: "cawco",
  steps: quiet
    ? [
        step(
          "0000000a",
          "Find where the folder rows pad their lead",
          "completed"
        ),
        step("0000000b", "Drop the restyle from GroupParent", "in_progress"),
        step("0000000c", "Run the checks", "pending"),
      ]
    : [
        step("00000001", "Read where the rows are drawn today", "completed"),
        step("00000002", "Put the rail's geometry in railColumns", "completed"),
        step("00000003", "Move Recent and Projects onto it", "completed"),
        step("00000004", "Open the pull request", "completed"),
        step(
          "00000005",
          "Check the phone's sheet at a finger's height",
          "in_progress"
        ),
        step(
          "00000006",
          "Measure every row's lead and end at 390px",
          "in_progress",
          1
        ),
        step(
          "00000007",
          "Settle how the machines list marks its rows",
          "pending"
        ),
      ],
});

/** The pull request its changes go to. */
export const PULLS: SessionPull[] = [
  {
    url: "https://github.com/bewinxed/cockpit/pull/1287",
    ref: "#1287",
    repo: "bewinxed/cockpit",
    title: "Move the sidebar onto the kit's row grid",
    state: "open",
    checks: "pending",
    problem: null,
    ownedAt: now - 40 * MINUTE_MS,
  },
];

/** Its three delegates, two at work and one that reported. */
export const delegatesOf = (parent: string): WorkItemSummary[] =>
  [
    [
      "wi-side-measure",
      "Measure the sidebar's rows on the phone's sheet at 390px",
      "running",
      6,
    ],
    [
      "wi-side-rows",
      "Find every hand-rolled row outside the sidebar",
      "running",
      12,
    ],
    [
      "wi-side-grid",
      "Read the kit's lead grid and report its columns",
      "done",
      24,
    ],
  ].map(([id, title, state, minutes]) => ({
    id: String(id),
    instanceId: `ds-${String(id)}`,
    parentInstanceId: parent,
    title: String(title),
    state: state as WorkItemSummary["state"],
    createdAt: now - Number(minutes) * MINUTE_MS - 10 * MINUTE_MS,
    endedAt: state === "done" ? now - Number(minutes) * MINUTE_MS : null,
    firstLines: { brief: String(title), result: "", error: "" },
    machinePaused: null,
    stalled: null,
    queued: null,
    checkQueue: null,
  }));
