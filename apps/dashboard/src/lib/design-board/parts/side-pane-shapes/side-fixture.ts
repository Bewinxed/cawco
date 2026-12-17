/**
 * What the conversation in front has besides its conversation, for the
 * session pane's graph (side-pane-live.svelte), as the hub and its machine
 * would answer it: the parts fleet's open session, "Move the sidebar onto
 * the kit's row grid and glyphs" (fleet.ts `SESSIONS.working`), the five
 * files its folder changed with their text before and after, its pull
 * request and its checks, its plan, its three delegates and the three
 * artifacts it made (what its conversation carried is files-fixture's
 * `CARRIED`); and a quiet session's, one file changed and a plan under
 * way, nothing else yet.
 */
import { PICTURE_VIEW } from "@cawco/core/artifact-picture";
import type { SessionPlan } from "@cawco/core/plan";
import type {
  ArtifactSummary,
  ArtifactThumbnail,
  WorkItemSummary,
} from "@cawco/core/protocol";
import type {
  FolderChanges,
  FolderFileSides,
} from "@cawco/core/session/controls";
import type { SessionPull } from "@cawco/core/session-pulls";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type RequestHandler } from "msw";
import { hub } from "#lib/platform/hub.js";
import measureDark from "./pictures/row-x-dark.png?url";
import measureLight from "./pictures/row-x-light.png?url";
import rowsDark from "./pictures/sidebar-rows-dark.png?url";
import rowsLight from "./pictures/sidebar-rows-light.png?url";
import sheet from "./pictures/sidebar-sheet.png?url";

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

/**
 * A long change: the sidebar's tree rewritten whole, a few hundred lines
 * either side, for the review's long diff.
 */
const TREE_LONG_BEFORE = Array.from(
  { length: 180 },
  (_, i) =>
    `  const row${i} = rows[${i}] ?? null; // depth ${i % 4}, ${i % 3 === 0 ? "folder" : "session"}`
).join("\n");
const TREE_LONG_AFTER = Array.from({ length: 210 }, (_, i) =>
  i % 5 === 0
    ? `  const lead${i} = railColumns(${i % 4}); // the lead column at depth ${i % 4}`
    : `  const row${i} = rows[${i}] ?? null; // depth ${i % 4}, ${i % 3 === 0 ? "folder" : "session"}`
).join("\n");

/** Where a large change set's files stand, by folder, and what each is called. */
const BIG_FOLDERS: [string, string[]][] = [
  [
    `${APP}/sidebar`,
    [
      "SidebarTree.svelte",
      "SidebarHead.svelte",
      "SidebarFoot.svelte",
      "RecentRows.svelte",
      "ProjectRows.svelte",
      "MachineRows.svelte",
      "row-grid.ts",
      "row-depth.ts",
      "sidebar-keys.svelte.ts",
      "sidebar-scroll.ts",
    ],
  ],
  [
    `${APP}/home`,
    [
      "GroupParent.svelte",
      "GroupChild.svelte",
      "HomeRail.svelte",
      "HomeTiles.svelte",
      "tile-order.ts",
    ],
  ],
  [
    `${APP}/transcript`,
    [
      "MessageRow.svelte",
      "ToolGroup.svelte",
      "Delegate.svelte",
      "SystemLine.svelte",
      "turn-lead.ts",
      "who-mark.svelte",
    ],
  ],
  [
    "apps/dashboard/src/lib/components/ui/row",
    ["row.svelte", "row-list.svelte", "row-cells.ts", "row.stories.ts"],
  ],
  [
    "apps/dashboard/src/lib/tokens",
    ["theme.css", "variants.css", "dot-matrix.css"],
  ],
  [
    "packages/core/src/words",
    ["sidebar.ts", "rail.ts", "home.ts", "machines.ts"],
  ],
  [
    "packages/core/src",
    ["rail-columns.ts", "tree-depth.ts", "session-order.ts"],
  ],
  [
    "apps/dashboard/src/routes/dev/sidebar-rows",
    ["+page.svelte", "+page.ts", "fixtures.ts"],
  ],
  ["design", ["DESIGN.md"]],
  ["apps/dashboard/.impeccable/surfaces", ["sidebar.md", "home.md"]],
];

