<script lang="ts">
  /**
   * The sidebar's one Recent list (tsk-323), the rail's and the phone
   * home's: every session the person started or wrote in (recent.svelte.ts),
   * newest first by their own last word, grouped by the levels the reader
   * picks in its menu (grouping.svelte.ts: Day then Project until they
   * pick). Under Day, Older is grouped by levels of its own, from the menu on
   * its heading, and ends at a week: what is older stands in one last group.
   * Every level is a tree parent with its mark (GroupParent), its
   * rows hung from it by the rail's nesting lines (tree-lines.ts), and
   * folds on its row; Older and every group in it start folded, each saying
   * what it keeps out of sight (GroupTally).
   *
   * A group lists six sessions (older.ts), the rest in the scrolling box of
   * its "N older" row, so opening one never adds more than a few rows; a day
   * lists every one where days are the only level.
   *
   * A row is the one session row (SessionRow): its mark says its status (the
   * echo for Working, a dot for Needs you or a failure), never a word on
   * screen; its name is 500 while it needs the reader or holds a reply they
   * have not read, 400 otherwise; its age stands in the rail's column. A
   * delegate never has a row of its own: its session's mark counts them and
   * opens them, as every tree in the app opens (motion/branch). Done is the
   * row's archive (its press, its swipe), offered on a Your turn row and on
   * one that failed: the row closes where it stood and the rows under it
   * slide up (motion/rows `reflow`, the rail's own).
   *
   * The whole tree is one flat keyed list (tree-lines.ts `flatTree`): the
   * group parents, the sessions, the delegates a session has unfolded and
   * the "N older" row under either, each a row keyed by what it is (a group
   * by its path, a session by its id), its depth and its siblings carried
   * to a reader by `aria-level`, `aria-posinset` and `aria-setsize`. A pick
   * in the menu regroups the list behind it (motion/share `regroup`): the
   * same rows are reordered, never rebuilt, and each row's own box moves to
   * its new place; its lines are its own and stand there from the first
   * frame.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { waitWords } from "@cawco/core/words/waits";
  import pickersRecentListBones from "#lib/components/ui/skeleton/bones/pickers-recent-list.bones.json";
  import pickersRecentListEmptyBones from "#lib/components/ui/skeleton/bones/pickers-recent-list.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { formatAgeShort, formatDistanceToNow } from "#lib/utils/time.js";
  import {
    type BranchOptions,
    branch,
  } from "../../platform/motion/branch.svelte";
  import { regroup, regroupPrimer } from "../../platform/motion/share.svelte";
  import { type BoardRow, rowHref, sessionTitle } from "../links";
  import OlderRows, { olderOut } from "../OlderRows.svelte";
  import { listedOf, pressingNow } from "../older";
  import { openTrees, type TreeList } from "../open-trees.svelte";
  import {
    RAIL_STAGE,
    railHeld,
    railHeldText,
    railKept,
    screenRows,
  } from "../rail-build.svelte";
  import SessionRow from "../SessionRow.svelte";
  import SidebarHead from "../SidebarHead.svelte";
  import SidebarPart from "../SidebarPart.svelte";
  import { isFailed } from "../stores/board.svelte";
  import TreeLine from "../TreeLine.svelte";
  import { type FlatRow, flatTree, headedTree, lineAttrs } from "../tree-lines";
  import FilterMenu from "./FilterMenu.svelte";
  import GroupMenu from "./GroupMenu.svelte";
  import GroupParent from "./GroupParent.svelte";
  import GroupTally from "./GroupTally.svelte";
  import {
    grouping,
    inForce,
    OLDER_OPTIONS,
    RECENT_OPTIONS,
    sectionPath,
  } from "./grouping.svelte";
  import {
    archive,
    home,
    instanceTitle,
    lastAt,
    projectOfRow,
  } from "./home-state.svelte";
  import OlderDelegates from "./OlderDelegates.svelte";
  import {
    type RecentEntry,
    type RecentGroup,
    type RecentStatus,
    recentEntries,
    recentGroups,
    type SessionEntry,
    type StoredEntry,
    type Tally,
    tallyOf,
  } from "./recent.svelte";
  import { type Branch, branchOf, inFront } from "./session-branches";
  import { wantOf } from "./want";

  let {
    variant,
    active,
  }: {
    /** The rail's, or the phone home's: each keeps its own unfolded trees. */
    variant: "rail" | "page";
    /** The conversation in front: its row is the selected one. */
    active: string | null;
  } = $props();

  /** The phone's sheet built before its first open: its screen of rows comes a few a slice (rail-build). */
  const build = railKept()?.build;
  /** The rail's (wide or the phone's sheet) and the phone home's: a screen of rows at a time (rail-build `ScreenRows`). */
  const screen = screenRows(RAIL_STAGE.recent, () => rows.length);

  const list: TreeList = $derived(
    variant === "rail" ? "rail-recent" : "home-recent"
  );
  const levels = $derived(inForce(grouping.recent));
  /** Older's own, where days are the first level. */
  const olderLevels = $derived(inForce(grouping.older));
  /** The section's rows are out (its head's fold). */
  const sectionOpen = $derived(!grouping.folded(sectionPath("recent")));
  /** Held while the phone's sheet is closed (rail-build `railHeld`). */
  const heldEntries = railHeld(recentEntries);
  const entries = $derived(heldEntries());
  const groups = $derived(recentGroups(entries, levels, olderLevels));
  const stale = $derived(home.stale);
  /** What each conversation that needs the person asks, by its session. */
  const heldWants = railHeld(
    () =>
      new Map(
        home.needs.flatMap((item) =>
          item.kind === "conversation"
            ? [[item.instanceId, wantOf(item)] as const]
            : []
        )
      )
  );
  const wants = $derived(heldWants());
  /** What a row of the list wants of the person: its ask, or why it failed. */
  const wantIn = (row: BoardRow): string | undefined =>
    wants.get(row.id) ||
    (isFailed(row) ? row.lastError : undefined) ||
    undefined;

  /** The section, for the root a regroup moves (`data-regroup-root`). */
  let section = $state<HTMLElement | null>(null);

  /** The root a regroup moves: the rail's content, or the section. */
  const regroupRoot = (): HTMLElement | null =>
    section?.closest<HTMLElement>("[data-regroup-root]") ?? section;
  /** While the menu is open, the rows are read ahead of a press (motion/share). */
  const prime = regroupPrimer(regroupRoot);

  /** A press in a menu: the list regroups, its rows moving to their new places. */
  function pick(change: () => void): void {
    const root = regroupRoot();
    if (root) {
      regroup(root, change);
    } else {
      change();
    }
  }

  /** The status word a row is read out with: never drawn, its mark says it. */
  const WORD: Partial<Record<RecentStatus, string>> = {
    working: "Working",
    yours: sidebarWords.yourTurn,
  };

  /** Ages held with the rows while the lists are unseen (rail-build `railHeldText`). */
  const heldAge = railHeldText();
  /** A row's age, by its row's key: when it last moved (a stored transcript, when its file last changed). */
  const ageAt = (key: string, at: number): string =>
    heldAge(key, () => (at === 0 ? "" : dueText(at, formatAgeShort)));
  const hintAt = (at: number): string =>
    at === 0
      ? "No activity recorded"
      : `${sidebarWords.lastActivity} ${formatDistanceToNow(new Date(at))}`;
  const ageOf = (row: BoardRow): string => ageAt(row.id, lastAt(row));
  const ageHint = (row: BoardRow): string => hintAt(lastAt(row));

  /* ── What a folded group of Older keeps out of sight ───────────────── */

  /** Whether a group is Older, the list's heading with a menu of its own. */
  const isOlder = (group: RecentGroup): boolean => group.path === "day:older";
  /** Whether a group stands in that Older. */
  const inOlder = (group: RecentGroup): boolean =>
    group.path.startsWith("day:older/");
  /** The dot its mark wears for what it holds: needing the person wins over failed. */
  const statusOf = (tally: Tally): "attn" | "fail" | undefined => {
    if (tally.needs > 0) {
      return "attn";
    }
    return tally.failed > 0 ? "fail" : undefined;
  };

  /* ── A session's delegates, as every tree in the app hangs them ────── */

  /** What the older rule reads of the fleet. */
  const heldPressing = railHeld(pressingNow);
  const pressing = $derived(heldPressing());
  /** Whether a session of the list, or one it started, is pressing: always listed (older.ts). */
  const entryPressing = (entry: RecentEntry): boolean =>
    entry.kind === "session" &&
    (entry.status === "working" || entry.waits || entry.under.some(pressing));
  /** Whether the conversation in front is one of these, or under one. */
  const entriesInFront = (held: RecentEntry[]): boolean =>
    active !== null &&
    held.some((entry) =>
      entry.kind === "stored"
        ? entry.info.sessionId === active
        : entry.row.id === active ||
          entry.under.some((row) => row.id === active)
    );

  /* ── The list as one flat tree ─────────────────────────────────────── */

  /**
   * A row of the list: a group parent, a session (one of the list's, or a
   * delegate under one, `node`), a session's "N older" row or a group's
   * (`rest`), or a transcript stored on a machine. `tall`: a row of two
   * lines, naming its project under its title, as no project stands above it.
   */
  type Node =
    | { kind: "group"; group: RecentGroup }
    | ({ kind: "session"; count: number; row: BoardRow; tall: boolean } & (
        { entry: SessionEntry; node: null } | { entry: null; node: Branch }
      ))
    | { kind: "older"; node: Branch }
    | { kind: "rest"; entries: RecentEntry[]; group: RecentGroup }
    | { kind: "stored"; entry: StoredEntry; tall: boolean };

  const groupNode = (group: RecentGroup): Node => ({ kind: "group", group });
  const entryNode = (entry: RecentEntry, tall: boolean): Node =>
    entry.kind === "stored"
      ? { kind: "stored", entry, tall }
      : {
          kind: "session",
          row: entry.row,
          count: entry.under.length,
          entry,
          node: null,
          tall,
        };
  const branchNode = (node: Branch): Node => ({
    kind: "session",
    row: node.row,
    count: node.count,
    entry: null,
    node,
    tall: false,
  });
  /** A group's rows: its sessions, six and an "N older" row for the rest (older.ts), then its groups. */
  const groupKids = (group: RecentGroup): Node[] => {
    const { listed, older } = group.whole
      ? { listed: group.sessions, older: [] }
      : listedOf(group.sessions, entryPressing);
    return [
      ...listed.map((entry) => entryNode(entry, group.tall)),
      ...(older.length > 0
        ? [{ kind: "rest" as const, entries: older, group }]
        : []),
      ...group.groups.map(groupNode),
    ];
  };

  /** Whether a row's own rows are out under it. */
  function isOpen(node: Node): boolean {
    if (node.kind === "stored") {
      return false;
    }
    if (node.kind === "group") {
      return !grouping.folded(node.group.fold);
    }
    if (node.kind === "session") {
      return node.count > 0 && openTrees.has(node.row.id, list);
    }
    if (node.kind === "rest") {
      return olderOut(node.group.path, entriesInFront(node.entries), list);
    }
    return olderOut(node.node.row.id, inFront(node.node.older, active), list);
  }

  /** What hangs under a row while it is open: the next level, or a session's delegates. */
  function kidsOf(node: Node): Node[] {
    if (
      node.kind === "older" ||
      node.kind === "rest" ||
      node.kind === "stored" ||
      !isOpen(node)
    ) {
      return [];
    }
    if (node.kind === "group") {
      return groupKids(node.group);
    }
    const own =
      node.node === null
        ? branchOf(node.entry.row, node.entry.under, pressing)
        : node.node;
    return [
      ...own.recent.map(branchNode),
      ...(own.older.length > 0 ? [{ kind: "older" as const, node: own }] : []),
    ];
  }

  /** A row's key: a group by its path, a session by its id, wherever it moves. */
  const keyOf = (node: Node): string => {
    switch (node.kind) {
      case "group":
        return `group:${node.group.path}`;
      case "session":
        return `session:${node.row.id}`;
      case "stored":
        return `stored:${node.entry.key}`;
      case "older":
        return `older:${node.node.row.id}`;
      case "rest":
        return `rest:${node.group.path}`;
      default:
        return node satisfies never;
    }
  };

  /**
   * The one flat list: ungrouped, the sessions; grouped, the first level's
   * groups as the list's headings (SidebarHead, `headedTree`), taking no
   * level of their own, their rows under them on the list's edge.
   */
  const rows = $derived(
    levels.length === 0
      ? flatTree(
          entries.map((entry) => entryNode(entry, true)),
          kidsOf,
          keyOf
        ).map((row) => ({
          ...row,
          head: false,
        }))
      : headedTree(flatTree(groups.map(groupNode), kidsOf, keyOf))
  );
  /** Its last row is a heading, folded. */
  const endsOnHead = $derived(rows.at(-1)?.head ?? false);
  /** The rows the list draws now: a screen at a time, built a slice at a time in the phone's sheet. */
  const rowsDrawn = $derived.by(() => {
    const shown = screen?.of(rows) ?? rows;
    return build ? build.rows(shown, RAIL_STAGE.recent) : shown;
  });
  /** A box of older delegates' trees: their rows, flat, under the box. */
  const olderRows = (trees: Branch[]): FlatRow<Node>[] =>
    flatTree(trees.map(branchNode), kidsOf, keyOf);
  /** A box of a group's older sessions: their rows, flat, under the box. */
  const restRows =
    (tall: boolean) =>
    (held: RecentEntry[]): FlatRow<Node>[] =>
      flatTree(
        held.map((entry) => entryNode(entry, tall)),
        kidsOf,
        keyOf
      );

  /** How every row opens and folds: off its mark (motion/branch). */
  const TREE: BranchOptions = { glyph: "[data-tree-mark]" };

  /**
   * Whether a row is drawn as a two-line session row (SessionRow not
   * compact): its lines stand on that recipe (design.css `kit-tree-tall`).
   */
  const isTall = (node: Node): boolean =>
    node.kind === "rest"
      ? node.group.tall
      : (node.kind === "session" || node.kind === "stored") && node.tall;

  /** The conversation in front: the tree's selected row. */
  const selected = (node: Node): boolean =>
    active !== null &&
    ((node.kind === "session" && active === node.row.id) ||
      (node.kind === "stored" && active === node.entry.info.sessionId));

  /** Where this skeleton stands: its last-seen shape is kept under it. */
  const PICKERS_RECENT_LIST_SLOT = "pickers:recent-list";
