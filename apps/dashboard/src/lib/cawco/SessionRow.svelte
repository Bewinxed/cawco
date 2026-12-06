<script lang="ts" module>
  import {
    type FrameObserver,
    frameObserver,
  } from "#lib/platform/frame-observer.js";

  /** Peek and Archive: the row's end actions, one recipe. */
  const ROW_ACTION =
    "touch-hit focus-inset inline-grid flex-none place-items-center size-(--action-size) me-space-2 border-none border-current rounded-xs bg-transparent text-tx-2 transition-control can-hover:absolute can-hover:inset-y-0 can-hover:end-(--action-end) can-hover:my-auto can-hover:me-0 can-hover:bg-ui can-hover:opacity-0 can-hover:group-data-current/session-row:bg-ui group-hover/session-row:opacity-100 can-hover:group-focus-within/session-row:opacity-100 hover:not-group-data-current/session-row:text-tx group-data-swiping/session-row:translate-x-(--swipe-x) light:hover:not-group-data-current/session-row:bg-ui-2 dark:hover:not-group-data-current/session-row:bg-ui group-not-data-swiping/session-row:transition-control-slide";

  /**
   * The selection pill for a list of these rows (highlight): it sits under
   * the open session's row. Hover is the rail's one ghost, not the list's.
   */
  export const ROW_PILL = {
    rows: "[data-rail-row]",
    selected: '[aria-current="page"]',
    ghost: false,
  };

  /**
   * One size observer for every row's trailing column: each writes its
   * width on its row as `--trail-w` (`trailWidth`).
   */
  let trailSizes: FrameObserver | undefined;

  /** The focus has been in a row: every row draws its Archive button (`armed`). */
  const rowFocus = $state({ reached: false });
  /** Each trailing column's border box inline size, as its observer last reported it. */
  const trailWidths = new WeakMap<Element, number>();
  /** Writes a trailing column's laid-out width on its row (a border box, unscaled). */
  const writeTrail = (column: Element) => {
    const width = trailWidths.get(column);
    if (width !== undefined) {
      column
        .closest<HTMLElement>('[data-slot="item"]')
        ?.style.setProperty("--trail-w", `${width}px`);
    }
  };
  const watchTrail = (node: HTMLElement): (() => void) => {
    // Its width from its observer's reports, never read off the page: read
    // off it as the row mounted (`getComputedStyle(...).inlineSize`), it laid
    // the page out between the writes of the flush that mounted it. Every
    // report is written inside its delivery, for every row of it together:
    // the frame that lays the column out at its new width gives the title
    // its room in that frame's paint (`--trail-w` moves the row's actions
    // and its title's end, and resizes no column). Written in the next
    // frame instead, a row whose trail changed (a running session's time)
    // was drawn a frame with its title under the trail, and asked the page
    // for a frame of its own to set it right.
    trailSizes ??= frameObserver(null, {
      read: (entries) => {
        for (const entry of entries) {
          const [box] = entry.borderBoxSize;
          if (box) {
            trailWidths.set(entry.target, box.inlineSize);
          }
        }
      },
      inside: (entries) => () => {
        for (const entry of entries) {
          writeTrail(entry.target);
        }
      },
    });
    // Watched only while the row is hovered or holds the focus, the only
    // times what stands left of the column (Peek, Archive) is drawn: watched
    // from its mount, every row of the rail wrote its width as the page
    // hydrated, and each write restyled its row (43 rows, the first frame
    // after a session page's hydration). Its first report comes in the
    // delivery of the frame the pointer or the focus arrives in, and is
    // written before that frame paints.
    const row = node.closest<HTMLElement>('[data-slot="item"]') ?? node;
    let watching = false;
    const watch = () => {
      if (!watching) {
        watching = true;
        trailSizes?.observe(node);
      }
    };
    const unwatch = () => {
      if (watching && !row.matches(":hover, :focus-within")) {
        watching = false;
        trailSizes?.unobserve(node);
      }
    };
    row.addEventListener("pointerenter", watch);
    row.addEventListener("focusin", watch);
    row.addEventListener("pointerleave", unwatch);
    row.addEventListener("focusout", unwatch);
    return () => {
      row.removeEventListener("pointerenter", watch);
      row.removeEventListener("focusin", watch);
      row.removeEventListener("pointerleave", unwatch);
      row.removeEventListener("focusout", unwatch);
      trailSizes?.unobserve(node);
    };
  };