/** A large change set: forty-odd files across the app, one of them rewritten long. */
const BIG: FileFixture[] = BIG_FOLDERS.flatMap(([folder, names], f) =>
  names.map((name, n): FileFixture => {
    const path = `${folder}/${name}`;
    if (name === "SidebarTree.svelte") {
      return {
        path,
        status: "modified",
        added: 210,
        removed: 180,
        before: TREE_LONG_BEFORE,
        after: TREE_LONG_AFTER,
      };
    }
    const added = ((f * 7 + n * 3) % 11) + 1;
    const removed = (f * 5 + n * 2) % 7;
    const before = Array.from(
      { length: 6 + removed },
      (_, i) => `// ${name}: line ${i + 1} as it stood`
    ).join("\n");
    const after = Array.from({ length: 6 + added }, (_, i) =>
      i < 6
        ? `// ${name}: line ${i + 1} as it stood`
        : `// ${name}: line ${i + 1}, on the row grid`
    ).join("\n");
    return {
      path,
      status: (f + n) % 9 === 0 ? "added" : "modified",
      added,
      removed: (f + n) % 9 === 0 ? 0 : removed,
      before: (f + n) % 9 === 0 ? "" : before,
      after,
    };
  })
);

/** Which change set the folder answers with: the working session's, a quiet one's, a large one, or none against its base. */
export type ChangeSet = "working" | "quiet" | "big" | "clean";
const SETS: Record<ChangeSet, FileFixture[]> = {
  working: FILES,
  quiet: FILES.slice(3, 4),
  big: BIG,
  clean: [],
};

/** The folder's changes as its machine answers them (`CONTROL_FOLDER_CHANGES`). */
export const changesOf = (set: ChangeSet): FolderChanges => ({
  repo: true,
  base: "9f3c2e1a7b",
  against: "origin/main",
  branch: "cawco/sidebar-row-grid",
  files: SETS[set].map(({ path, status, added, removed }) => ({
    path,
    status,
    added,
    removed,
  })),
});

/** One file's two sides as its machine answers them (`CONTROL_FOLDER_FILE_SIDES`). */
export const sidesOf = (path: string): FolderFileSides => {
  const file = [...FILES, ...BIG].find((one) => one.path === path);
  return {
    binary: false,
    before: file?.before ?? "",
    after: file?.after ?? "",
  };
};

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

/** A page's picture, drawn in both schemes at the hub's own size (core `PICTURE_VIEW`). */
const PAGE_PICTURE: ArtifactThumbnail = {
  at: "1",
  single: false,
  ...PICTURE_VIEW,
};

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
      thumbnail: PAGE_PICTURE,
      waiting: true,
    }
  ),
  artifact(
    "ar-measure",
    "page",
    "Row x before and after, at 1440",
    34 * MINUTE_MS,
    { thumbnail: PAGE_PICTURE }
  ),
  artifact("ar-sheet", "browser", "The sidebar sheet at 390px", HOUR_MS, {
    thumbnail: { at: "1", single: true, width: 390, height: 844 },
  }),
];

/** Each artifact's picture in each scheme, at the size the hub draws one (core `PICTURE_VIEW`), or the phone's screen a remote browser showed. */
const PICTURES: Record<string, Record<"dark" | "light", string>> = {
  "ar-rows": { light: rowsLight, dark: rowsDark },
  "ar-measure": { light: measureLight, dark: measureDark },
  "ar-sheet": { light: sheet, dark: sheet },
};

/** The hub's route an artifact's picture is served at, answered for each above. */
export const PICTURES_OF: RequestHandler[] = Object.entries(PICTURES).flatMap(
  ([artifactId, picture]) =>
    (["light", "dark"] as const).map((scheme) =>
      http.get(
        `*${hubPath(hub.api.artifacts({ artifact: artifactId }).thumbnail({ scheme }))}`,
        async () =>
          HttpResponse.arrayBuffer(
            await (await fetch(picture[scheme])).arrayBuffer(),
            { headers: { "content-type": "image/png" } }
          )
      )
    )
);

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
    review: null,
    problem: null,
    movedAt: null,
    head: null,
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
