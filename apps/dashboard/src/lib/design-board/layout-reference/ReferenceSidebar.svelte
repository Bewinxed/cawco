<script lang="ts" module>
  /** The sidebar's sections, in the order they stand. */
  export type SectionKey = "recent" | "projects" | "fleet";
</script>

<script lang="ts">
  /**
   * The reference layout's sidebar, on the page's ground with no card of
   * its own: the wordmark and the put-away toggle; a line about the fleet;
   * Start session; a row of tool glyphs (expand every section, fold every
   * section, search); Home; then Recent, Projects and Fleet, each heading a
   * fold whose square glyph says whether its rows are out, its rows hung
   * from that glyph by the rail's nesting lines (TreeLine). The rows are
   * the rail's own: a session's SessionRow with its harness's live mark, a
   * project's row with its ProjectMark and running count, the chosen
   * project on the rail's soft pill (`highlight`); a machine's row its OS
   * mark and its live glyph. At the foot, Configure and sound, and the
   * scheme at its end.
   */
  import { shellWords } from "@cawco/core/words/shell";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { spawnWords } from "@cawco/core/words/spawn";
  import cawcoIcon from "#lib/assets/brand/cawco-icon.png";
  import { lastAt } from "#lib/cawco/home/home-state.svelte.js";
  import type { BoardRow } from "#lib/cawco/links.js";
  import { rowHref } from "#lib/cawco/links.js";
  import { markHue } from "#lib/cawco/mark.js";
  import OsMark from "#lib/cawco/OsMark.svelte";
  import ProjectMark from "#lib/cawco/ProjectMark.svelte";
  import type { ProjectRow } from "#lib/cawco/projects.js";
  import { folderOf } from "#lib/cawco/projects.js";
  import SessionRow, { ROW_PILL } from "#lib/cawco/SessionRow.svelte";
  import type { Machine } from "#lib/cawco/stores/board.svelte.js";
  import TreeLine from "#lib/cawco/TreeLine.svelte";
  import TreeMark from "#lib/cawco/TreeMark.svelte";
  import { flatTree, lineAttrs } from "#lib/cawco/tree-lines.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { IconToggle } from "#lib/components/ui/icon-toggle/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconCollapseOthers,
    IconExpandAll,
    IconHome,
    IconMoon,
    IconPlus,
    IconSearch,
    IconSectionFold,
    IconSectionUnfold,
    IconSettings,
    IconSidebar,
    IconSound,
    IconSoundOff,
    IconSun,
  } from "#lib/icons.js";
  import { setSound, sound } from "#lib/platform/feel.svelte.js";
  import { theme, toggleTheme } from "#lib/theme.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";

  let {
    fleetLine,
    recent,
    projects,
    machines,
    selected,
    now,
    onhide,
    onstart,
  }: {
    /** What the fleet is doing, in a line under the wordmark. */
    fleetLine: string;
    /** The sessions most recently written to, newest first. */
    recent: BoardRow[];
    /** Every project, with how many of its sessions run now. */
    projects: { project: ProjectRow; running: number }[];
    machines: Machine[];
    /** The project on the page: its row takes the pill. */
    selected: string;
    /** The clock the rows' ages are read against. */
    now: number;
    /** Puts the sidebar away. */
    onhide: () => void;
    /** Start session. */
    onstart: () => void;
  } = $props();

  const SECTIONS: { key: SectionKey; label: string }[] = [
    { key: "recent", label: sidebarWords.recent },
    { key: "projects", label: "Projects" },
    { key: "fleet", label: "Fleet" },
  ];

  /** The sections whose rows are folded away. */
  let folded = $state<SectionKey[]>([]);
  const toggle = (key: SectionKey) => {
    folded = folded.includes(key)
      ? folded.filter((one) => one !== key)
      : [...folded, key];
  };

  /** A row of a section's tree: its heading, or one of its rows. */
  type Node =
    | { kind: "heading"; key: SectionKey; label: string }
    | { kind: "session"; row: BoardRow }
    | { kind: "project"; project: ProjectRow; running: number }
    | { kind: "machine"; machine: Machine };

  const rowsOf = (key: SectionKey): Node[] => {
    if (folded.includes(key)) {
      return [];
    }
    switch (key) {
      case "recent":
        return recent.map((row) => ({ kind: "session", row }));
      case "projects":
        return projects.map(({ project, running }) => ({
          kind: "project",
          project,
          running,
        }));
      case "fleet":
        return machines.map((machine) => ({ kind: "machine", machine }));
      default:
        return key satisfies never;
    }
  };

  const keyOf = (node: Node): string => {
    switch (node.kind) {
      case "heading":
        return `heading:${node.key}`;
      case "session":
        return `session:${node.row.id}`;
      case "project":
        return `project:${node.project.id}`;
      case "machine":
        return `machine:${node.machine.machineId}`;
      default:
        return node satisfies never;
    }
  };

  const trees = $derived(
    SECTIONS.map((section) => ({
      ...section,
      rows: flatTree<Node>(
        [{ kind: "heading", key: section.key, label: section.label }],
        (node) => (node.kind === "heading" ? rowsOf(node.key) : []),
        keyOf
      ),
    }))
  );

  const ageOf = (row: BoardRow): string => {
    const at = lastAt(row);
    return at === 0 ? "" : formatAgeShort(at, now);
  };

  const PILL = {
    rows: "[data-rail-row]",
    selected: `[data-active="true"], ${ROW_PILL.selected}`,
    ghost: false,
  };

  const isDark = $derived(theme.resolved === "dark");
