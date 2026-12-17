/**
 * What a session's folder changed, as the hub answers it for the pane's
 * graph (side-pane-live.svelte): each file's text before and after, made
 * into the patch git prints for it. The working session's five files, a
 * quiet one's one; forty-odd across the app, one rewritten long; the 53
 * skills an agent added; and a change to 844 files across this app,
 * some gone, some new, some moved, a lockfile among them.
 */
import { PROJECT_SKILLS } from "@cawco/core/claude-dirs";
import { editScript, linesOf } from "@cawco/core/line-diff";
import type {
  FolderChangedFile,
  FolderFileSides,
  FolderPatch,
  SessionChanges,
} from "@cawco/core/session/controls";
import keptSplitSource from "../../../cawco/side/kept-split.svelte.ts?raw";
import sideSheetSource from "../../../cawco/side/SideSheet.svelte?raw";
import diffViewSource from "../../../components/features/DiffView.svelte?raw";

/** One file of a change: its text on either side, empty where it has none. */
interface FileFixture {
  after: string;
  before: string;
  from?: string;
  path: string;
}

const ROW_BEFORE = `<script lang="ts">
  import SessionMark from "./SessionMark.svelte";

  let { agent, status, title, age, href } = $props();
</script>

<a
  class="flex items-center gap-items py-inside pl-inset pr-inset"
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
  gap: "var(--spacing-items)",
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

const GROUP_BEFORE = `<Sidebar.MenuButton class="ps-inset">
  <IconFolder />
  <span class="truncate">{project.name}</span>
</Sidebar.MenuButton>
`;

const GROUP_AFTER = `<Sidebar.MenuButton>
  <IconFolder />
  <span class="truncate">{project.name}</span>
</Sidebar.MenuButton>
`;

const SIDEBAR_BEFORE = `<div class="flex flex-col gap-inside px-items">
  <RecentRows />
</div>
<div class="flex flex-col gap-items px-inset">
  <ProjectRows />
</div>
`;

const SIDEBAR_AFTER = `<RecentRows />
<ProjectRows />
`;

const APP = "apps/dashboard/src/lib/cawco";

const FILES: FileFixture[] = [
  {
    path: `${APP}/SessionRow.svelte`,
    before: ROW_BEFORE,
    after: ROW_AFTER,
  },
  {
    path: `${APP}/rail-columns.ts`,
    before: "",
    after: COLUMNS_AFTER,
  },
  {
    path: `${APP}/tree-lines.ts`,
    before: TREE_BEFORE,
    after: TREE_AFTER,
  },
  {
    path: `${APP}/home/GroupParent.svelte`,
    before: GROUP_BEFORE,
    after: GROUP_AFTER,
  },
  {
    path: `${APP}/Sidebar.svelte`,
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
      before: (f + n) % 9 === 0 ? "" : before,
      after,
    };
  })
);

/* ------------------------------------------------------------ 53 new skills */

const SKILLS: Record<string, number> = {
  anatomy: 173,
  animate: 213,
  "animate-expo": 267,
  "animation-performance": 226,
  "animation-vocabulary": 183,
  "apple-app-intents": 416,
  "apple-design": 291,
  "apple-hig-command-palette": 486,
  "apple-hig-empty-states": 260,
  "apple-hig-feedback-status": 335,
  "apple-hig-search-filtering": 249,
  "apple-hig-settings": 306,
  "apple-hig-sf-symbols": 394,
  "apple-hig-toolbars": 319,
  "apple-hig-typography": 406,
  "apple-web-app": 87,
  "ask-sonner": 92,
  "choosing-preview-libraries": 36,
  "clean-copy": 118,
  clearshot: 204,
  "color-principles": 141,
  daisyui: 98,
  "decision-page": 164,
  "defensive-css": 187,
  "design-explore": 112,
  "design-graph": 138,
  "design-pipeline": 96,
  "design-system": 121,
  "drawing-svg-lines": 74,
  "effect-ts": 33,
  elysiajs: 152,
  "emil-design-eng": 402,
  "figma-sync": 61,
  gestures: 171,
  hairline: 28,
  humanizer: 133,
  "inline-block": 159,
  "interface-craft": 244,
  "make-interfaces-feel-better": 147,
  "mobile-native": 198,
  "modern-css": 226,
  "motivated-ui": 71,
  "pixel-to-motion": 89,
  "practical-typography": 262,
  "redesigning-ui": 114,
  "rive-skills": 302,
  "shape-first": 83,
  show: 39,
  "svelte-house-rules": 217,
  "tailwind-best-practices": 173,
  "transitions-dev": 331,
  "ui-observer": 24,
  "write-swift": 188,
};

/** What a skill says, line by line: its parts in turn until it is as long as it is. */
const SKILL_LINES = [
  "Start from the thing the person is doing, then pick the smallest part that does it.",
  "",
  "- Say what changed where the person is looking, in the words on the screen.",
  "- Keep one primary action on a surface; the rest stand quiet beside it.",
  "- Read every state the code can reach before you call it done.",
  "",
  "| Part | When | Value |",
  "| --- | --- | --- |",
  "| Row | A list the person scans | 44 px under a finger, 32 px under a pointer |",
  "| Sheet | A task that keeps its place | Opens on the stop it was left at |",
  "",
  "```css",
  ".row { min-block-size: 44px; }",
  "```",
  "",
];
const skillOf = (name: string, lines: number): string => {
  const title = name.replaceAll("-", " ");
  const said = [
    "---",
    `name: ${name}`,
    `description: Use when designing or building ${title}: what it is for, the parts it takes, and how to check it once it is drawn.`,
    "---",
    "",
    `# ${title.slice(0, 1).toUpperCase()}${title.slice(1)}`,
    "",
  ];
  for (let at = 0; said.length < lines; at += 1) {
    const turn = at % (SKILL_LINES.length + 1);
    said.push(
      turn === 0
        ? `## Step ${Math.floor(at / (SKILL_LINES.length + 1)) + 1}`
        : (SKILL_LINES[turn - 1] ?? "")
    );
  }
  return `${said.slice(0, lines).join("\n")}\n`;
};
const SKILL_FILES: FileFixture[] = Object.entries(SKILLS).map(
  ([name, lines]) => ({
    path: `${PROJECT_SKILLS}/${name}/SKILL.md`,
    before: "",
    after: skillOf(name, lines),
  })
);

