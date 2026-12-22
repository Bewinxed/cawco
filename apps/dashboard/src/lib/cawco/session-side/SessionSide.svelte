<script lang="ts">
  /**
   * The conversation's own pane (tsk-710): what the session has besides its
   * conversation, one tab at a time, each the house's side card
   * (SideSurface) whose head is the pane's one bar, ending in the pane's
   * switch: the preview, live and whole (PreviewPane); its changes, where
   * they go and what they are (ChangesView); its files, what it made and
   * what its conversation carried (FilesView); and a task stood beside it while one is
   * (TaskPane, tasks/beside.svelte.ts). SideSplit stands it beside the
   * conversation, or in the sheet on a phone.
   *
   * A press on the switch shows its tab whole in the next frame, so nothing
   * of a tab is left to that frame but showing it. A tab is built once and
   * kept: beside the conversation while the page is idle, ahead of its first
   * press (`ahead`), else as it is first shown. A page in the preview stays
   * loaded behind another tab, and is loaded once Preview first comes to the
   * front. A tab away is put away as a pane is (`content-visibility: hidden`,
   * motion/rest `holdSkipped`), which keeps its style and layout, and is as
   * wide as the pane will be for it (`widthOf`), so it comes back laid out
   * already whatever width the tab before it left the pane at.
   */
  import type { Snippet } from "svelte";
  import { whenIdle } from "#lib/platform/idle-build.svelte.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import RegionBoundary from "../RegionBoundary.svelte";
  import FailedSurface from "../side/FailedSurface.svelte";
  import ChangesView from "./ChangesView.svelte";
  import FilesView from "./FilesView.svelte";
  import type { SideData } from "./side-data.svelte";
  import { SIDE_TABS, type SideTab } from "./side-state.svelte";

  let {
    viewId,
    data,
    tabs,
    shown,
    front,
    widthOf,
    open,
    sheet,
    slot,
    preview,
    task,
    onclose,
    onpicked,
    onrefused,
    closeFailed,
  }: {
    viewId: string;
    data: SideData;
    /** The tabs with something in them. */
    tabs: readonly SideTab[];
    /** The tab on show. */
    shown: SideTab;
    /** The tab drawn: `shown`, once the switch stands in its head. */
    front: SideTab;
    /** The width a tab is laid out at, in px; null where it is as wide as the pane. */
    widthOf: (tab: SideTab) => number | null;
    /** The pane is open, and its conversation on screen. */
    open: boolean;
    /** It stands in the phone's sheet. */
    sheet: boolean;
    /** The switch's slot in a tab's head: it holds the switch while that tab is on show. */
    slot: Snippet<[SideTab]>;
    /** The Preview tab: the preview pane, the switch's slot at its head's end, and whether it has come to the front yet. */
    preview: Snippet<[Snippet, boolean, boolean]>;
    /** The Task tab: the task stood beside, while one is. */
    task?: Snippet<[Snippet, boolean]>;
    /** Puts the pane away: the sheet's Close. */
    onclose?: () => void;
    /** An artifact chosen in Files, from the keyboard or not. */
    onpicked: (id: string, byKeyboard: boolean) => void;
    /** The hub would not show an artifact chosen in Files. */
    onrefused: () => void;
    /** A tab stopped on a render error, its card's Close pressed: what it held goes. */
    closeFailed: (tab: SideTab) => void;
  } = $props();

  /** How long after the page starts a tab is built ahead of its press, ms: past its first seconds, which are its load's (idle-build `START_MS`). Our call. */
  const AHEAD_MS = 5000;
  /** The tabs that have come to the front. */
  let came = $state<SideTab[]>([]);
  $effect.pre(() => {
    if (!came.includes(shown)) {
      came = [...came, shown];
    }
  });
  const hasCome = (tab: SideTab) => tab === shown || came.includes(tab);
  /** The tabs built before they came to the front: beside the conversation the next is a press away. */
  let ahead = $state<SideTab[]>([]);
  $effect(() => {
    const next =
      open && !sheet
        ? tabs.find((tab) => !(hasCome(tab) || ahead.includes(tab)))
        : undefined;
    if (!next) {
      return;
    }
    let cancel: (() => void) | undefined;
    const wait = setTimeout(
      () => {
        cancel = whenIdle(() => {
          ahead = [...ahead, next];
        });
      },
      Math.max(0, AHEAD_MS - performance.now())
    );
    return () => {
      clearTimeout(wait);
      cancel?.();
    };
  });
  const isBuilt = (tab: SideTab) => hasCome(tab) || ahead.includes(tab);
  /** Each tab's own slot, for its card's head. */
  const SLOTS: Record<SideTab, Snippet> = {
    preview: previewSlot,
    changes: changesSlot,
    files: filesSlot,
    task: taskSlot,
  };
</script>

{#snippet previewSlot()}{@render slot("preview")}{/snippet}
{#snippet changesSlot()}{@render slot("changes")}{/snippet}
{#snippet filesSlot()}{@render slot("files")}{/snippet}
{#snippet taskSlot()}{@render slot("task")}{/snippet}

{#snippet tabBody(tab: SideTab)}
  {#if tab === "preview"}
    {@render preview(previewSlot, sheet, hasCome("preview"))}
  {:else if tab === "changes"}
    <ChangesView
      {data}
      instanceId={viewId}
      live={open && front === "changes"}
      {onclose}
      {sheet}
      switcher={changesSlot}
    />
  {:else if tab === "files"}
    <FilesView
      instanceId={viewId}
      {onclose}
      {onpicked}
      {onrefused}
      {sheet}
      switcher={filesSlot}
    />
  {:else if task}
    {@render task(taskSlot, sheet)}
  {/if}
{/snippet}

<div
  class="relative flex h-full min-h-0 min-w-0 flex-col"
  data-side-tab={shown}
  data-slot="session-side"
>
  {#each SIDE_TABS as tab (tab)}
    {#if isBuilt(tab)}
      {const away = $derived(tab !== front)}
      {const width = $derived(widthOf(tab))}
      <div
        class="absolute inset-y-0 end-0 w-tab-kept flex min-h-0 min-w-0 flex-col data-away:clipped-away data-away:content-visibility-hidden"
        data-away={away || undefined}
        data-offscreen={away || undefined}
        data-tab={tab}
        style:--tab-width={width === null ? undefined : `${width}px`}
        {@attach holdSkipped(away, {
          kept: tab === "changes" || tab === "files",
        })}
      >
        <RegionBoundary part={tab}>
          {@render tabBody(tab)}
          {#snippet chrome(face)}
            <FailedSurface
              onclose={() => closeFailed(tab)}
              switcher={SLOTS[tab]}
              what={tab === "task" ? "task" : "preview"}
            >
              {@render face()}
            </FailedSurface>
          {/snippet}
        </RegionBoundary>
      </div>
    {/if}
  {/each}
</div>