</script>

{#snippet heading(key: SectionKey, label: string)}
  {@const open = !folded.includes(key)}
  <Sidebar.MenuButton isActive={false} row="list">
    {#snippet child({ props })}
      <button
        {...props}
        aria-expanded={open}
        class="{props.class} text-tx-2"
        onclick={() => toggle(key)}
        type="button"
      >
        <TreeMark faceAlways {open} rowToggles>
          {#snippet face()}
            {#if open}
              <IconSectionFold aria-hidden="true" class="size-icon-md" />
            {:else}
              <IconSectionUnfold aria-hidden="true" class="size-icon-md" />
            {/if}
          {/snippet}
        </TreeMark>
        <span
          class="min-w-0 flex-auto overflow-clip text-ellipsis whitespace-nowrap"
          >{label}</span
        >
      </button>
    {/snippet}
  </Sidebar.MenuButton>
{/snippet}

{#snippet projectRow(project: ProjectRow, running: number)}
  {@const here = project.id === selected}
  <Sidebar.MenuButton isActive={here} row="list">
    {#snippet child({ props })}
      <a
        {...props}
        aria-current={here ? "page" : undefined}
        class="{props.class} mark-line"
        href="/project/{project.id}"
      >
        <ProjectMark
          count={running}
          hue={markHue(folderOf(project))}
          name={project.name}
        />
        <span
          class="min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap"
          >{project.name}</span
        >
      </a>
    {/snippet}
  </Sidebar.MenuButton>
{/snippet}

{#snippet machineRow(machine: Machine)}
  {@const online = machine.status === "online"}
  <Sidebar.MenuButton isActive={false} row="list">
    {#snippet child({ props })}
      <a {...props} class="{props.class} mark-line" href="/config/machines">
        <TreeMark faceAlways>
          {#snippet face()}
            <OsMark class="size-icon-sm" os={machine.os} />
          {/snippet}
        </TreeMark>
        <span
          class="min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap"
          >{machine.hostname}</span
        >
        <LiveDot status={online ? "working" : "away"} />
        <span class="sr-only">{online ? "online" : "away"}</span>
      </a>
    {/snippet}
  </Sidebar.MenuButton>
{/snippet}

<div
  class="flex h-full min-w-0 flex-1 flex-col overflow-hidden text-tx"
  data-slot="reference-sidebar"
>
  <Sidebar.Header>
    <!-- The wordmark, and the put-away toggle at the row's end. -->
    <div class="flex items-center gap-space-1">
      <a
        class="flex min-w-0 flex-1 items-center gap-space-2 px-space-2 no-underline"
        href="/session"
      >
        <img
          alt=""
          class="size-space-4 flex-none rounded-xs outline -outline-offset-1 outline-image-edge"
          height="18"
          src={cawcoIcon}
          width="18"
        />
        <span
          class="wordmark min-w-0 overflow-clip text-base text-ellipsis whitespace-nowrap text-tx"
          >Caw&amp;Co</span
        >
      </a>
      <Tip label={sidebarWords.hideSidebar}>
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label={sidebarWords.hideSidebar}
            icon={IconSidebar}
            onclick={onhide}
            size="icon-sm"
            tone="quiet"
            variant="ghost"
          />
        {/snippet}
      </Tip>
    </div>
    <!-- What the fleet is doing, then the one thing started from here. -->
    <div class="flex flex-col items-start gap-space-3 px-space-2 pt-space-3">
      <p class="type-body text-pretty text-tx-2">{fleetLine}</p>
      <Button
        icon={IconPlus}
        label={spawnWords.startSession}
        onclick={onstart}
        size="sm"
      />
    </div>
    <!-- The lists' tools: every section out, every section folded, search. -->
    <div class="flex items-center gap-space-1 px-space-1 pt-space-4">
      <Tip label="Expand all">
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label="Expand all"
            icon={IconExpandAll}
            onclick={() => {
              folded = [];
            }}
            size="icon-sm"
            tone="quiet"
            variant="ghost"
          />
        {/snippet}
      </Tip>
      <Tip label="Collapse all">
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label="Collapse all"
            icon={IconCollapseOthers}
            onclick={() => {
              folded = SECTIONS.map((section) => section.key);
            }}
            size="icon-sm"
            tone="quiet"
            variant="ghost"
          />
        {/snippet}
      </Tip>
      <Tip keys="⌘K" label="Search">
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label="Search"
            icon={IconSearch}
            size="icon-sm"
            tone="quiet"
            variant="ghost"
          />
        {/snippet}
      </Tip>
    </div>
  </Sidebar.Header>

  <Sidebar.Content pad="rail">
    <div {@attach highlight(PILL)}>
      <Sidebar.Group pad="rail">
        <Sidebar.Menu aria-label="Places" gap="tight">
          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={false} row="nav">
              {#snippet child({ props })}
                <a {...props} class="{props.class} mark-line" href="/session">
                  <IconHome class="size-icon-md" data-box />
                  <span>Home</span>
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.Group>
      {#each trees as tree (tree.key)}
        <Sidebar.Group pad="rail">
          <ul
            aria-label={tree.label}
            class="kit-tree kit-tree-rail flex w-full flex-col"
            data-sidebar="menu"
            data-slot="sidebar-menu"
          >
            {#each tree.rows as item (item.key)}
              {@const node = item.node}
              <li
                class={[
                  "kit-tree-row",
                  node.kind === "heading"
                    ? "group/menu-item"
                    : "group/menu-sub-item",
                ]}
                {...lineAttrs(item.line)}
                data-line-open={(node.kind === "heading" &&
                  !folded.includes(node.key)) ||
                  undefined}
                style:--line-depth={item.line.depth}
              >
                <TreeLine line={item.line} />
                {#if node.kind === "heading"}
                  {@render heading(node.key, node.label)}
                {:else if node.kind === "session"}
                  <SessionRow
                    compact
                    href={rowHref(node.row.id)}
                    instance={node.row}
                    machineId={node.row.machineId}
                    peek={false}
                    title={node.row.title ?? ""}
                    trail={ageOf(node.row)}
                  />
                {:else if node.kind === "project"}
                  {@render projectRow(node.project, node.running)}
                {:else}
                  {@render machineRow(node.machine)}
                {/if}
              </li>
            {/each}
          </ul>
        </Sidebar.Group>
      {/each}
    </div>
  </Sidebar.Content>

  <Sidebar.Footer>
    <div class="flex items-center gap-space-1">
      <Tip label="Configure">
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label="Configure"
            href="/config"
            icon={IconSettings}
            size="icon-sm"
            tone="quiet"
            variant="ghost"
          />
        {/snippet}
      </Tip>
      <IconToggle
        active={sound.on}
        ariaLabel="Sound"
        label={sound.on ? "Turn sound off" : "Turn sound on"}
        off={IconSoundOff}
        on={IconSound}
        onclick={() => setSound(!sound.on)}
        pressed={sound.on}
      />
      <div class="ms-auto">
        <IconToggle
          active={isDark}
          label={isDark ? shellWords.darkMode : shellWords.lightMode}
          off={IconSun}
          on={IconMoon}
          onclick={toggleTheme}
        />
      </div>
    </div>
  </Sidebar.Footer>
</div>
