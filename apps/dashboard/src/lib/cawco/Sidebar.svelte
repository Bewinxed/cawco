<script lang="ts">
  /**
   * Fleet sidebar, on the shadcn-svelte sidebar primitives (ui/sidebar/*),
   * on the page's ground with no card of its own:
   *
   *   • Header: the CawCo icon and wordmark, Start session
   *   • Content: Files for the conversation on screen, Fleet, then three
   *     parts (SidebarPart), each headed by its name, which folds it:
   *     Recent (home/RecentList: every session the person started or wrote
   *     in, grouped by up to three levels), Projects (every project, one
   *     row each, its running count on its mark the switch that unfolds
   *     those sessions under it, grouped by area and machine from the same
   *     kind of menu) and Machines
   *   • Footer: the usage strip, the reader's avatar and the settings
   *
   * Every row is plain words at the body size beside a bare glyph in the
   * muted ink; the chosen row stands on the soft grey pill. A session says
   * what it is doing on its mark (SessionMark, its harness's live AgentMark,
   * flat) rather than in a text pill.
   */
  import { startedByOf } from "@cawco/core/triggers";
  import { projectEndWords } from "@cawco/core/words/project-ends";
  import { shellWords } from "@cawco/core/words/shell";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import cawcoIcon from "#lib/assets/brand/cawco-icon.png";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { IconToggle } from "#lib/components/ui/icon-toggle/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import pickersSidebarProjectsBones from "#lib/components/ui/skeleton/bones/pickers-sidebar-projects.bones.json";
  import pickersSidebarProjectsEmptyBones from "#lib/components/ui/skeleton/bones/pickers-sidebar-projects.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconArchive,
    IconBox,
    IconFiles,
    IconMoon,
    IconPlus,
    IconSearch,
    IconSettings,
    IconSun,
  } from "#lib/icons.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { type IdleBuild, whenIdle } from "#lib/platform/idle-build.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { theme, toggleTheme } from "#lib/theme.svelte.js";
  import { formatAgeShort, formatDistanceToNow } from "#lib/utils/time.js";
  import { page } from "$app/state";
  import { type BranchOptions, branch } from "../platform/motion/branch.svelte";
  import { reflow } from "../platform/motion/rows.svelte";
  import {
    landRegroup,
    regroup,
    regroupPrimer,
  } from "../platform/motion/share.svelte";
  import { stored } from "../platform/storage";
  import { epochOf } from "./board.svelte";
  import {
    LAST_KEY as CONFIG_LAST_KEY,
    SECTIONS,
    sectionShown,
  } from "./config/sections";
  import FolderMenu from "./FolderMenu.svelte";
  import FontMenu from "./FontMenu.svelte";
  import { files, filesCount } from "./files/files.svelte";
  import { areaIdOf, areas } from "./home/areas.svelte";
  import GroupMenu from "./home/GroupMenu.svelte";
  import GroupParent from "./home/GroupParent.svelte";
  import {
    grouping,
    inForce,
    PROJECT_OPTIONS,
    type ProjectGroupBy,
    runningPath,
    sectionPath,
  } from "./home/grouping.svelte";
  import Home from "./home/Home.svelte";
  import {
    home,
    instanceTitle,
    isDelegate,
    lastAt,
    machineName,
  } from "./home/home-state.svelte";
  import OlderDelegates from "./home/OlderDelegates.svelte";
  import {
    type Branch,
    branchOf,
    delegatesByTop,
    inFront,
    rowsIn,
  } from "./home/session-branches";
  import { filterShows, sessionFilter } from "./home/session-filter.svelte";
  import type { BoardRow } from "./links";
  import { rowHref } from "./links";
  import { machinesOnline } from "./MachinesButton.svelte";
  import MachinesList from "./MachinesList.svelte";
  import OlderRows, { olderOut } from "./OlderRows.svelte";
  import { failedIn, listedOf, type Reading, runningIds } from "./older";
  import { openTrees, type TreeList } from "./open-trees.svelte";
  import PresenceMenu from "./PresenceMenu.svelte";
  import ProjectMark from "./ProjectMark.svelte";
  import { endAtRail } from "./project-end.svelte";
  import { openProjectPress, setRailSheet } from "./project-press";
  import type { ProjectRow } from "./projects";
  import { folderOf } from "./projects";
  import RailProjectEnd from "./RailProjectEnd.svelte";
  import { rail } from "./rail.svelte";
  import {
    RAIL_STAGE,
    railHeld,
    ScreenRows,
    screenRows,
    setKeptRail,
    setScreenRows,
    sheetRows,
  } from "./rail-build.svelte";
  import SessionHover from "./SessionHover.svelte";
  import SessionRow, { ROW_PILL } from "./SessionRow.svelte";
  import SidebarHead from "./SidebarHead.svelte";
  import SidebarPart from "./SidebarPart.svelte";
  import { newSession } from "./spawn/new-session.svelte";
  import { asksStore } from "./stores/asks.svelte";
  import { boardStore } from "./stores/board.svelte";
  import { projectsStore } from "./stores/projects.svelte";
  import TreeLine from "./TreeLine.svelte";
  import { type FlatRow, flatTree, headedTree, lineAttrs } from "./tree-lines";
  import UsageMeter from "./UsageMeter.svelte";
  import { projectTab, tabOfPath } from "./workspace/tabs";
  import { workspace } from "./workspace/workspace.svelte";

  let {
    build,
    held = false,
    onsearch,
    onfiles,
    narrow,
    sheet = false,
    scroller,
  }: {
    /**
     * The phone's sheet, built before its first open (Shell `railBuild`):
     * each part stands once its stage is built, and Recent's and the
     * projects' rows come a few a slice (rail-build `RAIL_STAGE`).
     */
    build?: IdleBuild;
    /** The phone's sheet is closed: what the rail reads stands as it was (rail-build `railHeld`). */
    held?: boolean;
    /** Opens Jump, from the phone's Search field (Shell owns the palette). */
    onsearch?: () => void;
    /** Opens Files for the conversation on screen, from its row (Shell owns its drawer and its card). */
    onfiles?: () => void;
    /** The Shell's live narrow answer: a phone opens Configure on its list. */
    narrow: boolean | null;
    /**
     * The phone's sidebar, a sheet under the drawer's line: its bar holds
     * only the toggle, the tabs and Caw, so Search leads the sheet and the
     * machines have a section of their own in it.
     */
    sheet?: boolean;
    /**
     * Attached to the box the rail's groups scroll in, once they are drawn.
     * The Shell keeps the wide screen's scroll through it while the rail is
     * away (Shell `keepScroll`); a box of its own inside names itself with
     * `data-keep-scroll`.
     */
    scroller?: Attachment<HTMLElement>;
  } = $props();

  const path = $derived(page.url.pathname);
  /**
   * On a phone Configure opens on its section list, every time. A wide
   * screen opens the section last visited, re-read on every navigation so
   * leaving one section for the board and coming back returns to it.
   */
  const configureHref = $derived.by(() => {
    if (narrow) {
      return "/config";
    }
    let last: string | null = null;
    if (path.startsWith("/config/")) {
      [, , last] = path.split("/");
    } else {
      last = stored("local", CONFIG_LAST_KEY);
    }
    return `/config/${SECTIONS.some((section) => section.slug === last && sectionShown(section.slug)) ? last : "rules"}`;
  });
  const configuring = $derived(path.startsWith("/config"));
  /**
   * Whether the workspace is in front (workspace/tabs.ts `tabOfPath`), read
   * off the URL shown: the workspace moves between its tabs shallowly.
   */
  const onWorkspace = $derived(
    tabOfPath((page.shallow?.url ?? page.url).pathname) !== undefined
  );
  /**
   * Which conversation is in front, for the rows to mark. The workspace
   * store, not the URL: a tab switch writes the address with `pushState`,
   * which moves nothing the page reads, so a rail keyed to the path stayed
   * on the tab the reader had left.
   */
  const activeSession = $derived(
    onWorkspace ? workspace.activeSessionId : null
  );
  // Rows drawn in this rail (Projects', Recent's project groups) follow
  // their link in the phone's sheet (project-press.ts).
  setRailSheet(() => sheet);
  if (build) {
    setKeptRail({
      build,
      get held() {
        return held;
      },
      get fresh() {
        return fresh;
      },
    });
  }

  /**
   * The rail's lists draw a screen of rows at a time, one budget across
   * them, and a screen more as it is scrolled (rail-build `ScreenRows`), in
   * the wide rail and in the phone's kept sheet alike; the sheet builds
   * that screen ahead of its first open (`build`). Kept whole, the sheet
   * held every row of the fleet (187 rows, 5,452 of a long conversation's
   * 7,485 elements), and WebKit styles a kept sheet's whole content anew
   * each time it opens and comes to rest (`content-visibility`, as any way
   * of keeping it out of reach would): 494-551ms an open and 334-673ms a
   * close in Linux WebKit 27.2, 154-192ms and 128-132ms at a desk's screen
   * of rows; the sheet's is the window's own (`sheetRows`).
   */
  setScreenRows(
    new ScreenRows('[data-sidebar="content"]', build ? sheetRows() : undefined)
  );
  const projectScreen = screenRows(
    RAIL_STAGE.projects,
    () => projectRows.length
  );

  /** How many times the closed rail has read what it holds again (rail-build `railHeld`). */
  let fresh = $state(0);
  /** When it last did, on the page's clock. */
  let freshAt = 0;
  /** The refresh asked for and not yet run: how to call it off. */
  let refreshing: (() => void) | null = null;
  /** The least time between two refreshes of the closed rail, ms. */
  const REFRESH_MS = 1000;

  /**
   * The closed rail reads what it holds again once something it is read
   * from has changed (the board's rows, the projects, what waits on you),
   * in idle time and a second apart at most, so the open
   * takes in what changed since alone (rail-build `railHeld`).
   */
  function refreshHeld(): void {
    if (refreshing) {
      return;
    }
    let idle: (() => void) | null = null;
    const wait = setTimeout(
      () => {
        idle = whenIdle(() => {
          refreshing = null;
          freshAt = performance.now();
          fresh += 1;
        });
      },
      Math.max(0, freshAt + REFRESH_MS - performance.now())
    );
    refreshing = () => {
      clearTimeout(wait);
      idle?.();
      refreshing = null;
    };
  }
  $effect(() => {
    if (!(build && held)) {
      untrack(() => refreshing?.());
      return;
    }
    track(
      boardStore.listedInstances,
      boardStore.olderInstances,
      projectsStore.projects,
      asksStore.waitingCount
    );
    untrack(refreshHeld);
  });
  /** Whether the part at `stage` stands: always, but in a sheet still being built. */
  const stands = (stage: number): boolean => !build || build.has(stage);

  /** Each section's rows are out (its head's fold). */
  const projectsOpen = $derived(!grouping.folded(sectionPath("projects")));
  const machinesOpen = $derived(!grouping.folded(sectionPath("machines")));

  /** The rail itself: its session rows open the session card (SessionHover). */
  let railEl = $state<HTMLElement>();

  /**
   * Every row in the rail shares one hover ghost that glides from row to row
   * across the groups; the nav and each session list carry their own
   * selection pill under it (components/ui/highlight).
   */
  /** Every clickable row in the rail: menu rows, session rows, "Show N more". */
  const ROWS = "[data-rail-row]";
  /** The selected row: a menu row's own flag, or the open session's row. */
  const PILL = {
    rows: ROWS,
    selected: `[data-active="true"], ${ROW_PILL.selected}`,
    ghost: false,
  };

  /* ---- projects ------------------------------------------------------- */

  /** Pinned first, then by name. */
  const heldProjects = railHeld(() =>
    [...projectsStore.projects].sort((a, b) => {
      const pa = rail.isPinned(a.id) ? 0 : 1;
      const pb = rail.isPinned(b.id) ? 0 : 1;
      if (pa !== pb) {
        return pa - pb;
      }
      return a.name.localeCompare(b.name);
    })
  );
  const orderedProjects = $derived(heldProjects());

  /**
   * A project's running sessions that are their own top, never a delegate
   * (owner: "the working count shouldn't count delegates"), newest started
   * first: its count, on its mark, and the rows that mark unfolds under it.
   */
  const heldRunning = railHeld(() => {
    const running = new Map<string, BoardRow[]>();
    for (const row of boardStore.runningInstances) {
      if (row.projectId && !isDelegate(row)) {
        const rows = running.get(row.projectId);
        if (rows) {
          rows.push(row);
        } else {
          running.set(row.projectId, [row]);
        }
      }
    }
    for (const rows of running.values()) {
      rows.sort((a, b) => epochOf(b, "createdAt") - epochOf(a, "createdAt"));
    }
    return running;
  });
  const runningIn = $derived(heldRunning());

  /**
   * Each listed top's delegates, at any depth, as the filter lists them
   * (session-filter.svelte.ts): read only while a project's sessions are out.
   */
  const heldDelegates = railHeld(() =>
    delegatesByTop(
      boardStore.listedInstances.filter((row) =>
        filterShows(row, boardStore.listedById)
      ),
      boardStore.listedById
    )
  );
  const delegatesOf = $derived(heldDelegates());

  /**
   * Each project's unattended sessions that stand under it: started by the
   * hub or Caw on their own for a task, an event or a routine (core
   * `startedByOf`), hanging under no listed session, newest first; none
   * while the filter's Unattended is off. Listed as a finished delegate
   * is: running, then the newest, the rest behind "N older".
   */
  const heldUnattended = railHeld(() => {
    const standing = new Map<string, BoardRow[]>();
    if (!sessionFilter.unattended) {
      return standing;
    }
    for (const row of boardStore.listedInstances) {
      if (row.projectId && startedByOf(row.parentInstanceId)) {
        const rows = standing.get(row.projectId);
        if (rows) {
          rows.push(row);
        } else {
          standing.set(row.projectId, [row]);
        }
      }
    }
    for (const rows of standing.values()) {
      rows.sort((a, b) => lastAt(b) - lastAt(a));
    }
    return standing;
  });
  const unattendedIn = $derived(heldUnattended());
  /** Whether a project has rows to unfold under it: running sessions, or unattended ones. */
  const holdsRows = (projectId: string): boolean =>
    runningIn.has(projectId) || unattendedIn.has(projectId);

  /** Projects' unfolded sessions keep their own open delegates (open-trees). */
  const PROJECTS_LIST: TreeList = "rail-projects";
  /** What the older rule reads of the fleet (older.ts). */
  const heldReading = railHeld<Reading>(() => ({
    lastAt,
    running: runningIds(),
  }));
  const reading = $derived(heldReading());
  /** A session row's age, as Recent says it. */
  const ageOf = (row: BoardRow): string => {
    const at = lastAt(row);
    return at === 0 ? "" : dueText(at, formatAgeShort);
  };
  const ageHint = (row: BoardRow): string => {
    const at = lastAt(row);
    return at === 0
      ? "No activity recorded"
      : `${sidebarWords.lastActivity} ${formatDistanceToNow(new Date(at))}`;
  };

  /** The machine a project is placed on first: its primary place's. */
  const machineOf = (project: ProjectRow): string =>
    (project.places.find((place) => place.isPrimary) ?? project.places[0])
      ?.machineId ?? "";

  /** A group of Projects: an area or a machine, and what hangs under it. */
  interface ProjectGroup {
    by: ProjectGroupBy;
    groups: ProjectGroup[] | null;
    key: string;
    label: string;
    path: string;
    projects: ProjectRow[];
  }

  /** The machines' order, the fleet's. */
  const machinePlace = (id: string): number => {
    const at = boardStore.machines.findIndex((m) => m.machineId === id);
    return at === -1 ? Number.MAX_SAFE_INTEGER : at;
  };

  /**
   * The projects under `levels`: areas in the person's order (none last),
   * machines in the fleet's, each group's projects in the rail's order.
   */
  function projectGroups(
    list: ProjectRow[],
    levels: ProjectGroupBy[],
    above = "projects"
  ): ProjectGroup[] {
    const [by, ...rest] = levels;
    if (!by) {
      return [];
    }
    const groups = new Map<string, ProjectGroup>();
    for (const project of list) {
      const key =
        by === "area" ? (areaIdOf(project) ?? "") : machineOf(project);
      let group = groups.get(key);
      if (!group) {
        const label =
          by === "area"
            ? (key && areas.nameOf(key)) || sidebarWords.noArea
            : machineName(key);
        group = {
          by,
          key,
          label,
          path: `${above}/${by}:${key}`,
          projects: [],
          groups: null,
        };
        groups.set(key, group);
      }
      group.projects.push(project);
    }
    const out = [...groups.values()].sort((a, b) =>
      by === "area"
        ? areas.placeOf(a.key || null) - areas.placeOf(b.key || null)
        : machinePlace(a.key) - machinePlace(b.key)
    );
    if (rest.length > 0) {
      for (const group of out) {
        group.groups = projectGroups(group.projects, rest, group.path);
      }
    }
    return out;
  }

  const projectLevels = $derived(inForce(grouping.projects));
  const groupedProjects = $derived(
    projectGroups(orderedProjects, projectLevels)
  );

  /** The rail's content: what a regroup moves (`data-regroup-root`). */
  let content = $state<HTMLElement | null>(null);

  /** While Projects' menu is open, its rows are read ahead of a press (motion/share). */
  const primeProjects = regroupPrimer(() => content);

  /** A press in Projects' menu: the projects move to their new places. */
  function pickProjects(at: number, by: ProjectGroupBy): void {
    if (!content) {
      grouping.pickProjects(at, by);
      return;
    }
    regroup(content, () => grouping.pickProjects(at, by));
  }

  /**
   * Projects as one flat tree (tree-lines.ts): the groups and the projects
   * in them, each a row keyed by what it is, so a regroup moves the same
   * rows. Ungrouped, the projects are its roots. A project whose count was
   * pressed has its running sessions under it, each with its delegates
   * folded under it as Recent folds them (a delegate's row, `node`; a
   * session's "N older" row).
   */
  type ProjectNode =
    | { kind: "group"; group: ProjectGroup }
    | { kind: "project"; project: ProjectRow }
    | {
        kind: "session";
        count: number;
        node: Branch | null;
        row: BoardRow;
        under: BoardRow[];
      }
    | { kind: "older"; node: Branch }
    | { kind: "unattended-older"; projectId: string; trees: Branch[] };
  const projectNode = (project: ProjectRow): ProjectNode => ({
    kind: "project",
    project,
  });
  const projectGroupNode = (group: ProjectGroup): ProjectNode => ({
    kind: "group",
    group,
  });
  const branchNode = (node: Branch): ProjectNode => ({
    kind: "session",
    row: node.row,
    count: node.count,
    node,
    under: node.under,
  });
  /**
   * A project's rows under it: its running sessions, then its unattended
   * ones (`unattendedIn`), the older of those behind their "N older" row.
   */
  const runningNodes = (project: ProjectRow): ProjectNode[] => {
    const running: ProjectNode[] = (runningIn.get(project.id) ?? []).map(
      (row) => {
        const under = delegatesOf.get(row.id) ?? [];
        return {
          kind: "session",
          row,
          count: under.length,
          node: null,
          under,
        };
      }
    );
    const standing = unattendedIn.get(project.id) ?? [];
    if (standing.length === 0) {
      return running;
    }
    const underOf = (row: BoardRow) => delegatesOf.get(row.id) ?? [];
    const listed = listedOf(standing, underOf, reading);
    const trees = standing.map((row) => branchOf(row, underOf(row), reading));
    const older = trees.filter((tree) => !listed.has(tree.row.id));
    return [
      ...running,
      ...trees.filter((tree) => listed.has(tree.row.id)).map(branchNode),
      ...(older.length > 0
        ? [
            {
              kind: "unattended-older" as const,
              projectId: project.id,
              trees: older,
            },
          ]
        : []),
    ];
  };
  /** The id a project's older unattended sessions open and fold by. */
  const unattendedOlderId = (projectId: string): string =>
    `unattended:${projectId}`;
  /** Whether a row's own rows are out under it. */
  function projectOpen(node: ProjectNode): boolean {
    switch (node.kind) {
      case "group":
        return !grouping.folded(node.group.path);
      case "project":
        return (
          holdsRows(node.project.id) &&
          !grouping.folded(runningPath(node.project.id))
        );
      case "session":
        return node.count > 0 && openTrees.has(node.row.id, PROJECTS_LIST);
      case "older":
        return olderOut(
          node.node.row.id,
          inFront(node.node.older, activeSession),
          PROJECTS_LIST
        );
      case "unattended-older":
        return olderOut(
          unattendedOlderId(node.projectId),
          inFront(node.trees, activeSession),
          PROJECTS_LIST
        );
      default:
        return node satisfies never;
    }
  }
  const projectKids = (node: ProjectNode): ProjectNode[] => {
    if (
      node.kind === "older" ||
      node.kind === "unattended-older" ||
      !projectOpen(node)
    ) {
      return [];
    }
    if (node.kind === "group") {
      return node.group.groups
        ? node.group.groups.map(projectGroupNode)
        : node.group.projects.map(projectNode);
    }
    if (node.kind === "project") {
      return runningNodes(node.project);
    }
    const own = node.node ?? branchOf(node.row, node.under, reading);
    return [
      ...own.recent.map(branchNode),
      ...(own.older.length > 0 ? [{ kind: "older" as const, node: own }] : []),
    ];
  };
  const projectKey = (node: ProjectNode): string => {
    switch (node.kind) {
      case "group":
        return `group:${node.group.path}`;
      case "project":
        return `project:${node.project.id}`;
      case "session":
        return `session:${node.row.id}`;
      case "older":
        return `older:${node.node.row.id}`;
      case "unattended-older":
        return `older:${unattendedOlderId(node.projectId)}`;
      default:
        return node satisfies never;
    }
  };
  /**
   * The one flat list: ungrouped, the projects; grouped, the first level's
   * groups as the list's headings (SidebarHead, `headedTree`), taking no
   * level of their own.
   */
  const projectRows = $derived(
    projectLevels.length === 0
      ? flatTree(orderedProjects.map(projectNode), projectKids, projectKey).map(
          (row) => ({ ...row, head: false })
        )
      : headedTree(
          flatTree(
            groupedProjects.map(projectGroupNode),
            projectKids,
            projectKey
          )
        )
  );
  /** The rows the list draws now: a screen at a time, built a slice at a time in the phone's sheet. */
  const projectRowsDrawn = $derived.by(() => {
    const screen = projectScreen?.of(projectRows) ?? projectRows;
    return build ? build.rows(screen, RAIL_STAGE.projects) : screen;
  });
  /** A box of older delegates' trees: their rows, flat, under the box. */
  const olderProjectRows = (trees: Branch[]): FlatRow<ProjectNode>[] =>
    flatTree(trees.map(branchNode), projectKids, projectKey);
  /** How every row of the tree opens and folds: off its parent's mark (motion/branch). */
  const PROJECT_TREE: BranchOptions = { glyph: "[data-tree-mark]" };

  /**
   * The conversations needing you (core `shownNeedingYou`), in the attention
   * tone; else the ones running, never their delegates.
   */
  const heldFleetCount = railHeld(
    () =>
      asksStore.waitingCount ||
      boardStore.runningInstances.filter((row) => !isDelegate(row)).length
  );
  const fleetCount = $derived(heldFleetCount());
  /** A project row's link in the rail: its end's tray hands the focus back to it. */
  const railLinkId = (projectId: string) => `rail-project-${projectId}`;

  const themeLabels = {
    light: shellWords.lightMode,
    dark: shellWords.darkMode,
    system: "System",
  };
  const isDark = $derived(theme.resolved === "dark");
  const themeLabel = $derived(
    themeLabels[theme.current] || shellWords.lightMode
  );

  /** Where this skeleton stands: its last-seen shape is kept under it. */
  const PICKERS_SIDEBAR_PROJECTS_SLOT = "pickers:sidebar-projects";