</script>

<script lang="ts">
  /**
   * One session, as every list that names sessions draws it: the rail's
   * project tree (a project's sessions, their delegates, its older ones),
   * the home's Working and Finished, Recent, and the drawer, which is the
   * home. It leads with the session's mark (SessionMark: its harness's
   * live mark, playing what it is doing); the status word is read out with
   * the title, so colour is never the only signal. A list owns its
   * container, its order and how its rows nest; it owns nothing inside a
   * row.
   *
   * Two sizes of one row. In a home list it stands on two lines: the title,
   * and under it the project and what it is doing now; at the end the age,
   * on the title's line. Under a project in the rail it is `compact`: one
   * line, where the name has the least room, its age in a column as wide as
   * the longest ("59m") so the ages line up down the tree.
   *
   * The row is the session menu's trigger (right-click, long-press, the menu
   * key); a pointer can drag it onto a pane's edge to split, or into a
   * group's tabs. A click opens it in the focused pane, and the press tints
   * it (`.press-tint`).
   *
   * A parent folds the rows under it (`fold`): its mark says their count
   * and is the switch (motion/branch). Peek (`peek`) rises at the row's end
   * for a live session, in the wide layout only (a desk and an iPad; a
   * phone has none). A finished row can be archived (`onarchive`): a
   * pointer has a button left of Peek, a finger swipes the row away, and
   * both have it in the menu.
   *
   * At rest nothing here is a stacking context (no transform, filter or
   * opacity on the link): a parent's mark stands over the rows folding
   * under it only while that holds (app.css, by the group under the row).
   */
  import type { NeutralSessionInfo } from "@cawco/core/session-messages";
  import { startedByOf } from "@cawco/core/triggers";
  import type { Attachment } from "svelte/attachments";
  import RenameField from "#lib/cawco/RenameField.svelte";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconArchive, IconMaximize } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { cn } from "#lib/utils.js";
  import { page } from "$app/state";
  import { unfold } from "../platform/motion/fold.svelte";
  import { landRegroup } from "../platform/motion/share.svelte";
  import AskHere from "./AskHere.svelte";
  import { stopWords } from "./accounts/switch.svelte";
  import { STOPPING_LABEL } from "./activity";
  import { Asker, type AskHereRequest } from "./ask-here.svelte";
  import { openPeek, peekable, peekTipOff } from "./home/peek.svelte";
  import { swipeToArchive } from "./home/swipe-archive";
  import LiveSessionMenu from "./LiveSessionMenu.svelte";
  import { type BoardRow, isSessionRow } from "./links";
  import RowFault from "./RowFault.svelte";
  import SessionMark from "./SessionMark.svelte";
  import StartedByMark from "./StartedByMark.svelte";
  import StoredSessionMenu from "./StoredSessionMenu.svelte";
  import {
    faultOn,
    noteOn,
    type RenameTarget,
    renameSession,
    sessionAct,
  } from "./session-acts.svelte";
  import { cawOf, sessionStatus, statusWord } from "./session-status";
  import type { MarkStatus } from "./TreeMark.svelte";
  import { dragSession } from "./workspace/dnd.svelte";

  let {
    instance = null,
    info = null,
    machineId,
    title,
    line = "",
    trail = "",
    hint,
    href,
    active = false,
    stale = false,
    done = false,
    context = false,
    compact = false,
    peek = true,
    fold = null,
    onarchive,
    mark,
    word,
    quiet = false,
    regroup,
  }: {
    instance?: BoardRow | null;
    info?: NeutralSessionInfo | null;
    machineId: string;
    title: string;
    /** The meta line under the title: the project, then what adds to it. */
    line?: string;
    /** The time at the row's end. */
    trail?: string;
    /** The time in a sentence, for the pointer that rests on it. */
    hint?: string;
    href: string;
    /** It is the conversation in front. */
    active?: boolean;
    /** The hub is not live: the row is what was last known. */
    stale?: boolean;
    /** It is listed as finished: an idle session here is done, not idle. */
    done?: boolean;
    /**
     * Not one of the list's own: the parent of delegates that are, drawn so
     * they hang off it. Its title reads in muted ink.
     */
    context?: boolean;
    /** One line, for a tree in the rail: no meta line, the age in a column. */
    compact?: boolean;
    /** A live session offers Peek at the row's end. */
    peek?: boolean;
    /** The rows under it, when it is a parent (tree.ts). */
    fold?: {
      count: number;
      open: boolean;
      ontoggle: () => void;
    } | null;
    /** Takes it off the list without opening it (a finished row; Recent's Done). */
    onarchive?: () => void;
    /** What its mark draws, where the list says it (Recent: a failed delegate's dot, a session waiting on its own work). */
    mark?: MarkStatus;
    /** Its status word, where the list says it ("Your turn"). */
    word?: string;
    /**
     * Nothing about it wants the reader: its name at 400, one weight step
     * under a row that needs them or holds a reply they have not read
     * (DESIGN.md, The Row Dress Rule).
     */
    quiet?: boolean;
    /** Its key for a regroup's flight (motion/share `regroup`): its own box moves, never its item. */
    regroup?: string;
  } = $props();

  /** Where a row's fault, note and question start: where its title does. */
  const faultIndent = $derived(
    compact
      ? "calc(var(--spacing-space-2) * 2 + var(--mark-size, var(--spacing-space-4)))"
      : "calc(var(--spacing-space-3) + var(--spacing-space-4) + var(--spacing-space-2))"
  );
  const faultEnd = $derived(
    compact ? "var(--spacing-space-2)" : "var(--spacing-space-3)"
  );

  const sessionId = $derived(instance?.id ?? info?.sessionId ?? "");
  /** What started it, where the hub or Caw did on their own: its mark after the words. */
  const startedBy = $derived(startedByOf(instance?.parentInstanceId));
  /**
   * What a session the hub started on a project's thing concluded, once its
   * work ended (core `InstanceRow.concluded`): its row is done, and says it
   * to a pointer that rests on its title.
   */
  const concluded = $derived(instance?.concluded);
  const status = $derived(
    mark ?? sessionStatus(instance, done || concluded !== undefined)
  );
  /** Stopped at its account's limit: the error its meta line says (switch.svelte.ts `stopWords`). */
  const stopped = $derived(instance ? stopWords(instance) : undefined);
  /** The harness it runs on, whose mark leads the row. */
  const agent = $derived(instance?.harness ?? info?.harness ?? null);
  /**
   * Peek rises at the row's end: a live session's, and only in the wide
   * layout (peek.svelte.ts).
   */
  const peeks = $derived(peek && instance !== null);
  const showPeek = $derived(peeks && peekable());
  /**
   * The trailing column's width (the wider of the age and the count), on its
   * row as `--trail-w`: what rises over the row's end on hover (Peek,
   * Archive) stands left of it, so a row with neither is not measured: a
   * tree in the rail wrote the width on every row it drew, and each write
   * restyled its row. Written from a size observer, after layout: read
   * where the row renders (an offsetWidth binding), it laid the page out in the
   * middle of the update that opened a tree, once a row.
   */
  const trailWidth: Attachment<HTMLElement> | undefined = $derived(
    showPeek || onarchive ? watchTrail : undefined
  );

  /** What was asked of this session and is on its way, or did not go (session-acts). */
  const act = $derived(sessionId ? sessionAct(sessionId) : undefined);
  /** Stops what is on its way, as the row offers it; a refusal is the row's fault. */
  async function stopPending(): Promise<void> {
    const stop = act?.stop;
    if (!(stop && sessionId)) {
      return;
    }
    try {
      await stop.run();
    } catch (error) {
      faultOn(sessionId, { reason: failureWords(error) });
    }
  }
  /**
   * The word for what is on its way: what this person asked and is waiting
   * on (session-acts), or a stop the hub holds until the machine confirms it
   * (`stopping`, whoever asked it, from whichever client).
   */
  const pending = $derived(
    act?.pending ??
      (instance?.status === "stopping" ? STOPPING_LABEL : undefined)
  );

  /**
   * What its menu asks before a delete, said under this row, the one it was
   * asked from (AskHere): another list drawing the same session doesn't ask
   * it too. A row that leaves the list takes its question with it.
   */
  const asks = new Asker<AskHereRequest>();
  $effect(() => () => asks.dismiss());

  /**
   * Renaming edits the name where it stands: the title becomes a field in
   * this row, holding the name. Enter (or leaving it changed) sends it; the
   * field stays, pending, until the row is named by it (the hub's frame, or
   * the machine's catalog), and Escape puts the name back. A refusal leaves
   * the field with what was typed and the reason under the row.
   */
  /** A finger is drawing the row away (home/swipe-archive). */
  let swiping = $state(false);
  /**
   * A pointer has reached the row, or the focus any row: its Archive button
   * is drawn from then on. It shows only under a pointer that hovers, while
   * the row is hovered or holds the focus (a finger swipes the row away
   * instead), so a row nobody reaches never needs it: drawn with every
   * row, Recent made 40 buttons, tips and glyphs no one saw as it
   * hydrated. The focus draws every row's (`rowFocus`), so Tab and Shift+Tab
   * meet each row's button in its place.
   */
  let reached = $state(false);
  const armed = $derived(reached || rowFocus.reached);
  const reach = () => {
    reached = true;
  };
  const reachAll = () => {
    rowFocus.reached = true;
  };
  let draft = $state<string | null>(null);
  let renaming = $state<string | null>(null);
  let renameFault = $state<string | null>(null);
  const renameTarget = $derived.by((): RenameTarget | null => {
    if (instance) {
      return { instanceId: instance.id };
    }
    return info ? { info, machineId } : null;
  });

  function editTitle(): void {
    draft = title;
    renameFault = null;
  }

  function stopEditing(): void {
    draft = null;
    renaming = null;
    renameFault = null;
  }

  async function commitTitle(): Promise<void> {
    const next = draft?.trim() ?? "";
    if (renaming !== null || !renameTarget) {
      return;
    }
    if (!next || next === title) {
      stopEditing();
      return;
    }
    renaming = next;
    renameFault = null;
    try {
      await renameSession(renameTarget, next);
    } catch (error) {
      renaming = null;
      renameFault = failureWords(error);
    }
  }

  // The new session a continuation started is open now: the note has done
  // its work.
  $effect(() => {
    if (act?.note && page.url.pathname === act.note.href) {
      noteOn(sessionId, undefined);
    }
  });

  // Named: the field gives way to the name it sent.
  $effect.pre(() => {
    if (renaming !== null && title === renaming) {
      stopEditing();
    }
  });
