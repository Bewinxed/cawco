<script lang="ts">
  /**
   * Shape A of the session's pane: a tab per kind (Cofounder's Preview /
   * Changes / Replay / Scratchpad, Devin's Worklog / Changes / PR), one
   * kind filling the pane at a time. The chosen tab says its name; the rest
   * stand as their glyph and how many they hold, so six kinds fit the
   * pane's width and each still tells its count. Only kinds the session
   * has anything of stand as tabs. A changed file opens its diff inside
   * Changes, Back over it; the preview is its own tab, the page filling it.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { IconExternal } from "#lib/icons.js";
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
    tab = $bindable(),
    opened = $bindable(null),
    page,
    onartifact,
    head,
    compact = false,
  }: {
    data: SessionSideData;
    /** The kind in front. */
    tab: SideKind;
    /** A file's diff open over Changes. */
    opened?: SideOpened;
    page?: Snippet;
    onartifact: (artifact: ArtifactSummary) => void;
    /** What stands at the tabs' trailing end (the phone sheet's Close). */
    head?: Snippet;
    /**
     * Every tab its glyph and figure alone, the chosen one's name said
     * over the tabs (a phone's sheet names it in its head).
     */
    compact?: boolean;
  } = $props();

  const kinds = $derived(kindsHeld(data));
  const diff = $derived.by(() => {
    const now = opened;
    return now?.kind === "diff"
      ? data.changes.find((one) => one.path === now.path)
      : undefined;
  });
</script>

<div class="flex min-h-0 flex-auto flex-col" data-slot="side-tabs">
  <div class="flex flex-none items-center gap-space-2 px-space-4 pt-space-2">
    <Tabs
      class="min-w-0 flex-auto"
      onValueChange={(next) => {
        tab = next as SideKind;
        opened = null;
      }}
      size="compact"
      value={tab}
      values={kinds}
    >
      <TabsList aria-label={words.label}>
        {#each kinds as kind (kind)}
          {@const figure = figureOf(data, kind)}
          <TabItem
            aria-label={figure
              ? `${SIDE_NAME[kind]}, ${figure}`
              : SIDE_NAME[kind]}
            glyphOnly={compact || tab !== kind}
            label={SIDE_NAME[kind]}
            title={SIDE_NAME[kind]}
            value={kind}
          >
            {#snippet lead()}<KindGlyph {data} {kind} />{/snippet}
            {#snippet after()}
              {#if figure}
                <span class="num text-tx-2">{figure}</span>
              {/if}
            {/snippet}
          </TabItem>
        {/each}
      </TabsList>
    </Tabs>
    {@render head?.()}
  </div>

  {#if tab === "preview" && data.preview}
    <SideItemHead title={data.preview.title}>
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
      {/snippet}
    </SideItemHead>
    <SideOpen {data} opened={{ kind: "preview" }} {page} />
  {:else if tab === "changes" && opened?.kind === "diff" && diff}
    <SideItemHead
      onback={() => {
        opened = null;
      }}
      title={fileName(diff.path)}
    >
      {#snippet sub()}
        <span class="min-w-0 truncate">{folderOf(diff.path)}</span>
        <span class="flex-none num"
          ><span class="text-success">+{diff.added}</span>
          <span class="text-danger">−{diff.removed}</span></span
        >
      {/snippet}
    </SideItemHead>
    <SideOpen {data} {opened} {page} />
  {:else}
    <div class="min-h-0 flex-auto overflow-y-auto px-space-4 py-space-2">
      <SideKindBody
        {data}
        kind={tab}
        {onartifact}
        onopen={(next) => {
          if (next?.kind === "preview") {
            tab = "preview";
            opened = null;
            return;
          }
          opened = next;
        }}
        {page}
      />
    </div>
  {/if}
</div>