</script>

<!-- The sidebar primitives (Header, Content, Footer) expect a flex-column
     parent: an explicit wrapper, since the Shell's own `<aside>` doesn't set
     the direction. -->

{#snippet projectRow(project: ProjectRow)}
  {@const runningCount = runningIn.get(project.id)?.length ?? 0}
  {@const unfolds = holdsRows(project.id)}
  {@const href = `/project/${project.id}`}
  {@const here =
    (onWorkspace && workspace.activeTab === projectTab(project.id)) ||
    path.startsWith(`${href}/`)}
  <FolderMenu
    cwd={folderOf(project)}
    onnew={() => newSession({ projectId: project.id })}
    {project}
  >
    <Sidebar.MenuButton isActive={here} row="list">
      {#snippet child({ props })}
        <!-- The row is the link to the project's page. Its mark says how
             many of its sessions run now and is the switch that unfolds
             them under the row, as a session's mark unfolds its delegates;
             its press never reaches the link. Under a finger the switch
             reaches sideways to the name, the row's own gap (`row="list"`,
             a compact row's), as a session row's does. Its body opens the
             project (project-press.ts), heard as the press bubbles up, so
             the switch keeps a press on the mark. -->
        <a
          {href}
          {...props}
          id={railLinkId(project.id)}
          aria-current={here ? "page" : undefined}
          onclick={(event) => openProjectPress(event, project.id, sheet)}
          class="{props.class} mark-line"
          style:--mark-hit-gap="var(--spacing-space-2)"
          data-regroup="regroup:project:{project.id}"
          {@attach landRegroup(() => `regroup:project:${project.id}`)}
        >
          <ProjectMark
            count={runningCount}
            name={project.name}
            holds={unattendedIn.has(project.id) ? "sessions" : "running"}
            ontoggle={unfolds
              ? () => grouping.toggle(runningPath(project.id))
              : undefined}
            open={unfolds && !grouping.folded(runningPath(project.id))}
          />
          <span
            class="min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap"
            >{project.name}
            {#if runningCount > 0}
              <span class="sr-only">, {runningCount} running</span>
            {/if}</span
          >
        </a>
      {/snippet}
    </Sidebar.MenuButton>
  </FolderMenu>
  <!-- An end asked from this row's menu, under it. -->
  <RailProjectEnd
    at={endAtRail(project.id)}
    opener={() => document.getElementById(railLinkId(project.id))}
    parks
    projectId={project.id}
  />
{/snippet}

<!-- A row of Projects' tree: a group parent, a project, one of its running
     sessions (or a delegate under one) or a session's "N older" row, keyed
     in the one list, its share of the lines its own (TreeLine). -->
{#snippet projectTreeRow(item: FlatRow<ProjectNode> & { head?: boolean })}
  {@const node = item.node}
  {@const sub = node.kind !== "group" && node.kind !== "project"}
  {#if item.head && node.kind === "group"}
    <!-- A first-level group: the list's heading, no row of the tree. -->
    <li class="not-first:mt-space-3" data-flip="box">
      <SidebarHead
        label={node.group.label}
        ontoggle={() => grouping.toggle(node.group.path)}
        open={!grouping.folded(node.group.path)}
      />
    </li>
  {:else}
    <li
      class={[
        "kit-tree-row",
        sub ? "group/menu-sub-item" : "group/menu-item",
        (node.kind === "older" || node.kind === "unattended-older") &&
          "kit-tree-compact",
      ]}
      {...lineAttrs(item.line)}
      data-bones-row
      data-flip="box"
      data-line-open={projectOpen(node) || undefined}
      data-session-row={node.kind === "session" ? node.row.id : undefined}
      data-sidebar={sub ? "menu-sub-item" : "menu-item"}
      data-slot={sub ? "sidebar-menu-sub-item" : "sidebar-menu-item"}
      style:--line-depth={item.line.depth}
      in:branch={PROJECT_TREE}
      out:branch={PROJECT_TREE}
    >
      <TreeLine line={item.line} />
      {#if node.kind === "group"}
        <GroupParent
          by={node.group.by}
          count={node.group.projects.length}
          groupKey={node.group.key}
          label={node.group.label}
          path={node.group.path}
        />
      {:else if node.kind === "project"}
        {@render projectRow(node.project)}
      {:else if node.kind === "session"}
        {@const { row, count } = node}
        <SessionRow
          active={activeSession === row.id}
          compact
          fold={count > 0
            ? {
                count,
                open: projectOpen(node),
                ontoggle: () => openTrees.toggle(row.id, PROJECTS_LIST),
              }
            : null}
          hint={ageHint(row)}
          href={rowHref(row.id)}
          instance={row}
          machineId={row.machineId}
          peek={false}
          stale={home.stale}
          title={instanceTitle(row)}
          trail={ageOf(row)}
        />
      {:else if node.kind === "unattended-older"}
        <!-- A project's older unattended sessions, in a box of their own. -->
        <OlderRows
          count={rowsIn(node.trees)}
          failed={failedIn(
            node.trees.flatMap((held) => [held.row, ...held.under])
          )}
          flatten={olderProjectRows}
          front={inFront(node.trees, activeSession)}
          id={unattendedOlderId(node.projectId)}
          list={PROJECTS_LIST}
          row={projectTreeRow}
          trees={projectOpen(node) ? node.trees : []}
        />
      {:else}
        <!-- Its older delegates, in a box of their own under the row. -->
        <OlderDelegates
          active={activeSession}
          flatten={olderProjectRows}
          list={PROJECTS_LIST}
          out={projectOpen(node)}
          own={node.node}
          row={projectTreeRow}
        />
      {/if}
    </li>
  {/if}
{/snippet}

<div
  class="flex h-full min-w-0 flex-1 flex-col overflow-hidden text-tx"
  bind:this={railEl}
  {@attach highlight({ rows: ROWS })}
>
  <!-- ────────────────────── header ──────────────────────── -->

  {#if sheet}
    <Sidebar.Header>
      <!-- At the leading edge on a desk, the sidebar toggle's room; the
         wordmark; and in the header's corner what is started from anywhere:
         a session (⇧⌘N). Jump lives on the tab row (Shell), beside the
         conversations it jumps between. -->
      <div data-slot="sidebar-brand-row" class="flex items-center gap-space-1">
        <Sidebar.Menu aria-label="Workspace" class="flex-1">
          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={false} row="nav">
              {#snippet child({ props })}
                <a
                  href="/session"
                  {...props}
                  class="{props.class} mark-line no-underline"
                >
                  <!-- The app's own icon (the crow on spark), in the row's
                     lead column every row's mark stands in: the column's 18px
                     tile, on the tile's radius. Its edge is drawn inside it
                     (a negative offset), so the box stays 18px and the icon
                     keeps its shape on the rail in either theme. -->
                  <img
                    alt=""
                    class="flex-none size-space-4 rounded-xs outline outline-image-edge -outline-offset-1"
                    height="18"
                    src={cawcoIcon}
                    width="18"
                  />
                  <!-- The wordmark is the logotype, set as a lockup with the
                     icon in its own box (its face is Nunito, not a label's),
                     a body line tall. -->
                  <span
                    class="inline-flex items-center h-wordmark-h wordmark min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx"
                    data-box>Caw&amp;Co</span
                  >
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
        <Tip keys="⇧⌘N" label="Start session">
          {#snippet children(tip)}
            <!-- The header's corner action: the kit's glyph button, as tall as
               the nav row it ends (`icon-row`). The form hangs from it, and
               from it too when its opener had no trigger of its own
               (`data-start-session`, NewSessionPopover). -->
            <Button
              {...tip}
              aria-label="Start session"
              class="flex-none"
              data-start-session
              icon={IconPlus}
              onclick={(event: MouseEvent) =>
                newSession(
                  undefined,
                  event.currentTarget instanceof HTMLElement
                    ? event.currentTarget
                    : null
                )}
              size="icon-row"
              tone="quiet"
              variant="ghost"
            />
          {/snippet}
        </Tip>
        <!-- The phone's sheet names itself by this row, so its Close is the
           row's last control (Sheet `titleHidden`), Start session's twin:
           the same box and glyph size, the row's gap between them. -->
        <Sheet.Close />
      </div>
    </Sidebar.Header>
  {/if}

  <!-- ────────────────────── content ──────────────────────── -->

  <!-- Live data comes and goes here all day: a machine re-registering, a
       session starting, a count moving. Every group, row, count and status
       mark is `data-flip`, so it arrives and leaves in place and what it moves
       slides instead of jumping (motion/rows `reflow`). -->
  <Sidebar.Content
    bind:ref={content}
    class="relative"
    data-regroup-root
    pad="rail"
    {@attach reflow()}
    {@attach scroller}
  >
    {#if stands(RAIL_STAGE.places)}
      {#if onsearch}
        <!-- The search: the Jump palette's field, standing where the rail
             starts. On a phone's sheet a press closes the sheet and opens the
             palette hanging from the bar's glass; on a desk, where the glass
             stands hidden, the palette hangs from this field (GlassCard
             `deskOpener`). The reference layout's landing took Jump off the
             desk's glass and left this field to the sheet alone, so a desk
             had no search (the owner, 2026-12-12: "u have also somehow
             omitted search from the new layout"). -->
        <div class="px-rail-pad-x py-rail-pad-y">
          <button
            data-slot="search"
            aria-haspopup="dialog"
            class={buttonVariants({
              variant: "neutral",
              size: "lg",
              class:
                "mark-line press-tint focus-inset w-full justify-start gap-space-2 px-space-3 type-body text-tx-2 cursor-text",
            })}
            data-glass-opens="jump"
            data-share="jump"
            onclick={() => onsearch()}
            type="button"
          >
            <IconSearch class="flex-none size-icon-16" />
            <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
              >{shellWords.searchAll}</span
            >
          </button>
        </div>
      {/if}
      <!-- The app's places, first, on the phone's sheet: one part with no
           heading. Files for the conversation on screen leads it while one
           is, its count on the row's badge as Fleet's stands (its drawer is
           Shell's); then Fleet. A desk has both in its bars: the board is
           the brand's link, Files a word on the top bar (Shell; owner, on
           the reference layout: "aren't these two buttons redundant here?
           find another place for them"). -->
      {#if sheet}
        <SidebarPart>
          <!-- The pill's host. -->
          <div {@attach highlight(PILL)}>
            <Sidebar.Menu aria-label="Places" gap="tight">
              {#if onfiles && files.session}
                {@const count = filesCount(files.session)}
                <Sidebar.MenuItem>
                  <Sidebar.MenuButton isActive={false} row="nav">
                    {#snippet child({ props })}
                      <button
                        {...props}
                        class="select-none {props.class} mark-line"
                        aria-label={count
                          ? shellWords.filesCounted(count)
                          : shellWords.files}
                        data-sidebar-files
                        onclick={() => onfiles()}
                        type="button"
                      >
                        <IconFiles class="size-icon-16" data-box /><span
                          >{shellWords.files}</span
                        >
                      </button>
                    {/snippet}
                  </Sidebar.MenuButton>
                  {#if count}
                    <Sidebar.MenuBadge>{count}</Sidebar.MenuBadge>
                  {/if}
                </Sidebar.MenuItem>
              {/if}
              <Sidebar.MenuItem>
                <!-- The board is the place while it is on screen; with a
                   conversation or a project open, its row is the one
                   selection. -->
                <Sidebar.MenuButton
                  isActive={onWorkspace && workspace.activeTab === null}
                  row="nav"
                >
                  {#snippet child({ props })}
                    <a
                      href="/session"
                      {...props}
                      class="{props.class} mark-line"
                    >
                      <IconBox class="size-icon-16" data-box />
                      <span>{shellWords.fleet}</span>
                    </a>
                  {/snippet}
                </Sidebar.MenuButton>
                {#if fleetCount}
                  <!-- A status count keeps its status pair whatever the row does:
                     the kit's active and hover inks are for a plain count, and
                     on the live fill the active one reads 3.3:1. -->
                  <Sidebar.MenuBadge
                    data-blocked={asksStore.waitingCount > 0 || undefined}
                    data-flip="pop box"
                    tone="live"
                  >
                    <MorphText steady text={String(fleetCount)} />
                  </Sidebar.MenuBadge>
                {/if}
              </Sidebar.MenuItem>
            </Sidebar.Menu>
          </div>
        </SidebarPart>
      {/if}
    {/if}
    <!-- Recent, the sessions: what the home holds in the rail (its status
         line, the starts under way, the one Recent list). -->
    {#if stands(RAIL_STAGE.recent)}
      <Home active={activeSession} variant="rail" />
    {/if}

    <!-- Projects stand from the first paint, as the board was read for
         this page (home `ready`). Until it is in hand, the list's bones stand
         where its rows will be. -->
    {#if !stands(RAIL_STAGE.projects)}
      <!-- Built in a later slice (`build`). -->
    {:else}
      <!-- Projects, the index of every project: one row each, its running
           count on its mark, which unfolds those sessions under it, grouped
           by the same kind of menu as Recent (area first). A part of the
           rail, its name the header folding it, its controls at its end. It
           travels as Recent above it regroups. -->
      <SidebarPart
        data-flip="box"
        data-regroup="regroup:heading:projects"
        label="Projects"
        ontoggle={() => grouping.toggle(sectionPath("projects"))}
        open={projectsOpen}
        {@attach landRegroup(() => "regroup:heading:projects")}
      >
        {#snippet actions()}
          <GroupMenu
            label={sidebarWords.groupProjects}
            levels={grouping.projects}
            onopenchange={primeProjects}
            onpick={pickProjects}
            options={PROJECT_OPTIONS}
          />
          <!-- Where a forgotten project waits, from the list it left
               (Forgotten projects, /project/forgotten). -->
          <Tip label={projectEndWords.forgottenTitle}>
            {#snippet children(tip)}
              <Button
                {...tip}
                aria-current={path === "/project/forgotten"
                  ? "page"
                  : undefined}
                aria-label={projectEndWords.forgottenTitle}
                href="/project/forgotten"
                size="icon-xs"
                variant="ghost"
              >
                <IconArchive />
              </Button>
            {/snippet}
          </Tip>
          <Tip label="New project">
            {#snippet children(tip)}
              <Button
                {...tip}
                aria-label="New project"
                href="/project/new"
                size="icon-xs"
                variant="ghost"
              >
                <IconPlus />
              </Button>
            {/snippet}
          </Tip>
        {/snippet}
        <SkeletonOf
          label={waitWords.projects}
          loading={!home.ready}
          bones={pickersSidebarProjectsBones}
          empty={pickersSidebarProjectsEmptyBones}
          place={PICKERS_SIDEBAR_PROJECTS_SLOT}
          typical={{ count: 6 }}
        >
          {#if orderedProjects.length === 0}
            <p class="px-space-3 type-meta text-tx-2" data-flip>
              {boardStore.machines.length === 0
                ? sidebarWords.noProjectsNoMachines
                : sidebarWords.noProjects}
            </p>
          {:else}
            <div {@attach highlight(PILL)}>
              <!-- One flat tree, every row keyed: a heading keeps a
                 section's room above it, the rows a list's gap apart. -->
              <ul
                class="kit-tree kit-tree-rail flex w-full flex-col"
                data-sidebar="menu"
                data-slot="sidebar-menu"
              >
                {#each projectRowsDrawn as item (item.key)}
                  {@render projectTreeRow(item)}
                {/each}
              </ul>
              {#if projectScreen?.cut(projectRows)}
                <div aria-hidden="true" {@attach projectScreen.more}></div>
              {/if}
            </div>
          {/if}
        </SkeletonOf>
      </SidebarPart>
    {/if}
    {#if stands(RAIL_STAGE.machines)}
      <!-- The machines: each with its status and its menu (a right-click, a
           long press), then Add machine; how many are online at the head's
           end. -->
      <SidebarPart
        data-flip
        label="Machines"
        ontoggle={() => grouping.toggle(sectionPath("machines"))}
        open={machinesOpen}
      >
        {#snippet actions()}
          <span class="num type-meta text-tx-2">{machinesOnline()} online</span>
        {/snippet}
        <MachinesList rail />
      </SidebarPart>
    {/if}
  </Sidebar.Content>

  <!-- ────────────────────── footer ──────────────────────── -->

  <!-- The rail's foot, a part as every slot of it is, standing at the
       rail's bottom under the content that scrolls. -->
  <SidebarPart data-slot="sidebar-foot" {@attach reflow()}>
    {#if stands(RAIL_STAGE.footer)}
      <!-- Limits are read on machines: with none online the strip would only
         repeat the empty fleet (home `limitsShown`). -->
      {#if home.limitsShown}
        <UsageMeter variant="lines" />
      {/if}
      <!-- One row at every rail width: the product holds no name for the
         reader (a single operator, called "you"), so the user chip is its
         avatar alone and says "You" in its tooltip. -->
      <div class="flex items-center gap-space-1" data-flip>
        <Sidebar.Menu aria-label="User" class="w-auto">
          <Sidebar.MenuItem>
            <!-- The reader's avatar, with their presence on its corner and its
               menu: Appear away, and the machines that count. -->
            <PresenceMenu />
          </Sidebar.MenuItem>
        </Sidebar.Menu>
        <!-- Configure, the theme and the font: the settings in the corner
             (sound and Caw's loop are Configure's, on Devices), the group as
             wide as its three `icon-sm`
             buttons from its first parsed tag, so one arriving as the HTML
             streams in moves none before it along. -->
        <div
          data-slot="sidebar-settings"
          class="ms-auto flex min-w-26 items-center gap-space-1"
        >
          <Tip label="Configure">
            {#snippet children(tip)}
              <Button
                {...tip}
                aria-current={configuring ? "page" : undefined}
                aria-label="Configure"
                current="selected"
                data-rail-configure
                href={configureHref}
                size="icon-sm"
                variant="ghost"
              >
                <IconSettings />
              </Button>
            {/snippet}
          </Tip>
          <IconToggle
            active={isDark}
            label={themeLabel}
            off={IconSun}
            on={IconMoon}
            onclick={toggleTheme}
          />
          <FontMenu />
        </div>
      </div>
    {/if}
  </SidebarPart>
  <SessionHover within={railEl} />
</div>

<!-- end flex column wrapper -->
