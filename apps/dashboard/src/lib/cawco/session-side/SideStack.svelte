<script lang="ts">
  /**
   * Shape B of the session's pane: a section per kind, stacked on the
   * pane's own ground with no card round it (the owner's pin, 2026-12-12:
   * "u prolly don't even need this cards") (Perplexity's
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
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import { IconChevronRight, IconExternal } from "#lib/icons.js";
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
    without = [],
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
    /** Kinds that stand elsewhere (the preview, on its own tab). */
    without?: readonly SideKind[];
  } = $props();

  const kinds = $derived(
    kindsHeld(data).filter((kind) => !without.includes(kind))
  );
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
  <!-- The section's head as the sidebar's (Recent, Projects): the kit's
       group label, a hairline seam over every section after the first,
       its name and figure in the label's ink and no glyph, one box for
       every head (the seam is the section's), so the rows
       under it lead with theirs (the owner's pin on the stack, 2026-12-12:
       "ever heard of visual hierarchy?"). Where the section shows only
       part of its kind, the head opens it whole. -->
  {#if partial(kind)}
    <!-- The kit's label as it stands (its px-3), with the rows' 1px edge,
         so the name starts where the rows' glyphs do. -->
    <Sidebar.GroupLabel>
      {#snippet child({ props })}
        <button
          {...props}
          class={[props.class, "w-full gap-space-1 whitespace-nowrap text-start control control-quiet focus-inset"]}
          onclick={() => {
            opened = { kind: "kind", of: kind };
          }}
          type="button"
        >
          <span
            >{SIDE_NAME[kind]}{#if figure}<span class="ms-space-2 num"
                >{figure}</span
              >{/if}</span
          >
          <!-- The way in beside the name, never at the far end, where the
               pane's floating switch stands over the first head. -->
          <IconChevronRight class="size-icon-16 text-tx-2" />
        </button>
      {/snippet}
    </Sidebar.GroupLabel>
  {:else}
    <Sidebar.GroupLabel
      class="whitespace-nowrap border border-transparent"
     
    >
      <span
        >{SIDE_NAME[kind]}{#if figure}<span class="ms-space-2 num"
            >{figure}</span
          >{/if}</span
      >
    </Sidebar.GroupLabel>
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
        "flex min-h-0 flex-auto flex-col overflow-y-auto pt-bar-inset pb-space-2",
        sheet ? "px-space-4" : "px-space-2",
      ]}
    >
      {#each kinds as kind, at (kind)}
        <section
          aria-label={SIDE_NAME[kind]}
          class={[
            "flex flex-none flex-col",
            // The sidebar's section seam (Sidebar.GroupLabel `seam`), drawn
            // on the section, so every head has one box whatever stands
            // over it.
            at > 0 && "mt-space-2 border-t border-t-ui pt-space-2",
          ]}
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
