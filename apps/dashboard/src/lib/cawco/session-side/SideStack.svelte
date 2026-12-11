<script lang="ts">
  /**
   * Shape B of the session's pane: a card per kind, stacked (Perplexity's
   * Artifacts / Sources / Usage rows, Claude Code's session cards, Manus's
   * plan line), every kind in sight at once at a glance: the preview live
   * at the card's width, the plan's steps still to do, the delegates, the
   * first files changed, the checks not yet passed, the artifacts. One
   * thing opens in place and fills the pane (the preview, a file's diff, a
   * kind whole from its head), Back over it to the stack. Only kinds the
   * session has anything of stand as cards.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconChevronRight, IconExternal } from "#lib/icons.js";
  import KindGlyph from "./KindGlyph.svelte";
  import SideItemHead from "./SideItemHead.svelte";
  import SideKindBody from "./SideKindBody.svelte";
  import SideOpen from "./SideOpen.svelte";
  import {
    figureOf,
    fileName,
    folderOf,
    kindsHeld,
    type SessionSideData,
    type SideKind,
    type SideOpened,
  } from "./side-data";
  import { SIDE_NAME } from "./side-glyphs";

  let {
    data,
    opened = $bindable(null),
    page,
    onartifact,
    head,
    sheet = false,
  }: {
    data: SessionSideData;
    /** What fills the pane in place of the stack. */
    opened?: SideOpened;
    page?: Snippet;
    onartifact: (artifact: ArtifactSummary) => void;
    /** What stands over the stack's trailing end (the phone sheet's Close). */
    head?: Snippet;
    /**
     * In the phone's bottom sheet: the cards stand on the sheet head's
     * inset (its title's start, its Close's end), where beside a desk's
     * conversation they stand on the bar's (its toggle's end).
     */
    sheet?: boolean;
  } = $props();

  const kinds = $derived(kindsHeld(data));
  /** A kind its card shows only part of: its head opens it whole. */
  const partial = (kind: SideKind): boolean =>
    kind === "changes"
      ? data.changes.length > 3
      : kind === "artifacts" || kind === "pulls" || kind === "plan";
  const diff = $derived.by(() => {
    const now = opened;
    return now?.kind === "diff"
      ? data.changes.find((one) => one.path === now.path)
      : undefined;
  });
  const back = () => {
    opened = null;
  };
</script>

{#snippet cardHead(kind: SideKind)}
  {@const figure = figureOf(data, kind)}
  {@const opens = kind === "preview" || partial(kind)}
  <!-- On the card's row columns, as its rows stand: the glyph in the lead
       column, the name and its figure from the text keyline, the way in at
       the trailing edge where the head opens the kind whole. -->
  {#snippet cells()}
    <span class="col-start-1 lead-mark"><KindGlyph {data} {kind} /></span>
    <span class="col-start-2 lead-words min-w-0">
      <span class="type-label text-tx">{SIDE_NAME[kind]}</span>
      {#if figure}
        <span class="ms-space-2 type-label num text-tx-2">{figure}</span>
      {/if}
    </span>
  {/snippet}
  {#if opens}
    <button
      class="rows-grid lead-axis min-h-row w-full gap-x-space-3 rounded-sm px-space-2 lead-room-row text-start control control-quiet focus-inset"
      onclick={() => {
        opened =
          kind === "preview" ? { kind: "preview" } : { kind: "kind", of: kind };
      }}
      type="button"
    >
      {@render cells()}
      <span class="col-start-3 lead-mark">
        <IconChevronRight class="size-icon-16 text-tx-2" />
      </span>
    </button>
  {:else}
    <!-- A clear edge where the opening head has its control's (SideRow). -->
    <div
      class="rows-grid lead-axis min-h-row w-full gap-x-space-3 border border-transparent px-space-2 lead-room-row"
    >
      {@render cells()}
    </div>
  {/if}
{/snippet}

<div class="flex min-h-0 flex-auto flex-col" data-slot="side-stack">
  {#if opened?.kind === "preview" && data.preview}
    <SideItemHead onback={back} title={data.preview.title}>
      {#snippet sub()}<span class="truncate">{data.preview?.address}</span
        >{/snippet}
      {#snippet actions()}
        <Button
          aria-label={words.openInTab}
          icon={IconExternal}
          size="icon-sm"
          tone="quiet"
          variant="ghost"
        />
        {@render head?.()}
      {/snippet}
    </SideItemHead>
    <SideOpen {data} opened={{ kind: "preview" }} {page} />
  {:else if opened?.kind === "diff" && diff}
    <SideItemHead onback={back} title={fileName(diff.path)}>
      {#snippet sub()}
        <span class="min-w-0 truncate">{folderOf(diff.path)}</span>
        <span class="flex-none num"
          ><span class="text-success">+{diff.added}</span>
          <span class="text-danger">−{diff.removed}</span></span
        >
      {/snippet}
      {#snippet actions()}{@render head?.()}{/snippet}
    </SideItemHead>
    <SideOpen {data} {opened} {page} />
  {:else if opened?.kind === "kind"}
    {@const kind = opened.of}
    {@const figure = figureOf(data, kind)}
    <SideItemHead onback={back} title={SIDE_NAME[kind]}>
      {#snippet sub()}{#if figure}<span class="num">{figure}</span
          >{/if}{/snippet}
      {#snippet actions()}{@render head?.()}{/snippet}
    </SideItemHead>
    <div class="min-h-0 flex-auto overflow-y-auto px-space-3 pb-space-2">
      <SideKindBody
        {data}
        {kind}
        {onartifact}
        onopen={(next) => {
          opened = next;
        }}
        {page}
      />
    </div>
  {:else}
    {#if head}
      <div class="flex flex-none justify-end px-space-2 pt-space-2">
        {@render head()}
      </div>
    {/if}
    <div
      class={[
        "flex min-h-0 flex-auto flex-col gap-space-2 overflow-y-auto py-space-2",
        sheet ? "px-space-4" : "px-space-2",
      ]}
    >
      {#each kinds as kind (kind)}
        <section
          aria-label={SIDE_NAME[kind]}
          class="flex flex-none flex-col rounded-lg p-space-1 surface-flow"
          style:--row-cols="var(--spacing-lead) minmax(0, 1fr) auto"
          data-kind={kind}
        >
          {@render cardHead(kind)}
          <SideKindBody
            {data}
            {kind}
            {onartifact}
            onopen={(next) => {
              opened = next;
            }}
            {page}
            whole={false}
          />
        </section>
      {/each}
    </div>
  {/if}
</div>
