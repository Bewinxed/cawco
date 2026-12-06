<script lang="ts">
  /**
   * What Caw's popover holds (NeedsCaw): one list in two sections. Needs you
   * first, newest first (home `needs`): each conversation with what waits
   * on you in it (ConversationRow), each task waiting on you, and what no
   * conversation holds (NeedsCard); then
   * Notices, the update notice, the logins moved in, what an account's
   * arrival set moving and each artifact's notice (ArtifactNoticeRow), each
   * with its ✕, and `Clear all` at the head's trailing edge acknowledging
   * every one. A notice never outranks an ask: while Needs you holds a row,
   * the update's act takes the kit's secondary look, so the panel's one
   * coral is the ask's to spend (DESIGN.md, The Coral Is Where You Act Rule).
   * A section with nothing in it is not drawn; with neither, the empty
   * block says what he knows (The Claim Of Nothing Rule).
   *
   * Every row stands on one grid: its mark in one lead column, its words in
   * one text column, and its last control (a wait, Approve, Clear all, a ✕,
   * Reload, a sign-in link) at one trailing edge. The two sections part
   * by a space step, each head led by its glyph.
   *
   * The panel is the notices' one surface: there is no update toast and no
   * Home card. Rows arrive and leave on the Nothing Jumps Rule (`reflow`),
   * and the popover tweens to its new height (`morph`). What it lists and
   * where its acts land is its `feed` (caw-feed): NeedsCaw's live fleet.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { damagedHubRecordWords } from "@cawco/core/words/damaged";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconNeedsYou, IconNotices } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import RebalanceNotices from "../accounts/RebalanceNotices.svelte";
  import InstallNotice from "../connect/InstallNotice.svelte";
  import { connect } from "../connect/installs.svelte";
  import type { Notice } from "../updates/model";
  import ArtifactNoticeRow from "./ArtifactNoticeRow.svelte";
  import CawFace from "./CawFace.svelte";
  import ConversationRow from "./ConversationRow.svelte";
  import type { CawFeed } from "./caw-feed.svelte";
  import { askCount } from "./home-state.svelte";
  import MovedLogins from "./MovedLogins.svelte";
  import NeedsCard from "./NeedsCard.svelte";
  import { type NeedsAnswers, provideAnswers } from "./needs-answer.svelte";
  import UpdateCard, { forgetFold } from "./UpdateCard.svelte";

  let {
    feed,
    quiet,
    onchoose,
    answers = null,
    needsShown = true,
  }: {
    /** A conversation's row opens it with its newest ask up on its composer (home/chat-asks); none: it opens the conversation. */
    answers?: NeedsAnswers | null;
    feed: CawFeed;
    /** What he says with nothing to count (NeedsCaw `quiet`). */
    quiet: string;
    /** A row was chosen: the panel closes as it opens. */
    onchoose: () => void;
    /**
     * Whether it lists what needs him: not while Home is in front on a
     * desk, which leads with the same work (CawColumn), so the column holds
     * Caw and the notices alone.
     */
    needsShown?: boolean;
  } = $props();

  /**
   * The list runs past what the panel holds: only then does it wear the
   * house edge fade. A list that fits fades no edge (the recipe's own
   * rule), but WebKit still drew it through the recipe's mask, opaque, on
   * every paint, and the panel is painted afresh as it opens.
   */
  let overflowing = $state(false);
  function measured(list: HTMLElement) {
    let runs: boolean | undefined;
    // Its own box (the window, its cap) and each section's (rows arriving,
    // notes folding), the sections that come later too, each let go of as
    // it goes (`observeChildren`). Read inside each delivery, on the layout
    // its frame has done, its first as the list mounts, and written in the
    // next frame (frameObserver `read`): read as it mounted, and again in a
    // frame's callbacks, each read laid the page out on its own (the panel
    // is kept mounted, shut, from the page's load).
    const sized = frameObserver(
      () => {
        if (runs !== undefined && runs !== overflowing) {
          overflowing = runs;
        }
      },
      {
        read: () => {
          runs = list.scrollHeight > list.clientHeight;
        },
      }
    );
    sized.observe(list);
    sized.observeChildren(list);
    const rows = new MutationObserver(() => sized.request());
    rows.observe(list, { childList: true, subtree: true });
    return () => {
      sized.disconnect();
      rows.disconnect();
    };
  }
  /** The lane holds more than one project's rows: each names its project. */
  const manyProjects = $derived(
    new Set(
      feed.needs.flatMap((entry) =>
        "project" in entry && entry.project ? [entry.project.name] : []
      )
    ).size > 1
  );
  // A conversation's row opens it with its newest ask up, and the panel closes.
  provideAnswers(() =>
    answers
      ? {
          manyProjects,
          press: (conversation) => {
            answers.press(conversation);
            onchoose();
          },
        }
      : null
  );
  const stale = $derived(!feed.live);
  const needs = $derived(feed.needs);
  /** What waits on him, as its head counts it (home-state `askCount`). */
  const asking = $derived(askCount(needs));
  const updated = $derived(feed.updated);
  const moved = $derived(feed.moved);
  const rebalanced = $derived(feed.rebalanced);
  const artifactNotices = $derived(feed.artifactNotices);

  /** The hub's notices record is damaged: one row says so, with Reset. */
  const damaged = $derived(feed.noticesDamaged);
  /** Machines Add machine brought in, until their outcome is acknowledged (connect/). */
  const joined = $derived(
    connect.installs.filter((one) => one.state === "joined")
  );
  /** The notices standing: the update, each moved login and rebalance, each machine joined, each artifact's, or the damaged record. */
  const noticeCount = $derived(
    (updated ? 1 : 0) +
      moved.length +
      rebalanced.length +
      joined.length +
      artifactNotices.length +
      (damaged ? 1 : 0)
  );

  let resetting = $state(false);
  let resetProblem = $state<string | null>(null);
  /** Reset: the row goes once the hub's board says the record is whole again. */
  async function reset(): Promise<void> {
    resetting = true;
    resetProblem = null;
    try {
      await feed.resetNotices();
    } catch (error) {
      resetProblem = error instanceof Error ? error.message : String(error);
    } finally {
      resetting = false;
    }
  }
  /** Something stands to acknowledge. */
  const clearable = $derived(
    updated !== null ||
      moved.length > 0 ||
      rebalanced.length > 0 ||
      joined.length > 0 ||
      artifactNotices.length > 0
  );
  /** The update is all the panel holds: there is room for its notes. */
  const alone = $derived(
    needs.length === 0 &&
      moved.length === 0 &&
      rebalanced.length === 0 &&
      artifactNotices.length === 0
  );

  function dismissUpdate(notice: Notice): void {
    forgetFold(notice);
    feed.dismissUpdate(notice);
  }

  /** Clear all: every notice acknowledged at once; the section leaves with its rows. */
  function clearAll(): void {
    if (updated) {
      dismissUpdate(updated);
    }
    const ids = [
      ...moved.map((one) => one.id),
      ...rebalanced.map((one) => one.id),
      ...artifactNotices.flatMap((one) => one.parts.map((part) => part.id)),
    ];
    if (ids.length > 0) {
      feed.acknowledge(ids);
    }
    // A machine brought in is acknowledged as its notice's ✕ does: its install goes.
    for (const install of joined) {
      connect.remove(install.id).catch(() => undefined);
    }
  }