/* -------------------------------------------------------- 844 changed files */

/** The folders a wide refactor of this app reaches, and what their files are about. */
const REACHED: [string, string][] = [
  ["apps/dashboard/src/lib/cawco/accounts", "Account"],
  ["apps/dashboard/src/lib/cawco/artifacts", "Artifact"],
  ["apps/dashboard/src/lib/cawco/board", "Board"],
  ["apps/dashboard/src/lib/cawco/composer", "Composer"],
  ["apps/dashboard/src/lib/cawco/composer/chips", "Chip"],
  ["apps/dashboard/src/lib/cawco/config", "Config"],
  ["apps/dashboard/src/lib/cawco/config/editors", "Editor"],
  ["apps/dashboard/src/lib/cawco/connect", "Connect"],
  ["apps/dashboard/src/lib/cawco/decisions", "Decision"],
  ["apps/dashboard/src/lib/cawco/decisions/views", "Group"],
  ["apps/dashboard/src/lib/cawco/files", "File"],
  ["apps/dashboard/src/lib/cawco/find", "Find"],
  ["apps/dashboard/src/lib/cawco/graph", "Graph"],
  ["apps/dashboard/src/lib/cawco/graph/tune", "Tune"],
  ["apps/dashboard/src/lib/cawco/home", "Home"],
  ["apps/dashboard/src/lib/cawco/plan", "Plan"],
  ["apps/dashboard/src/lib/cawco/preview", "Preview"],
  ["apps/dashboard/src/lib/cawco/preview/browser", "Browser"],
  ["apps/dashboard/src/lib/cawco/project", "Project"],
  ["apps/dashboard/src/lib/cawco/project/settings", "Setting"],
  ["apps/dashboard/src/lib/cawco/routines", "Routine"],
  ["apps/dashboard/src/lib/cawco/session-side", "Side"],
  ["apps/dashboard/src/lib/cawco/side", "Split"],
  ["apps/dashboard/src/lib/cawco/spawn", "Spawn"],
  ["apps/dashboard/src/lib/cawco/tasks", "Task"],
  ["apps/dashboard/src/lib/cawco/transcript", "Message"],
  ["apps/dashboard/src/lib/cawco/transcript/tools", "Tool"],
  ["apps/dashboard/src/lib/cawco/updates", "Update"],
  ["apps/dashboard/src/lib/cawco/usage", "Usage"],
  ["apps/dashboard/src/lib/cawco/workspace", "Pane"],
  ["apps/dashboard/src/lib/components/ui/button", "Button"],
  ["apps/dashboard/src/lib/components/ui/dialog", "Dialog"],
  ["apps/dashboard/src/lib/components/ui/menu", "Menu"],
  ["apps/dashboard/src/lib/components/ui/row", "Row"],
  ["apps/dashboard/src/lib/components/ui/sheet", "Sheet"],
  ["packages/core/src/words", "words"],
  ["packages/hub/src/routes", "route"],
];
/** What a file of one of them is. */
const PARTS = [
  "Actions.svelte",
  "Card.svelte",
  "Card.stories.ts",
  "Chip.svelte",
  "Details.svelte",
  "Empty.svelte",
  "Field.svelte",
  "Foot.svelte",
  "Frame.svelte",
  "Glyph.svelte",
  "Head.svelte",
  "Head.stories.ts",
  "Hint.svelte",
  "List.svelte",
  "List.stories.ts",
  "Menu.svelte",
  "Panel.svelte",
  "Row.svelte",
  "Row.stories.ts",
  "State.svelte.ts",
  "Summary.svelte",
  "Tile.svelte",
  "fixture.ts",
];
const WIDE = 844;
const SOURCES = REACHED.flatMap(([folder, about]) =>
  PARTS.map((part) => `${folder}/${about}${part}`)
);

