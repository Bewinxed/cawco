<script lang="ts">
  /**
   * The pickers' pieces: the lists and cards their loading states stand for,
   * drawn with mock data shaped like the product's (the capture has no hub).
   */
  import type { GhRepo } from "@cawco/core/connections";
  import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import ForgottenProjects from "#lib/cawco/forgotten/ForgottenProjects.svelte";
  import {
    BALCONY,
    NOW,
    SPRING,
  } from "#lib/cawco/forgotten/forgotten-fixtures.js";
  import ProjectMark from "#lib/cawco/ProjectMark.svelte";
  import SessionRow from "#lib/cawco/SessionRow.svelte";
  import RepoFields from "#lib/cawco/spawn/RepoFields.svelte";
  import RepoImage from "#lib/cawco/spawn/RepoImage.svelte";
  import RepoRow from "#lib/cawco/spawn/RepoRow.svelte";
  import { REPO_COLS, REPO_END } from "#lib/cawco/spawn/repo-columns.js";
  import DirectoryRows from "#lib/components/features/DirectoryRows.svelte";
  import MemoryDocs from "#lib/components/features/tool-cards/MemoryDocs.svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import Piece from "../Piece.svelte";

  /** The list box's own variables with every owner shown and no scrollbar. */
  const LIST_VARS = { gutter: "0px", lead: 1, ink: 1, track: "1fr" };
  const LIST = [SPRING, BALCONY];
  const never = () => undefined;
  const forgotten = {
    held: [],
    now: NOW,
    reread: never,
    bringBack: () => Promise.resolve(true),
    remove: () => Promise.resolve(),
    refusalOf: () => null,
    retry: () => Promise.resolve(),
    removeHeld: () => Promise.resolve(),
    heldSaidOf: () => null,
  };

  const SESSIONS = [
    {
      id: "7c1e2a90",
      title: "Make the board's rail skeletons come from captured bones",
      project: "cockpit",
      ago: "8m",
    },
    {
      id: "b4d0f3e7",
      title: "Why does the hub's migration check refuse a nightly branch",
      project: "bewinxed.com",
      ago: "3h",
    },
  ];
  const PROJECTS = ["cockpit", "bewinxed.com"];
  const DIRS = [
    { name: "cockpit", kind: "dir" as const, size: 0 },
    { name: "agent-evals", kind: "dir" as const, size: 0 },
  ];
  const DOCS = [
    {
      path: "feedback/skeletons.md",
      content:
        "Captured bones are the one skeleton.\nThe hand-placed blocks go.",
      updatedAt: "2026-11-24T10:00:00Z",
    },
    {
      path: "project/rail-build.md",
      content:
        "The rail builds in slices.\nProjects stand from the first paint.",
      updatedAt: "2026-11-20T09:30:00Z",
    },
  ];
  /** A listed repository: `ago` is how long since it was updated, as `formatAgeShort` reads it against the page's own clock. */
  const repo = (
    owner: GhRepo["owner"],
    name: string,
    description: string,
    isPrivate: boolean,
    ago: number
  ): GhRepo => ({
    nameWithOwner: `${owner.login}/${name}`,
    owner,
    url: `https://github.com/${owner.login}/${name}.git`,
    sshUrl: `git@github.com:${owner.login}/${name}.git`,
    updatedAt: new Date(Date.now() - ago).toISOString(),
    description,
    isPrivate,
  });
  const REPOS = [
    repo(
      { login: "bewinxed", kind: "user", avatarUrl: "" },
      "cockpit",
      "Caw&Co: one board for every machine, project and agent session",
      true,
      8 * MINUTE_MS
    ),
    repo(
      { login: "petralab", kind: "org", avatarUrl: "" },
      "agent-evals",
      "Harness-agnostic eval suites for long-running coding agents",
      false,
      18 * HOUR_MS
    ),
  ];
  /** A diff's rows as the library draws them: its number, `+`, `-` or a space, the line. Twenty rows fill the 400px cap. */
  const DIFF: [number, " " | "+" | "-", string][] = [
    [12, " ", "export function sendBack(task: TaskView): SendBack | null {"],
    [13, " ", '  if (task.kind !== "you") {'],
    [14, " ", "    return null;"],
    [15, " ", "  }"],
    [
      16,
      "-",
      '  const stage = task.stages.find((one) => one.kind === "todo");',
    ],
    [16, "+", "  const open = stagesBefore(task.stage).filter(movableByYou);"],
    [17, "+", "  const stage = open.at(-1);"],
    [18, " ", "  if (!stage) {"],
    [19, " ", "    return null;"],
    [20, " ", "  }"],
    [21, "-", '  return { by: "nobody", stage: stage.name };'],
    [21, "+", '  const by = task.liveAttempt ? "attempt" : runsOf(stage);'],
    [22, "+", "  return { by, stage: stage.name };"],
    [23, " ", "}"],
    [24, " ", ""],
    [25, " ", "/** Who takes a task up in a stage it is sent back to. */"],
    [26, "-", 'function runsOf(stage: Stage): "start" | "nobody" {'],
    [26, "+", 'export function runsOf(stage: Stage): "start" | "nobody" {'],
    [27, " ", '  return stage.hooks.runs ? "start" : "nobody";'],
    [28, " ", "}"],
  ];
  const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="640"><rect width="1280" height="640" fill="#2a2a32"/><circle cx="640" cy="320" r="160" fill="#c8c8d0"/></svg>'
  )}`;
</script>

<Piece name="pickers-forgotten-ledger"
  ><ForgottenProjects {...forgotten} list={LIST} /></Piece
>
<Piece name="pickers-forgotten-ledger.empty"
  ><ForgottenProjects {...forgotten} list={[]} /></Piece
>

<!-- The rail's lists stand in its group's padding (px-2): at the rail's
     narrowest (RAIL_MIN, 216px) they are 200px wide. -->
<Piece name="pickers-recent-list" narrowest={200}>
  <ul class="kit-tree kit-tree-rail flex flex-col">
    {#each SESSIONS as one (one.id)}
      <li
        class="kit-tree-row group/menu-sub-item kit-tree-tall"
        style:--line-depth={0}
        data-bones-row
        data-sidebar="menu-sub-item"
        data-slot="sidebar-menu-sub-item"
      >
        <SessionRow
          href={`/session/${one.id}`}
          info={{
            harness: "claude",
            lastModified: NOW,
            sessionId: one.id,
          }}
          line={one.project}
          machineId="build-box"
          mark="idle"
          peek={false}
          quiet
          title={one.title}
          trail={one.ago}
          word="Your turn"
        />
      </li>
    {/each}
  </ul>
</Piece>
<Piece name="pickers-recent-list.empty" narrowest={200}>
  <p class="m-0 px-space-3 py-space-2 type-meta text-tx-2">
    {sidebarWords.recentNone}
  </p>
</Piece>

<Piece name="pickers-sidebar-projects" narrowest={200}>
  <ul
    class="kit-tree kit-tree-rail flex w-full flex-col"
    data-sidebar="menu"
    data-slot="sidebar-menu"
  >
    {#each PROJECTS as name, k (name)}
      <li
        class="kit-tree-row group/menu-item"
        style:--line-depth={0}
        data-bones-row
        data-sidebar="menu-item"
        data-slot="sidebar-menu-item"
      >
        <Sidebar.MenuButton row="list">
          {#snippet child({ props })}
            <a
              href={`/project/${k}`}
              {...props}
              class="{props.class} mark-line coarse:h-control-lg"
            >
              <ProjectMark count={0} hue="green" {name} />
              <span
                class="min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap"
                >{name}</span
              >
            </a>
          {/snippet}
        </Sidebar.MenuButton>
      </li>
    {/each}
  </ul>
</Piece>
<Piece name="pickers-sidebar-projects.empty" narrowest={200}>
  <p class="px-space-3 type-meta text-tx-2">{sidebarWords.noProjects}</p>
</Piece>

<Piece name="pickers-directory-rows"
  ><DirectoryRows dirs={DIRS} onpick={never} /></Piece
>
<Piece name="pickers-directory-rows.empty"
  ><DirectoryRows dirs={[]} onpick={never} /></Piece
>

<!-- A diff's body, its rows at the library's 20px line: as tall as its
     place gives it (`data-bones-stretch`, SkeletonOf's `fill`), its rows
     cut where the place ends. -->
<Piece name="pickers-diff">
  <div class="flex flex-col font-mono text-sm" data-bones-stretch>
    {#each DIFF as [line, sign, code], k (k)}
      <div
        class={[
          "flex h-5 items-center gap-space-3 whitespace-pre",
          sign === "+" && "bg-green/10",
          sign === "-" && "bg-red/10",
        ]}
      >
        <span class="w-8 flex-none text-end text-tx-2 num">{line}</span>
        <span class="min-w-0 truncate">{sign} {code}</span>
      </div>
    {/each}
  </div>
</Piece>

<Piece name="pickers-memory-docs"><MemoryDocs docs={DOCS} /></Piece>

<Piece name="pickers-repo-rows">
  <div
    class="@container/repos relative grid auto-rows-max grid-cols-(--repo-cols) content-start"
    style:--repo-cols={REPO_COLS}
    style:--repo-end={REPO_END}
    style:--gutter={LIST_VARS.gutter}
    style:--lead-share={LIST_VARS.lead}
    style:--owner-ink={LIST_VARS.ink}
    style:--owner-track={LIST_VARS.track}
  >
    {#each REPOS as one (one.nameWithOwner)}
      <div class="col-span-full grid grid-cols-subgrid" data-bones-row>
        <RepoRow selected={false}>
          <RepoFields owner="" query="" repo={one} worn="" />
        </RepoRow>
      </div>
    {/each}
  </div>
</Piece>

<Piece name="pickers-repo-image"><RepoImage src={PICTURE} /></Piece>
