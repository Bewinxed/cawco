<script lang="ts">
  /**
   * The sidebar's Recent list, drawn flat (for
   * the owner's pick): the same sessions, newest first, grouped by the same
   * levels the reader picks in its menu (grouping.svelte.ts), with no tree
   * under them. A section is parted from the one above it by room and its
   * heading alone, no seam; a day is a small label, a project a quiet
   * heading with no tile, and its sessions stand one indent under it with
   * no nesting lines, so a title starts where a tree's third level's mark
   * did. A day's label folds its sessions, as a tree parent did (Older
   * starts folded and says how many it holds); a project's heading opens
   * the project.
   *
   * Each session is the one session row (SessionRow), as Recent draws it:
   * its mark says its status, its age stands in the rail's column, Done
   * archives it, and its mark unfolds its delegates under it a step in,
   * the older ones behind their "N older" row, as every list hangs them
   * (OlderDelegates), open in the same set as the tree list's.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { waitWords } from "@cawco/core/words/waits";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import pickersRecentListBones from "#lib/components/ui/skeleton/bones/pickers-recent-list.bones.json";
  import pickersRecentListEmptyBones from "#lib/components/ui/skeleton/bones/pickers-recent-list.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { formatAgeShort, formatDistanceToNow } from "#lib/utils/time.js";
  import { regroup, regroupPrimer } from "../../platform/motion/share.svelte";
  import { type BoardRow, rowHref, sessionTitle } from "../links";
  import { olderOut } from "../OlderRows.svelte";
  import { type Reading, runningIds } from "../older";
  import { openTrees, type TreeList } from "../open-trees.svelte";
  import { RAIL_STAGE, railHeld, railKept } from "../rail-build.svelte";
  import SessionRow, { ROW_PILL } from "../SessionRow.svelte";
  import { isFailed } from "../stores/board.svelte";
  import { type FlatRow, flatTree } from "../tree-lines";
  import { projectHref } from "../workspace/tabs";
  import FilterMenu from "./FilterMenu.svelte";
  import GroupMenu from "./GroupMenu.svelte";
  import { grouping, inForce, RECENT_OPTIONS } from "./grouping.svelte";
  import {
    archive,
    clock,
    home,
    instanceTitle,
    lastAt,
    projectOfRow,
  } from "./home-state.svelte";
  import OlderDelegates from "./OlderDelegates.svelte";
  import {
    groupEntries,
    type RecentEntry,
    type RecentGroup,
    type RecentStatus,
    recentEntries,
    type SessionEntry,
    type StoredEntry,
  } from "./recent.svelte";
  import { type Branch, branchOf, inFront } from "./session-branches";

  let {
    active,
    variant,
  }: {
    /** The conversation in front: its row takes the selection pill. */
    active: string | null;
    /** The rail's, or the phone home's: each keeps its own unfolded trees. */
    variant: "rail" | "page";
  } = $props();

  const levels = $derived(inForce(grouping.recent));
  /** The phone's sheet built before its first open: its rows come a few a slice (rail-build). */
  const build = railKept()?.build;
  /** Held while the phone's sheet is closed (rail-build `railHeld`). */
  const heldEntries = railHeld(recentEntries);
  const entries = $derived(heldEntries());
  const groups = $derived(groupEntries(entries, levels));
  /** No project heading over the rows: each row names its own under its title. */
  const tall = $derived(!levels.includes("project"));
  const stale = $derived(home.stale);

  /** The section, for the root a regroup moves (`data-regroup-root`). */
  let section = $state<HTMLElement | null>(null);
  const regroupRoot = (): HTMLElement | null =>
    section?.closest<HTMLElement>("[data-regroup-root]") ?? section;
  const prime = regroupPrimer(regroupRoot);
  function pick(at: number, by: (typeof RECENT_OPTIONS)[number]): void {
    const root = regroupRoot();
    if (!root) {
      grouping.pickRecent(at, by);
      return;
    }
    regroup(root, () => grouping.pickRecent(at, by));
  }

  /** The status word a row is read out with: never drawn, its mark says it. */
  const WORD: Partial<Record<RecentStatus, string>> = {
    working: "Working",
    yours: sidebarWords.yourTurn,
  };

  const ageAt = (at: number): string =>
    at === 0 ? "" : formatAgeShort(at, clock.now);
  const hintAt = (at: number): string =>
    at === 0
      ? "No activity recorded"
      : `${sidebarWords.lastActivity} ${formatDistanceToNow(new Date(at))}`;

  /* ── A session's delegates, unfolded under it as every list hangs them ── */

  /** What the older rule reads of the fleet. */
  const heldReading = railHeld<Reading>(() => ({
    lastAt,
    now: clock.now,
    running: runningIds(),
  }));
  const reading = $derived(heldReading());

  /** A row under a heading: a session (one of the list's, or a delegate under one), its "N older" row, or a stored transcript. */
  type Node =
    | ({ kind: "session"; count: number; row: BoardRow } & (
        { entry: SessionEntry; node: null } | { entry: null; node: Branch }
      ))
    | { kind: "older"; node: Branch }
    | { kind: "stored"; entry: StoredEntry };

  const entryNode = (entry: RecentEntry): Node =>
    entry.kind === "stored"
      ? { kind: "stored", entry }
      : {
          kind: "session",
          row: entry.row,
          count: entry.under.length,
          entry,
          node: null,
        };
  const branchNode = (node: Branch): Node => ({
    kind: "session",
    row: node.row,
    count: node.count,
    entry: null,
    node,
  });

  /** Whether a row's own rows are out under it. */
  function isOpen(node: Node): boolean {
    if (node.kind === "stored") {
      return false;
    }
    if (node.kind === "session") {
      return node.count > 0 && openTrees.has(node.row.id, LIST);
    }
    return olderOut(node.node.row.id, inFront(node.node.older, active), LIST);
  }

  /** What hangs under a session while it is open: its recent delegates, then its "N older" row. */
  function kidsOf(node: Node): Node[] {
    if (node.kind !== "session" || !isOpen(node)) {
      return [];
    }
    const own =
      node.node === null
        ? branchOf(node.entry.row, node.entry.under, reading)
        : node.node;
    return [
      ...own.recent.map(branchNode),
      ...(own.older.length > 0 ? [{ kind: "older" as const, node: own }] : []),
    ];
  }

  const keyOf = (node: Node): string => {
    switch (node.kind) {
      case "session":
        return `session:${node.row.id}`;
      case "stored":
        return `stored:${node.entry.key}`;
      case "older":
        return `older:${node.node.row.id}`;
      default:
        return node satisfies never;
    }
  };

  /** A heading's sessions, each followed by what it has unfolded. */
  const rowsOf = (list: RecentEntry[]): FlatRow<Node>[] =>
    flatTree(list.map(entryNode), kidsOf, keyOf);
  /** A box of older delegates' trees: their rows, flat. */
  const olderRows = (trees: Branch[]): FlatRow<Node>[] =>
    flatTree(trees.map(branchNode), kidsOf, keyOf);

  /** A heading's look by what it groups: a day the small label, any other the quiet heading. */
  const isDay = (group: RecentGroup): boolean => group.by === "day";

  const PICKERS_RECENT_LIST_SLOT = "pickers:recent-list";
  /** Its unfolded sessions are the rail's Recent's: one set with the tree list. */
  const LIST: TreeList = $derived(
    variant === "rail" ? "rail-recent" : "home-recent"
  );