/** The texts the wide change edits, each a source of this app's. */
const STOCK = [diffViewSource, keptSplitSource, sideSheetSource].map(linesOf);
/** What the change renames, line by line where it reaches. */
const RENAMES: [RegExp, string][] = [
  [/\bgap\b/gu, "items"],
  [/\bconst\b/gu, "let"],
  [/\bthe\b/gu, "its"],
  [/\bwidth\b/gu, "inlineSize"],
  [/\bheight\b/gu, "blockSize"],
];
const edited = (line: string): string =>
  RENAMES.reduce((text, [from, to]) => text.replace(from, to), line);

const wideFile = (path: string, at: number): FileFixture => {
  const stock = STOCK[at % STOCK.length] ?? [];
  // A window on the stock, and runs of its lines edited and added to: sizes
  // as a wide refactor's are, most small, one in thirty long.
  const size = at % 30 === 7 ? 620 : 80 + ((at * 37) % 260);
  const from = (at * 53) % Math.max(1, stock.length - size);
  const before = stock.slice(from, from + size);
  if (at % 41 === 5) {
    return { path, before: before.join(""), after: "" };
  }
  if (at % 11 === 3) {
    const lines = 20 + ((at * 71) % 620);
    return {
      path,
      before: "",
      after: [...stock, ...stock].slice(0, lines).join(""),
    };
  }
  if (at % 67 === 11) {
    const text = before.join("");
    return {
      path,
      from: path.replace("/lib/", "/old/"),
      before: text,
      after: text,
    };
  }
  const every = at % 30 === 7 ? 4 : 11 + (at % 40);
  const after = before.flatMap((line, n) => {
    if (n % every < 3 && n > 4) {
      return n % 3 === 0 ? [edited(line), edited(line)] : [edited(line)];
    }
    return [line];
  });
  return { path, before: before.join(""), after: after.join("") };
};
const WIDE_FILES: FileFixture[] = [
  ...SOURCES.slice(0, WIDE - 1).map(wideFile),
  {
    path: "bun.lock",
    before: (STOCK[0] ?? []).join(""),
    after: (STOCK[0] ?? []).map(edited).join(""),
  },
];

/* ------------------------------------------------------------ as git says it */

const CONTEXT = 3;

interface DiffLine {
  mark: " " | "+" | "-";
  text: string;
}

/** Every line of both sides, in the order a unified diff has them. */
function diffLines(before: string[], after: string[]): DiffLine[] {
  const { addedAt, removedAt } = editScript(before, after);
  const added = new Set(addedAt);
  const removed = new Set(removedAt);
  const lines: DiffLine[] = [];
  let a = 0;
  let b = 0;
  while (a < before.length || b < after.length) {
    if (removed.has(a)) {
      lines.push({ mark: "-", text: before[a] ?? "" });
      a += 1;
    } else if (added.has(b)) {
      lines.push({ mark: "+", text: after[b] ?? "" });
      b += 1;
    } else {
      lines.push({ mark: " ", text: before[a] ?? "" });
      a += 1;
      b += 1;
    }
  }
  return lines;
}

/** One line as a patch has it, and what git says after one that ends with no newline. */
const patchLine = ({ mark, text }: DiffLine): string =>
  `${mark}${text}${text.endsWith("\n") ? "" : "\n\\ No newline at end of file\n"}`;

