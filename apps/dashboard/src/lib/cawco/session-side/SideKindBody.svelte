<script lang="ts">
  /**
   * One kind of what the session has, as the pane draws it: its rows on
   * the kit's row grid. `whole` draws all of it (the kind opened from its
   * card's head); a card draws what is left to see at a glance (the
   * plan's steps still to do, the first files, the checks), and says how
   * many more stand behind its head. Every row that opens something opens
   * it in the pane (the preview, a file's diff); a delegate opens its own
   * conversation.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import { IconFileCode } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { ARTIFACT_GLYPH } from "../artifact-glyph";
  import ArtifactCards from "../files/ArtifactCards.svelte";
  import type { PlanNode } from "../plan";
  import PlanTree from "../plan/PlanTree.svelte";
  import SessionMark from "../SessionMark.svelte";
  import LinkStateGlyph from "../tasks/LinkStateGlyph.svelte";
  import SideRow from "./SideRow.svelte";
  import {
    fileName,
    folderOf,
    type SessionSideData,
    type SideKind,
    type SideOpened,
  } from "./side-data";

  let {
    data,
    kind,
    whole = true,
    onopen,
    onartifact,
    page,
  }: {
    data: SessionSideData;
    kind: SideKind;
    /** All of it; false, a card's glance. */
    whole?: boolean;
    onopen: (opened: SideOpened) => void;
    onartifact: (artifact: ArtifactSummary) => void;
    /** The page the preview shows, live (the stage's page in the product). */
    page?: Snippet;
  } = $props();

  /**
   * The desk window the preview's page is laid out in on its card (w-360
   * by h-225, 1440 by 900: the stage's desk frame, 16:10 as the card's
   * picture), before it is scaled to the card's width.
   */
  const PAGE_W = 1440;
  /** The preview card's picture's width as laid out, px; 0 until measured. */
  let across = $state(0);

  /** How many rows a card shows of a list before its "more". */
  const GLANCE = 3;

  /** The plan's steps still to do, for a card's glance. */
  const left = (nodes: PlanNode[]): PlanNode[] =>
    nodes
      .filter(
        (node) =>
          node.status !== "completed" ||
          node.children.some((child) => child.status !== "completed")
      )
      .map((node) => ({ ...node, children: left(node.children) }));

  const files = $derived(whole ? data.changes : data.changes.slice(0, GLANCE));
  const delegates = $derived(
    whole ? data.delegates : data.delegates.slice(0, GLANCE)
  );
  /** Rows a card's glance leaves behind its head. */
  const hidden = $derived.by(() => {
    if (kind === "changes") {
      return data.changes.length - files.length;
    }
    if (kind === "delegates") {
      return data.delegates.length - delegates.length;
    }
    return 0;
  });
  const DOT = { passed: "done", failed: "failed", running: "working" } as const;
  const SAID = {
    passed: words.checkPassed,
    failed: words.checkFailed,
    running: words.checkRunning,
  } as const;
</script>