</script>

<!-- More than the panel holds: the house edge fade at the foot while more
     is below, and at the head once scrolled. The kit's edge fade at its
     full length on every width: a phone's short fade (the recipe's, for a
     narrow track's edge) lands in the gap between a row's words and its
     buttons and shows nothing; the panel's foot must read as "more below".
     On a phone the composer's row stays reachable under it: the bar, the
     gap, the home indicator and the composer's own row are kept clear.
     Sections part by a space step, each told apart by its head. -->
<div
  data-slot="list"
  class={[
    "flex max-h-(--list-max) flex-col overflow-y-auto overscroll-contain has-data-stuck:mask-(--stuck-fade) max-phone:max-h-(--list-max-phone)",
    overflowing && "kit-edge-fade-block",
  ]}
  data-safe-bottom
  style:--fade-len="var(--spacing-row)"
  style:--list-max={"min(calc(var(--spacing) * 140), calc(100dvh - calc(var(--spacing) * 30)))"}
  style:--list-max-phone={"calc(100dvh - var(--spacing-control-lg) - var(--spacing-space-3) - var(--safe-bottom) - calc(var(--spacing) * 24))"}
  style:--stuck-fade={"linear-gradient(to bottom, transparent, var(--color-tx) var(--fade-start), var(--color-tx))"}
  {@attach reflow()}
  {@attach measured}