/** The hunks between two texts, as `git diff -U3` prints them. */
function hunksOf(before: string[], after: string[]): string {
  const lines = diffLines(before, after);
  const near = lines.map((_, place) =>
    lines
      .slice(Math.max(0, place - CONTEXT), place + CONTEXT + 1)
      .some(({ mark }) => mark !== " ")
  );
  let out = "";
  let oldAt = 1;
  let newAt = 1;
  let at = 0;
  while (at < lines.length) {
    const next = near.indexOf(!near[at], at);
    const run = lines.slice(at, next < 0 ? undefined : next);
    const olds = run.filter(({ mark }) => mark !== "+").length;
    const news = run.filter(({ mark }) => mark !== "-").length;
    if (near[at]) {
      out += `@@ -${olds ? oldAt : oldAt - 1},${olds} +${news ? newAt : newAt - 1},${news} @@\n${run.map(patchLine).join("")}`;
    }
    oldAt += olds;
    newAt += news;
    at += run.length;
  }
  return out;
}

/** A word for what a text holds, as a digest is: another for any other text. */
const digestOf = (text: string): string => {
  let hash = 5381;
  for (let at = 0; at < text.length; at += 1) {
    hash = (hash * 33 + text.charCodeAt(at)) % 4_294_967_291;
  }
  return `100644:${hash.toString(16)}`;
};

function changedFile({
  path,
  from,
  before,
  after,
}: FileFixture): FolderChangedFile {
  const old = linesOf(before);
  const now = linesOf(after);
  const { addedAt, removedAt } = editScript(old, now);
  const hunks = hunksOf(old, now);
  const name = from ?? path;
  let status: FolderChangedFile["status"] = "modified";
  let mode = "index 1111111..2222222 100644\n";
  if (from) {
    status = "renamed";
    mode = `similarity index 100%\nrename from ${from}\nrename to ${path}\n`;
  } else if (before === "") {
    status = "added";
    mode = "new file mode 100644\nindex 0000000..2222222\n";
  } else if (after === "") {
    status = "deleted";
    mode = "deleted file mode 100644\nindex 1111111..0000000\n";
  }
  const sides = hunks
    ? `--- ${status === "added" ? "/dev/null" : `a/${name}`}\n+++ ${status === "deleted" ? "/dev/null" : `b/${path}`}\n`
    : "";
  return {
    path,
    ...(from ? { from } : {}),
    status,
    added: addedAt.length,
    removed: removedAt.length,
    digest: digestOf(after),
    patch: `diff --git a/${name} b/${path}\n${mode}${sides}${hunks}`,
  };
}

/** Which change set the folder answers with: the working session's, a quiet one's, forty-odd files, 53 new skills, 844 files, or none against its base; or why it could not be read. */
export type ChangeSet =
  | "big"
  | "clean"
  | "large"
  | "quiet"
  | "skills"
  | "unread"
  | "wide"
  | "working";
const SETS: Record<
  Exclude<ChangeSet, "large" | "unread">,
  () => FileFixture[]
> = {
  working: () => FILES,
  quiet: () => FILES.slice(3, 4),
  big: () => BIG,
  skills: () => SKILL_FILES,
  wide: () => WIDE_FILES,
  clean: () => [],
};

const made = new Map<ChangeSet, FolderPatch>();
function changeOf(set: ChangeSet): FolderPatch {
  if (set === "unread") {
    return { repo: "unread", exitCode: 128 };
  }
  if (set === "large") {
    return { repo: "large", limit: 64 * 1024 * 1024 };
  }
  const was = made.get(set);
  if (was) {
    return was;
  }
  const change: FolderPatch = {
    repo: true,
    base: "9f3c2e1a7b",
    against: "origin/main",
    files: SETS[set]().map(changedFile),
  };
  made.set(set, change);
  return change;
}

/** A session's changes as the hub answers them, the first `viewed` files in the tree's order marked viewed. */
export const changesOf = (set: ChangeSet, viewed = 0): SessionChanges => {
  const change = changeOf(set);
  return {
    change,
    viewed:
      change.repo === true
        ? Object.fromEntries(
            [...change.files]
              .sort((a, b) => a.path.localeCompare(b.path))
              .slice(0, viewed)
              .map(({ path, digest }) => [path, digest])
          )
        : {},
  };
};

/** One file's two sides as its machine answers them (`CONTROL_FOLDER_FILE_SIDES`). */
export const sidesOf = (path: string): FolderFileSides => {
  const file = Object.values(SETS)
    .flatMap((files) => files())
    .find((one) => one.path === path);
  return {
    binary: false,
    before: file?.before ?? "",
    after: file?.after ?? "",
  };
};