</script>

{#snippet inner()}
  <!-- On a parent, its mark says how many rows are under it and opens
       them. -->
  <SessionMark
    {agent}
    caw={cawOf(sessionId)}
    count={fold?.count ?? 0}
    ontoggle={fold?.ontoggle}
    open={fold?.open ?? false}
    {status}
  />
  <!-- The words (the title and, on two lines, what it is doing under
       it), and at the row's end the age, on the title's line, flush
       with the row's trailing edge. -->
  <!-- Each line's words stand on the middle of their cell (app.css, the mark
       line), the line the mark centres on. The words take the room; at a
       desk they yield the buttons' room while those show (`data-archivable`,
       `data-peek` on the row, under the pointer or the focus), so the title
       never runs under them; a row with neither reserves nothing. -->
  <span
    data-slot="words"
    class="mark-line flex flex-col min-w-0 flex-auto group-hover/session-row:group-data-archivable/session-row:me-(--words-room) group-hover/session-row:group-data-peek/session-row:me-(--words-room) can-hover:group-focus-within/session-row:group-data-archivable/session-row:me-(--words-room) can-hover:group-focus-within/session-row:group-data-peek/session-row:me-(--words-room) group-hover/session-row:group-data-archivable/session-row:group-data-peek/session-row:me-(--words-room-2) can-hover:group-focus-within/session-row:group-data-archivable/session-row:group-data-peek/session-row:me-(--words-room-2)"
    style:--words-room={"max(0px, calc(var(--action-end) + var(--action-size) + var(--spacing-space-1) - var(--row-end) - var(--trail-w, 0px) - var(--end-gap)))"}
    style:--words-room-2={"max(0px, calc(var(--action-end) + 2 * var(--action-size) + 2 * var(--spacing-space-1) - var(--row-end) - var(--trail-w, 0px) - var(--end-gap)))"}
    style:--title-w="calc(100% + var(--spacing-space-1) * 2)"
  >
    {#if draft !== null}
      <!-- The title as a field, in the title's own type and place: no box of
           its own beyond the input recipe's hairline, so the row keeps its
           height. -->
      <RenameField
        class="-mx-space-1 w-(--title-w)"
        data-box
        data-slot="title"
        label="Session title"
        look="row-title"
        oncancel={stopEditing}
        onsend={commitTitle}
        refused={renameFault !== null}
        sending={renaming !== null}
        tone={context && !active ? "quiet" : undefined}
        bind:value={draft}
      />
    {:else}
      <!-- Both lines stand at the count's height with or without one (a
           context row says nothing on its second), so every row in a list is
           one height and the nesting lines meet each glyph alike. A context
           row's title reads in muted ink; a session stopped at its
           account's limit reads in the failure ink, whatever row it is. -->
      <span
        data-slot="title"
        data-stopped={stopped ? true : undefined}
        title={concluded}
        class={[
          "block min-h-space-4 content-center min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-body",
          quiet && "font-normal",
          stopped
            ? "text-danger"
            : "group-data-context/session-row:group-not-data-current/session-row:text-tx-2",
        ]}
        ><span class="sr-only"
          >{pending ?? word ?? statusWord(instance, status)}:
        </span>
        {title}</span
      >
    {/if}
    {#if !compact}
      <!-- mark-text: a line of text, trimmed by the words. -->
      <span
        class="mark-text block min-h-space-4 content-center min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-meta text-tx-2"
      >
        {#if pending || renaming !== null}
          <!-- What is on its way, in the meta line's place: the spinner, then
               the word. -->
          <span
            data-slot="doing"
            class="mark-line inline-flex items-center gap-space-1"
            ><Spinner aria-hidden="true" box="small" />
            <span>{renaming === null ? pending : "Renaming…"}</span></span
          >
        {:else if stopped}
          <!-- Stopped at its account's limit: the error and its way out, in
               the meta line's place; the whole sentence on the pointer. -->
          <span data-slot="stalled" class="text-danger" title={stopped}
            >{stopped}</span
          >
        {:else}
          {line}
        {/if}
      </span>
    {/if}
  </span>
  {#if startedBy}
    <StartedByMark by={startedBy} />
  {/if}
  <!-- The trailing column is as wide as the wider of its two cells and
       never yields. The row's gap is a mark's; words and what trails them
       sit closer (in a tree, the row's own gap: --end-gap, what stands
       between them). While the row's controls show (under a desk's pointer
       or the focus), they stand in its place at the row's end and it steps
       out of sight, keeping its room. The age, at the title
       line's end: only as wide as it is, so the title keeps the rest; its
       right edge is the row's, the same down the list. In a tree the ages
       stand in one column, as wide as the longest ("59m"), right aligned. -->
  <span
    data-slot="end"
    class="flex flex-col min-w-0 flex-none items-end ms-(--end-pull) group-data-compact/session-row:ms-0 can-hover:group-hover/session-row:group-data-acts/session-row:invisible can-hover:group-focus-within/session-row:group-data-acts/session-row:invisible"
    style:--end-pull="calc(var(--spacing-space-1) - var(--spacing-space-2))"
    {@attach trailWidth}
  >
    <span
      data-slot="num"
      class="num mark-line flex items-center min-h-space-4 whitespace-nowrap type-meta text-tx-2 group-data-compact/session-row:justify-end group-data-compact/session-row:w-ch-3"
      title={pending ?? hint}
    >
      {#if compact && (pending || renaming !== null)}
        <Spinner aria-hidden="true" />
      {:else}
        <span>{trail}</span>
      {/if}
    </span>
    {#if !compact}
      <span class="flex items-center min-h-space-4"></span>
    {/if}
  </span>
{/snippet}

{#snippet body(trigger: Record<string, unknown>)}
  <!-- Hover and selection are the list's (highlight: the rail's one ghost,
       the list's own pill), so a row never paints a second one under them.
       Peek and Archive sit at the row's end (--action-size square, the xs
       control, a step inside even the compact row, as a heading's controls
       are: SidebarHead): at a
       desk they take no room until wanted, rising over the row's end in the
       trailing column's place, which steps out of sight while they show
       (owner, on the reference layout: "all icons that show up on hover
       should align end"). Peek is the last, its glyph's end on the age's
       end (--action-end: the row's end padding, --row-end, less the
       button's own room round its glyph), Archive a step before it; the
       words yield only what the controls take past the trailing column's
       room. A finger drawing the
       row left (`data-swiping`, --swipe): the row and its Peek follow it, and
       "Archive" is uncovered behind them, as wide as the drag; up and down
       stays the list's. Moved only while a finger is on it: a `translate` at
       rest, even of nothing, made the row a stacking context, and its mark's
       level over the rows folding under it (app.css, motion/branch) counted
       for nothing outside the row. The row is compact at a desk; a finger
       keeps its 44px. How far under its mark the mark's switch may reach
       (--mark-hit-room): the room a two-line row leaves under it (44px less
       the 18px mark, halved). On the row itself, per size, read by
       TreeMark: how far under its mark the switch reaches (--mark-hit-max:
       the room the row leaves under it, and the gap to the next row) and
       how far sideways under a finger (--mark-hit-gap: to the row's words);
       one line in a tree in the rail takes the tight gaps, wide enough that
       the mark's status dot (3px out of the tile) clears the name. The note
       under the row starts where its title does, per size. -->
  <div
    data-slot="item"
    class="group/session-row relative flex items-center rounded-sm text-tx transition-control data-stale:opacity-55 data-archivable:touch-pan-y"
    data-archivable={onarchive ? true : undefined}
    data-acts={onarchive || showPeek ? true : undefined}
    data-branch-item
    data-compact={compact || undefined}
    data-context={context || undefined}
    data-current={active || undefined}
    data-flip
    data-peek={showPeek || undefined}
    data-stale={stale || undefined}
    data-regroup={regroup}
    onfocusin={onarchive && !armed ? reachAll : undefined}
    onpointerenter={onarchive && !armed ? reach : undefined}
    style:--action-size="var(--spacing-control-xs)"
    style:--row-end={compact
      ? "var(--spacing-space-2)"
      : "var(--spacing-space-3)"}
    style:--end-gap={compact
      ? "var(--spacing-space-2)"
      : "var(--spacing-space-1)"}
    style:--action-end={"calc(var(--row-end) - (var(--action-size) - var(--spacing-icon-md)) / 2)"}
    style:--swipe-x="calc(var(--swipe, 0px) * -1)"
    {@attach onarchive
      ? swipeToArchive(onarchive, (now) => {
          swiping = now;
        })
      : undefined}
    {@attach regroup ? landRegroup(() => regroup ?? "") : undefined}
  >
    {#if onarchive && swiping}
      <!-- What a finger uncovers as it draws the row away: a step under
           the row on the ladder (`recess`), cut into the list. Drawn only
           while the row is drawn away (`data-swiping`): at rest its edge
           stood as a sliver at the row's end, and its words past it. -->
      <span
        aria-hidden="true"
        class="mark-line absolute inset-y-0 end-0 hidden group-data-swiping/session-row:flex items-center justify-center gap-space-1 w-(--reveal-w) overflow-hidden rounded-se-sm rounded-ee-sm recess text-accent type-meta whitespace-nowrap pointer-events-none"
        style:--reveal-w="var(--swipe, 0px)"
        ><IconArchive class="flex-none size-icon-md" /><span>Archive</span
        ></span
      >
    {/if}
    {#if draft !== null}
      <!-- Being renamed: the row is the field's form, not a link, until the
           name settles or Escape puts it back. -->
      <form
        data-slot="row"
        class="flex flex-auto items-center gap-space-2 min-w-0 min-h-space-8 coarse:min-h-control-lg py-space-1 pl-space-3 pr-space-3 text-inherit no-underline rounded-inherit group-data-compact/session-row:gap-space-2 group-data-compact/session-row:min-h-row-compact coarse:group-data-compact/session-row:min-h-control-lg group-data-compact/session-row:py-0 group-data-compact/session-row:pl-space-2 group-data-compact/session-row:pr-space-2 group-data-swiping/session-row:translate-x-(--swipe-x) group-not-data-swiping/session-row:transition-control-slide"
        data-rail-row
        style:--mark-hit-max={compact
          ? "calc((var(--spacing-row-compact) - var(--mark-size, var(--spacing-space-4))) / 2 + var(--spacing-space-1))"
          : "calc((var(--spacing-control-lg) - calc(var(--spacing) * 4.5)) / 2 + var(--spacing-space-1))"}
        style:--mark-hit-gap={compact
          ? "var(--spacing-space-2)"
          : "var(--spacing-space-2)"}
        onsubmit={(event) => {
          event.preventDefault();
          commitTitle();
        }}
      >
        {@render inner()}
      </form>
    {:else}
      <a
        data-session-row-row
        title={stopped}
        {...trigger}
        aria-busy={pending ? true : undefined}
        aria-current={active ? "page" : undefined}
        class={cn(
          "press-tint focus-inset flex coarse:min-h-control-lg min-h-space-8 min-w-0 flex-auto items-center gap-space-2 rounded-inherit py-space-1 pr-space-3 pl-space-3 text-inherit no-underline group-not-data-swiping/session-row:transition-control-slide group-data-compact/session-row:min-h-row-compact coarse:group-data-compact/session-row:min-h-control-lg group-data-swiping/session-row:translate-x-(--swipe-x) group-data-compact/session-row:gap-space-2 group-data-compact/session-row:py-0 group-data-compact/session-row:pr-space-2 group-data-compact/session-row:pl-space-2",
          typeof trigger.class === "string" ? trigger.class : undefined
        )}
        data-hover-session={instance?.id}
        data-rail-row
        data-share="session:{sessionId}"
        {href}
        style:--mark-hit-max={compact
          ? "calc((var(--spacing-row-compact) - var(--mark-size, var(--spacing-space-4))) / 2 + var(--spacing-space-1))"
          : "calc((var(--spacing-control-lg) - calc(var(--spacing) * 4.5)) / 2 + var(--spacing-space-1))"}
        style:--mark-hit-gap={compact
          ? "var(--spacing-space-2)"
          : "var(--spacing-space-2)"}
        use:dragSession={{
          sessionId,
          ctx: () =>
            info
              ? {
                  machine: machineId,
                  cwd: info.cwd ?? "",
                  harness: info.harness,
                }
              : null,
        }}
      >
        {@render inner()}
      </a>
    {/if}
    {#if onarchive && armed}
      <!-- They stand on the row's ghost, by day the hover step itself: their
           own hover is the step past it. The row's corner is --radius-sm;
           they stand further in from its edges than that, so they keep the
           small control's own radius. Archive rises beside Peek, a step left
           of it. A finger swipes the row away instead: no button for it.
           Their hover is the hover fill by day and the plain fill at night
           (as light-dark() picks it, by the root's scheme), not on the row in
           front, whose buttons keep the selection's fill; the row and its
           buttons slide back at the exit's pace once the finger lets go. -->
      <Tip label="Archive" lazy>
        {#snippet children(tip)}
          <button
            data-archive
            {...tip}
            aria-label="Archive {title}"
            class={cn(
              "select-none",
              ROW_ACTION,
              "no-hover:hidden can-hover:group-data-peek/session-row:end-(--archive-end)"
            )}
            onclick={onarchive}
            style:--archive-end={"calc(var(--action-end) + var(--action-size) + var(--spacing-space-1))"}
            type="button"
          >
            <IconArchive aria-hidden="true" class="size-icon-md" />
          </button>
        {/snippet}
      </Tip>
    {/if}
    {#if showPeek && instance}
      {@const live = instance}
      <!-- Glance → peek → dive: the tail of this one, without leaving the
           list. -->
      <Tip disabled={peekTipOff()} label="Peek" lazy>
        {#snippet children(tip)}
          <!-- A fine pointer finds it on hover or focus; a touch screen
               always shows it, in the row's flow at its end, with the
               house's 44px of touch area (`touch-hit`), its glyph the
               house's touch size (`icon-lg`, the bar's symbols): at 16px its
               duotone read faint at arm's length. A phone has no peek: the
               button is never drawn there (peek.svelte.ts), and the narrow
               query holds before the page is live. -->
          <button
            data-session-row-peek
            {...tip}
            aria-label="Peek {title}"
            class={cn("select-none", ROW_ACTION, "max-desk:hidden")}
            onclick={() => openPeek({ viewId: live.id, href, title })}
            type="button"
          >
            <IconMaximize
              aria-hidden="true"
              class="size-icon-md coarse:size-icon-lg"
            />
          </button>
        {/snippet}
      </Tip>
    {/if}
  </div>
{/snippet}

{#if instance && isSessionRow(instance)}
  <LiveSessionMenu asker={asks} {instance} {onarchive} onrename={editTitle}>
    {#snippet children(trigger)}
      {@render body(trigger)}
    {/snippet}
  </LiveSessionMenu>
{:else if info}
  <StoredSessionMenu asker={asks} {info} {machineId} onrename={editTitle}>
    {@render body({})}
  </StoredSessionMenu>
{/if}
<!-- Under the row: its question, fault, note and pending stop all start where
     its title does (the wrapper only carries the indent they read). -->
<div
  data-slot="session-row-under"
  class="contents"
  style:--fault-indent={faultIndent}
  style:--fault-end={faultEnd}
  style:--ask-indent={faultIndent}
  style:--ask-end={faultEnd}
>
  <!-- A delete's question, under the row it was asked from. -->
  <AskHere asker={asks} at={sessionId} data-compact={compact || undefined} />
  <!-- What did not go, under the row that asked: a rename's reason here, any
     other action's on every row of this session (session-acts). -->
  <RowFault
    again={commitTitle}
    data-compact={compact || undefined}
    reason={renameFault}
  />
  <RowFault
    again={act?.fault?.again}
    againLabel={act?.fault?.againLabel}
    data-compact={compact || undefined}
    reason={act?.fault?.reason}
  />
  {#if act?.note}
    <!-- A row's fault, note and question start where its title does: past the
       row's own padding, its mark and the gap after it. -->
    <p
      data-slot="session-row-note"
      class="m-0 py-space-1 ps-(--fault-indent) pe-(--fault-end) type-meta text-tx-2"
      data-compact={compact || undefined}
      transition:unfold
    >
      {act.note.text}
      <a
        class="text-tx underline underline-offset-2"
        href={act.note.href}
        onclick={() => noteOn(sessionId, undefined)}>Open</a
      >
    </p>
  {/if}
  <!-- What runs for this session elsewhere and may be stopped from here: a
     continuation in a new session, in any stage before it starts. -->
  {#if act?.pending && act.stop}
    <p
      data-slot="session-row-note"
      class="m-0 py-space-1 ps-(--fault-indent) pe-(--fault-end) type-meta text-tx-2"
      data-compact={compact || undefined}
      transition:unfold
    >
      {act.pending}
      <button
        class="select-none border-none border-current bg-transparent p-0 font-inherit text-tx underline underline-offset-2"
        onclick={stopPending}
        type="button">{act.stop.label}</button
      >
    </p>
  {/if}
</div>