{#snippet more()}
  <!-- How many rows stand behind the card's head, its words on the rows'
       text keyline: the rows' own columns, side room and clear edge
       (SideRow), the lead empty. -->
  <p
    class="m-0 rows-grid gap-x-space-3 border-x border-transparent px-space-3 pt-space-1 pb-space-2 type-meta text-tx-2"
  >
    <span class="col-start-2">{words.more(hidden)}</span>
  </p>
{/snippet}

{#snippet diffCount(added: number, removed: number)}
  <span class="flex-none type-label num text-tx">
    {#if added > 0}<span class="text-success">+{added}</span>{/if}
    {#if removed > 0}<span class="text-danger">−{removed}</span>{/if}
  </span>
{/snippet}

{#if kind === "preview"}
  {#if data.preview && page}
    <!-- The page itself, live and held still: laid out in a desk window
         (PAGE_W by PAGE_H, the stage's desk frame) and scaled to the card's
         width, so the whole page shows, never its corner. A press anywhere
         on it opens it whole. -->
    <button
      aria-label="{words.preview}: {data.preview.title}"
      class="block w-full overflow-clip rounded-sm text-start control control-quiet focus-inset"
      onclick={() => onopen({ kind: "preview" })}
      type="button"
    >
      <span
        class="pointer-events-none relative block aspect-16/10 overflow-clip rounded-sm"
        inert
        {@attach frameSize(
          (node: HTMLElement) => node.clientWidth,
          (width) => {
            across = width;
          }
        )}
      >
        <span
          class="absolute top-0 left-0 block h-225 w-360 origin-top-left scale-(--fit)"
          class:invisible={across === 0}
          style:--fit={across / PAGE_W}
        >
          {@render page()}
        </span>
      </span>
    </button>
  {:else}
    <p class="m-0 border-x border-transparent px-space-3 py-space-2 type-body text-tx-2">
      {words.noPreview}
    </p>
  {/if}
{:else if kind === "changes"}
  {#if data.changes.length === 0}
    <p class="m-0 border-x border-transparent px-space-3 py-space-2 type-body text-tx-2">
      {words.noChanges}
    </p>
  {:else}
    <RowList aria-label={words.changes}>
      {#each files as file (file.path)}
        <SideRow
          label="{fileName(file.path)}, {folderOf(file.path)}"
          onclick={() => onopen({ kind: "diff", path: file.path })}
        >
          {#snippet lead()}
            <IconFileCode class="size-icon-16" />
          {/snippet}
          <span class="block line-clip type-label text-tx"
            >{fileName(file.path)}</span
          >
          <span class="block line-clip type-meta text-tx-2"
            >{folderOf(file.path)}</span
          >
          {#snippet trail()}
            {@render diffCount(file.added, file.removed)}
          {/snippet}
        </SideRow>
      {/each}
    </RowList>
    {#if hidden > 0}
      {@render more()}
    {/if}
  {/if}
{:else if kind === "plan"}
  {#if data.plan.length === 0}
    <p class="m-0 border-x border-transparent px-space-3 py-space-2 type-body text-tx-2">{words.noPlan}</p>
  {:else}
    <!-- The plan's tree, its steps' words on the rows' text keyline: past
         a row's clear edge and side room (SideRow's border and px-space-3)
         its mark and the gap after it fill the lead column (icon-16 and
         space-2, `lead`'s 24), so the grid's column gap (ps-space-3) brings
         its words to the keyline. -->
    <div class="ms-space-3 border-s border-transparent ps-space-3 pe-space-3">
      <PlanTree nodes={whole ? data.plan : left(data.plan)} />
    </div>
  {/if}
{:else if kind === "delegates"}
  {#if data.delegates.length === 0}
    <p class="m-0 border-x border-transparent px-space-3 py-space-2 type-body text-tx-2">
      {words.noDelegates}
    </p>
  {:else}
    <RowList aria-label={words.delegates}>
      {#each delegates as one (one.id)}
        <SideRow onclick={() => undefined}>
          {#snippet lead()}
            <SessionMark agent={one.agent} status={one.status} />
          {/snippet}
          <span class="block line-clip type-label text-tx">{one.title}</span>
          <span class="block line-clip type-meta text-tx-2">{one.said}</span>
        </SideRow>
      {/each}
    </RowList>
    {#if hidden > 0}
      {@render more()}
    {/if}
  {/if}
{:else if kind === "pulls"}
  {#if data.pulls.length === 0}
    <p class="m-0 border-x border-transparent px-space-3 py-space-2 type-body text-tx-2">{words.noPulls}</p>
  {:else}
    <RowList aria-label={words.pulls}>
      {#each data.pulls as pull (pull.number)}
        {@const passed = pull.checks.filter(
          (check) => check.state === "passed"
        ).length}
        <SideRow onclick={() => undefined}>
          {#snippet lead()}
            <LinkStateGlyph glyph={pull.state} size="md" />
          {/snippet}
          <span class="block type-label text-pretty text-tx"
            >{pull.title}
            <span class="num text-tx-2">#{pull.number}</span></span
          >
          <span class="block line-clip type-meta text-tx-2"
            >{words.checksPassed(passed, pull.checks.length)}</span
          >
        </SideRow>
        {#each whole ? pull.checks : pull.checks.filter((check) => check.state !== "passed") as check (check.name)}
          <SideRow>
            {#snippet lead()}
              <LiveDot size="md" status={DOT[check.state]} />
            {/snippet}
            <span class="block line-clip type-label text-tx">{check.name}</span>
            {#snippet trail()}
              <span class="type-label text-tx-2">{SAID[check.state]}</span>
            {/snippet}
          </SideRow>
        {/each}
      {/each}
    </RowList>
  {/if}
{:else if kind === "artifacts"}
  {#if data.artifacts.length === 0}
    <p class="m-0 border-x border-transparent px-space-3 py-space-2 type-body text-tx-2">
      {words.noArtifacts}
    </p>
  {:else}
    {#if whole}
      <ArtifactCards
        cards={data.artifacts.map((artifact) => ({ artifact, within: null }))}
        onpick={onartifact}
        view="thumbnails"
      />
    {:else}
      <!-- A card's glance: each on the card's row columns, its kind's glyph,
           its name, and its age; the one waiting on you its dot. -->
      <RowList aria-label={words.artifacts}>
        {#each data.artifacts as artifact (artifact.id)}
          {@const Glyph = ARTIFACT_GLYPH[artifact.kind]}
          <SideRow onclick={() => onartifact(artifact)}>
            {#snippet lead()}
              <span class="relative inline-grid">
                <Glyph class="size-icon-16" />
                {#if artifact.waiting}
                  <LiveDot
                    class="absolute -end-space-1 -top-space-1"
                    cut
                    status="needs"
                  />
                {/if}
              </span>
            {/snippet}
            <span class="block line-clip type-label text-tx"
              >{artifact.title}</span
            >
            {#snippet trail()}
              <span class="type-label num text-tx-2"
                >{formatAgeShort(Date.parse(artifact.createdAt))}</span
              >
            {/snippet}
          </SideRow>
        {/each}
      </RowList>
    {/if}
  {/if}
{/if}
