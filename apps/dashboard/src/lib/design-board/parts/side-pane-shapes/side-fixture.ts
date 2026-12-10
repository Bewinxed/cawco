/**
 * What the conversation in front has besides its conversation, for the
 * session pane's shapes (side-pane-live.svelte): the parts fleet's open
 * session, "Move the sidebar onto the kit's row grid and glyphs" (fleet.ts
 * `SESSIONS.working`), its preview, the five files it changed with their
 * text before and after, its plan, its three delegates, its pull request
 * and its checks, and the three artifacts it made; and a quiet session's,
 * one file changed and a plan, nothing else yet.
 */
import type { ArtifactSummary } from "@cawco/core/protocol";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import type {
  ChangedFile,
  SessionSideData,
} from "#lib/cawco/session-side/side-data.js";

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

const CHANGES: ChangedFile[] = [
  {
    path: `${APP}/SessionRow.svelte`,
    added: 9,
    removed: 4,
    before: ROW_BEFORE,
    after: ROW_AFTER,
  },
  {
    path: `${APP}/rail-columns.ts`,
    added: 16,
    removed: 0,
    before: "",
    after: COLUMNS_AFTER,
  },
  {
    path: `${APP}/tree-lines.ts`,
    added: 4,
    removed: 5,
    before: TREE_BEFORE,
    after: TREE_AFTER,
  },
  {
    path: `${APP}/home/GroupParent.svelte`,
    added: 1,
    removed: 1,
    before: GROUP_BEFORE,
    after: GROUP_AFTER,
  },
  {
    path: `${APP}/Sidebar.svelte`,
    added: 2,
    removed: 6,
    before: SIDEBAR_BEFORE,
    after: SIDEBAR_AFTER,
  },
];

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

/** The session in front: every kind of thing it has. */
export const FULL: SessionSideData = {
  preview: {
    title: "Sidebar rows on the kit's grid",
    address: "stage.cockpit.local/sidebar/rows",
  },
  changes: CHANGES,
  plan: [
    {
      id: "s1",
      text: "Read where the rows are drawn today",
      status: "completed",
      children: [],
    },
    {
      id: "s2",
      text: "Put the rail's geometry in railColumns",
      status: "completed",
      children: [],
    },
    {
      id: "s3",
      text: "Move Recent and Projects onto it",
      status: "completed",
      children: [],
    },
    {
      id: "s4",
      text: "Open the pull request",
      status: "completed",
      children: [],
    },
    {
      id: "s5",
      text: "Check the phone's sheet at a finger's height",
      status: "in_progress",
      children: [
        {
          id: "s5a",
          text: "Measure every row's lead and end at 390px",
          status: "in_progress",
          children: [],
        },
      ],
    },
    {
      id: "s6",
      text: "Settle how the machines list marks its rows",
      status: "pending",
      children: [],
    },
  ],
  delegates: [
    {
      id: "d-measure",
      agent: "claude",
      status: "live",
      title: "Measure the sidebar's rows on the phone's sheet at 390px",
      said: "Working for 6 minutes",
    },
    {
      id: "d-hand-rolled",
      agent: "codex",
      status: "live",
      title: "Find every hand-rolled row outside the sidebar",
      said: "Working for 12 minutes",
    },
    {
      id: "d-lead-grid",
      agent: "claude",
      status: "done",
      title: "Read the kit's lead grid and report its columns",
      said: "Reported 24 minutes ago",
    },
  ],
  pulls: [
    {
      number: 1287,
      repo: "bewinxed/cockpit",
      title: "Move the sidebar onto the kit's row grid",
      branch: "cawco/sidebar-row-grid",
      base: "main",
      state: "open",
      checks: [
        { name: "check / biome", state: "passed" },
        { name: "check / golar lint", state: "passed" },
        { name: "check / types", state: "passed" },
        { name: "check / knip", state: "passed" },
        { name: "test:binary / smoke", state: "running" },
      ],
    },
  ],
  artifacts: [
    artifact(
      "ar-rows",
      "component",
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
  ],
};

/** A quiet session: one file changed and a plan under way, nothing else yet. */
export const QUIET: SessionSideData = {
  preview: null,
  changes: [CHANGES[3] as ChangedFile],
  plan: [
    {
      id: "q1",
      text: "Find where the folder rows pad their lead",
      status: "completed",
      children: [],
    },
    {
      id: "q2",
      text: "Drop the restyle from GroupParent",
      status: "in_progress",
      children: [],
    },
    {
      id: "q3",
      text: "Run the checks",
      status: "pending",
      children: [],
    },
  ],
  delegates: [],
  pulls: [],
  artifacts: [],
};