>
  {#if needsShown && needs.length > 0}
    <section data-slot="section" aria-labelledby="caw-needs" data-flip="box">
      <div
        data-slot="head"
        class="mark-line flex items-center gap-space-2 px-space-3 pt-space-2 pb-space-1"
      >
        <!-- The section's glyph centred in the panel's one lead column, so
             its title starts on the rows' text column. -->
        <span
          data-slot="needs"
          data-caw-panel-glyph
          class="me-space-1 grid w-row-compact flex-none place-items-center self-center text-caution"
          data-box
          ><IconNeedsYou aria-hidden="true" class="size-icon-md" /></span
        >
        <span data-slot="title" class="type-label text-tx" id="caw-needs"
          >{commonWords.needsYou}</span
        >
        <span data-slot="count" class="type-meta num text-tx-2">{asking}</span>
      </div>
      <ul class="m-0 grid list-none gap-y-space-1 p-0">
        {#each needs as item (item.key)}
          <li data-flip>
            {#if item.kind === "conversation"}
              <ConversationRow {item} {onchoose} {stale} />
            {:else}
              <NeedsCard {item} {onchoose} {stale} />
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if noticeCount > 0}
    <section
      data-slot="section"
      aria-labelledby="caw-notices"
      class={[needs.length > 0 && "mt-space-4"]}
      data-flip="box"
    >
      <div
        data-slot="head"
        class="mark-line flex items-center gap-space-2 px-space-3 pt-space-2 pb-space-1"
      >
        <span
          data-slot="glyph"
          class="me-space-1 grid w-row-compact flex-none place-items-center self-center text-tx-2"
          data-box><IconNotices aria-hidden="true" class="size-icon-md" /></span
        >
        <span data-slot="title" class="type-label text-tx" id="caw-notices"
          >Notices</span
        >
        <span data-slot="count" class="type-meta num text-tx-2"
          >{noticeCount}</span
        >
        {#if clearable}
          <!-- Clear all: the kit's xs ghost, always shown, its words ending
               on the panel's one trailing edge (`margin="hang-end"`), so its
               box and its hover fill keep their size. Hung flush with the
               list's clip, it rings inside its box (`ring="inset"`, The One
               Ring Rule). It rides the head's line without making it
               taller. -->
          <Button
            data-clear
            aria-label="Clear all {noticeCount} notices"
            data-box
            class="ms-auto -my-space-1 self-center"
            margin="hang-end"
            ring="inset"
            onclick={clearAll}
            size="xs"
            tone="quiet"
            variant="ghost">Clear all</Button
          >
        {/if}
      </div>
      <!-- Notices part by the kit's row gap (ui/row `RowList`), with no rule. -->
      <ul data-slot="notices" class="m-0 grid list-none gap-y-space-1 p-0">
        {#if damaged}
          <!-- The damaged record: its words on the rows' text column, Reset
               at the panel's one trailing edge, the hub's refusal under
               them. -->
          <li
            class="grid grid-cols-(--damaged-cols) items-box-start gap-x-space-2 gap-y-space-1 py-space-2 pe-space-3 ps-(--damaged-lead)"
            data-flip
            style:--damaged-cols="1fr auto"
            style:--damaged-lead="var(--spacing-card-text)"
          >
            <p data-slot="words" class="m-0 type-meta text-danger" role="alert">
              {damagedHubRecordWords("notices", damaged)}
            </p>
            <Button
              failed={resetProblem !== null}
              label="Reset"
              onclick={reset}
              pending={resetting}
              pendingLabel="Resetting…"
              size="xs"
              variant="neutral"
            />
            {#if resetProblem}
              <p class="col-span-full m-0 type-meta text-tx-2">
                {resetProblem}
              </p>
            {/if}
          </li>
        {/if}
        {#if updated}
          {@const notice = updated}
          <li data-flip>
            <UpdateCard
              {alone}
              {notice}
              outranked={needs.length > 0}
              onaction={(action) => feed.actOnUpdate(notice, action)}
              ondismiss={() => dismissUpdate(notice)}
            />
          </li>
        {/if}
        {#if moved.length > 0}
          <li data-flip>
            <MovedLogins
              {moved}
              {onchoose}
              ondismiss={(ids) => feed.acknowledge(ids)}
            />
          </li>
        {/if}
        {#if rebalanced.length > 0}
          <li data-flip>
            <RebalanceNotices
              notices={rebalanced}
              ondismiss={(ids) => feed.acknowledge(ids)}
            />
          </li>
        {/if}
        {#each joined as install (install.id)}
          <li data-flip>
            <InstallNotice {install} {onchoose} />
          </li>
        {/each}
        {#each artifactNotices as notice (notice.artifactId)}
          <li data-flip>
            <ArtifactNoticeRow
              {notice}
              {onchoose}
              ondismiss={(ids) => feed.acknowledge(ids)}
            />
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <!-- Caught up only when nothing needs him at all: with Home leading the
       work (`needsShown` off) the list stands empty rather than saying so. -->
  {#if needs.length === 0 && noticeCount === 0}
    <!-- mark-line: Caw stands above the words, not beside them -->
    <div
      data-slot="caw-panel-empty"
      class="grid justify-items-center gap-space-2 px-space-4 pt-space-6 pb-space-4 type-label text-tx-2 outline-off"
      data-flip
      role="status"
      tabindex="-1"
    >
      {#if feed.connected}
        <CawFace size={48} status="ready" />
      {/if}
      <span>{quiet}</span>
    </div>
  {/if}
</div>