</script>

<!-- A row under a heading, indented a step for each level it hangs at (a
     delegate under its session), with no nesting line. -->
{#snippet entry(item: FlatRow<Node>)}
  {@const node = item.node}
  <li
    class="group/menu-sub-item ps-(--flat-indent)"
    data-bones-row
    data-flip="box"
    style:--flat-indent="calc({item.line.depth} * var(--spacing-space-3))"
  >
    {#if node.kind === "stored"}
      {@const { info, machineId, project } = node.entry}
      <SessionRow
        active={active !== null && active === info.sessionId}
        compact={!tall}
        hint={hintAt(info.lastModified)}
        href={rowHref(info.sessionId)}
        {info}
        line={tall ? project.name : ""}
        {machineId}
        mark={node.entry.mark}
        peek={false}
        quiet
        regroup="regroup:stored:{node.entry.key}"
        {stale}
        title={sessionTitle(info)}
        trail={ageAt(info.lastModified)}
        word={WORD[node.entry.status]}
      />
    {:else if node.kind === "session"}
      {@const { row, count, entry } = node}
      <SessionRow
        active={active === row.id}
        compact={entry === null || !tall}
        fold={count > 0
          ? {
              count,
              open: isOpen(node),
              ontoggle: () => openTrees.toggle(row.id, LIST),
            }
          : null}
        hint={hintAt(lastAt(row))}
        href={rowHref(row.id)}
        instance={row}
        line={entry && tall ? projectOfRow(row) : ""}
        machineId={row.machineId}
        mark={entry?.mark}
        onarchive={entry &&
        (entry.status === "yours" || isFailed(row)) &&
        home.archivable(row)
          ? () => archive(home.treeOf(row.id))
          : undefined}
        peek={false}
        quiet={!(entry?.status === "needs" || entry?.unread)}
        regroup="regroup:session:{row.id}"
        {stale}
        title={instanceTitle(row)}
        trail={ageAt(lastAt(row))}
        word={entry ? WORD[entry.status] : undefined}
      />
    {:else}
      <!-- Its older delegates, in a box of their own under the row. -->
      <OlderDelegates
        {active}
        flatten={olderRows}
        list={LIST}
        out={isOpen(node)}
        own={node.node}
        row={entry}
      />
    {/if}
  </li>
{/snippet}

{#snippet group(one: RecentGroup)}
  {@const open = !grouping.folded(one.path)}
  <li class="flex flex-col" data-flip="box" data-recent-group={one.path}>
    <!-- A day is a small label that folds its sessions (Older starts
         folded, its count beside it); any other grouping (a project, an
         area, a machine) is a quiet heading with no tile, a project's
         opening its page. -->
    {#if isDay(one)}
      <button
        aria-expanded={open}
        class="focus-inset flex h-space-6 min-w-0 cursor-pointer items-center gap-space-2 rounded-xs border-none bg-transparent px-space-2 text-start text-tx-2 type-meta hover:text-tx"
        data-regroup="regroup:group:{one.path}"
        onclick={() => grouping.toggle(one.path)}
        type="button"
        ><span class="min-w-0 truncate">{one.label}</span>
        {#if !open}
          <span class="num flex-none">{one.entries.length}</span>
        {/if}</button
      >
    {:else if one.by === "project" && one.key}
      <a
        class="focus-inset flex h-space-6 min-w-0 items-center rounded-xs px-space-2 text-tx-2 no-underline type-label hover:text-tx"
        data-regroup="regroup:group:{one.path}"
        href={projectHref(one.key)}
        ><span class="min-w-0 truncate">{one.label}</span></a
      >
    {:else}
      <span
        class="flex h-space-6 min-w-0 items-center px-space-2 text-tx-2 type-label"
        data-regroup="regroup:group:{one.path}"
        ><span class="min-w-0 truncate">{one.label}</span></span
      >
    {/if}
    {#if open}
      <ul
        class={["m-0 flex list-none flex-col p-0", !isDay(one) && "ps-space-3"]}
      >
        {#if one.groups}
          {#each one.groups as inner (inner.path)}
            {@render group(inner)}
          {/each}
        {:else}
          {#each rowsOf(one.entries) as item (item.key)}
            {@render entry(item)}
          {/each}
        {/if}
      </ul>
    {/if}
  </li>
{/snippet}

<!-- A section of the rail: room above it and its name in strong ink, its
     controls (the groupings, the filter) at its end; no seam. -->
<Sidebar.Group
  bind:ref={section}
  aria-label={sidebarWords.recent}
  data-flip="box"
  data-slot="recent"
  pad="rail"
>
  <Sidebar.GroupLabel end="action" pad="rail" seam="room">
    <span
      class="min-w-0 flex-auto overflow-hidden text-ellipsis whitespace-nowrap"
      >{sidebarWords.recent}</span
    >
    <GroupMenu
      label={sidebarWords.groupSessions}
      levels={grouping.recent}
      onopenchange={prime}
      onpick={pick}
      options={RECENT_OPTIONS}
    />
    <FilterMenu />
  </Sidebar.GroupLabel>
  <SkeletonOf
    bones={pickersRecentListBones}
    count={entries.length}
    empty={pickersRecentListEmptyBones}
    label={waitWords.recentSessions}
    loading={!home.ready}
    place={PICKERS_RECENT_LIST_SLOT}
    typical={{ count: 3 }}
  >
    {#if entries.length === 0}
      <p class="m-0 px-space-3 py-space-2 type-meta text-tx-2" data-flip>
        {sidebarWords.recentNone}
      </p>
    {:else}
      <div {@attach highlight(ROW_PILL)}>
        <ul class="m-0 flex list-none flex-col gap-space-2 p-0">
          {#if levels.length === 0}
            {#each build ? build.rows(rowsOf(entries), RAIL_STAGE.recent) : rowsOf(entries) as item (item.key)}
              {@render entry(item)}
            {/each}
          {:else}
            {#each build ? build.rows(groups, RAIL_STAGE.recent) : groups as one (one.path)}
              {@render group(one)}
            {/each}
          {/if}
        </ul>
      </div>
    {/if}
  </SkeletonOf>
</Sidebar.Group>