</script>

<!-- A row of the tree, keyed in the one list (`rows`, or an "N older"
     box's own). The row's own box moves on a regroup (`regroup`), never
     this item: each row flies on its own, and the item and its lines stand
     at the new layout from the first frame. -->
{#snippet treeRow(item: FlatRow<Node> & { head?: boolean })}
  {const node = $derived(item.node)}
  {#if item.head && node.kind === "group"}
    <!-- A first-level group: the list's heading, no row of the tree. -->
    {const older = $derived(isOlder(node.group))}
    <li
      class="not-first:mt-groups"
      data-flip="box"
      data-recent-group={node.group.path}
    >
      <SidebarHead
        actions={older ? olderActions : undefined}
        hides={older ? olderHides : undefined}
        label={node.group.label}
        ontoggle={() => grouping.toggle(node.group.fold)}
        open={isOpen(node)}
      />
      {#snippet olderHides()}
        <GroupTally
          count={node.group.entries.length}
          tally={tallyOf(node.group.entries)}
        />
      {/snippet}
    </li>
  {:else}
    <li
      class={[
        "kit-tree-row row-slot group/menu-sub-item",
        isTall(node) && "kit-tree-tall",
      ]}
      {...lineAttrs(item.line)}
      data-bones-row
      data-flip="box"
      data-line-open={isOpen(node) || undefined}
      data-recent-group={node.kind === "group" ? node.group.path : undefined}
      data-row-box={((node.kind === "older" || node.kind === "rest") &&
        isOpen(node)) ||
        undefined}
      data-row-lit={selected(node) || undefined}
      data-session-row={node.kind === "session" ? node.row.id : undefined}
      data-stored-row={node.kind === "stored" ? node.entry.key : undefined}
      data-sidebar="menu-sub-item"
      data-slot="sidebar-menu-sub-item"
      style:--line-depth={item.line.depth}
      in:branch={TREE}
      out:branch={TREE}
    >
      <TreeLine line={item.line} />
      {#if node.kind === "group"}
        {const group = $derived(node.group)}
        {const tally = $derived(
          inOlder(group) && !isOpen(node) ? tallyOf(group.entries) : null
        )}
        {#snippet trail()}
          {#if tally}
            <GroupTally
              count={group.by === "beyond" ? undefined : group.entries.length}
              marked={group.by !== "beyond"}
              {tally}
            />
          {/if}
        {/snippet}
        <GroupParent
          by={group.by}
          count={group.entries.length}
          endAt="{list}:{group.path}"
          fold={group.fold}
          groupKey={group.key}
          label={group.label}
          path={group.path}
          status={tally && group.by !== "beyond" ? statusOf(tally) : undefined}
          {trail}
        />
      {:else if node.kind === "session"}
        {const { row, count, entry, tall } = $derived(node)}
        <SessionRow
          active={active === row.id}
          compact={!tall}
          fold={count > 0
            ? {
                count,
                open: isOpen(node),
                ontoggle: () => openTrees.toggle(row.id, list),
              }
            : null}
          hint={ageHint(row)}
          href={rowHref(row.id)}
          instance={row}
          line={tall ? projectOfRow(row) : ""}
          machineId={row.machineId}
          mark={entry?.mark}
          onarchive={entry &&
          (entry.status === "yours" || isFailed(row)) &&
          home.archivable(row)
            ? () => archive(home.treeOf(row.id))
            : undefined}
          quiet={!(entry?.status === "needs" || entry?.unread)}
          regroup="regroup:session:{row.id}"
          {stale}
          title={instanceTitle(row)}
          trail={ageOf(row)}
          want={entry ? wantIn(row) : undefined}
          word={entry ? WORD[entry.status] : undefined}
        />
      {:else if node.kind === "stored"}
        <!-- A transcript stored on its machine that no session wraps: read
           by its own key, Your turn, never unread, and no Done (the hub
           keeps nothing to archive it by). -->
        {const { info, machineId, project } = $derived(node.entry)}
        <SessionRow
          active={active !== null && active === info.sessionId}
          compact={!node.tall}
          hint={hintAt(info.lastModified)}
          href={rowHref(info.sessionId)}
          {info}
          line={node.tall ? project.name : ""}
          {machineId}
          mark={node.entry.mark}
          quiet
          regroup="regroup:stored:{node.entry.key}"
          {stale}
          title={sessionTitle(info)}
          trail={ageAt(node.entry.key, info.lastModified)}
          word={WORD[node.entry.status]}
        />
      {:else if node.kind === "rest"}
        <!-- A group's older sessions, in a box of their own under it. -->
        <OlderRows
          count={node.entries.length}
          failed={tallyOf(node.entries).failed}
          flatten={restRows(node.group.tall)}
          front={entriesInFront(node.entries)}
          id={node.group.path}
          {list}
          row={treeRow}
          tall={node.group.tall}
          trees={isOpen(node) ? node.entries : []}
        />
      {:else}
        <!-- Its older delegates, in a box of their own under the row. -->
        <OlderDelegates
          {active}
          flatten={olderRows}
          {list}
          out={isOpen(node)}
          own={node.node}
          row={treeRow}
        />
      {/if}
    </li>
  {/if}
{/snippet}

<!-- Older's own grouping, on its heading. -->
{#snippet olderActions()}
  <GroupMenu
    label={sidebarWords.groupOlder}
    levels={grouping.older}
    onopenchange={prime}
    onpick={(at, by) => pick(() => grouping.pickOlder(at, by))}
    options={OLDER_OPTIONS}
  />
{/snippet}

<!-- A part of the rail (SidebarPart): its name the header, folding it,
     its controls (the groupings, the filter) at its end. -->
<SidebarPart
  data-flip="box"
  data-slot="recent"
  {endsOnHead}
  label={sidebarWords.recent}
  ontoggle={() => grouping.toggle(sectionPath("recent"))}
  open={sectionOpen}
  bind:ref={section}
>
  {#snippet actions()}
    <GroupMenu
      label={sidebarWords.groupSessions}
      levels={grouping.recent}
      onopenchange={prime}
      onpick={(at, by) => pick(() => grouping.pickRecent(at, by))}
      options={RECENT_OPTIONS}
    />
    <FilterMenu />
  {/snippet}
  <SkeletonOf
    label={waitWords.recentSessions}
    loading={!home.ready}
    bones={pickersRecentListBones}
    empty={pickersRecentListEmptyBones}
    place={PICKERS_RECENT_LIST_SLOT}
    typical={{ count: 3 }}
  >
    {#if entries.length === 0}
      <p class="m-0 px-inset py-items type-meta text-tx-2" data-flip>
        {sidebarWords.recentNone}
      </p>
    {:else}
      <!-- Isolated, so its rows' marks (`tree-mark`, a level over the rows)
           stand inside the list, never over the phone home's Start session. -->
      <div class="isolate">
        <!-- One flat tree, every row keyed (`rows`); a heading keeps a
           section's room above it. -->
        <ul
          class="kit-tree kit-tree-rail flex flex-col"
          data-roots-tall={levels.length === 0 || undefined}
        >
          {#each rowsDrawn as item (item.key)}
            {@render treeRow(item)}
          {/each}
        </ul>
        {#if screen?.cut(rows)}
          <!-- The room of the rows still to be drawn (rail-build `left`). -->
          <div
            aria-hidden="true"
            class="rows-left"
            style:--rows-left={screen.left(rows)}
            {@attach screen.more}
          ></div>
        {/if}
      </div>
    {/if}
  </SkeletonOf>
</SidebarPart>
