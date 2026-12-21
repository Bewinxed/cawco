<script lang="ts">
  /**
   * The conversation's own pane (tsk-710): what the session has besides its
   * conversation, one tab at a time, each the house's side card
   * (SideSurface) whose head is the pane's one bar, ending in the pane's
   * switch: the preview, live and whole (PreviewPane); its changes, where
   * they go and what they are (ChangesView); its files, what it made and
   * what its conversation carried (FilesView); and a task stood beside it while one is
   * (TaskPane, tasks/beside.svelte.ts). A tab is built the first time it is
   * shown and kept, so a page in the preview stays loaded behind another
   * tab, and a tab shown again stands where it was scrolled to; the tab
   * shown comes in on a cross-fade. One not shown is put away as a pane is
   * (`content-visibility: hidden`, motion/rest `holdSkipped`): its style and
   * layout are kept, so showing it again restyles only what changed. Put
   * away with `hidden` instead, every tab shown again was styled and laid
   * out whole in the press that chose it (Library's 850 elements, 40–60ms
   * of style at each switch back). SideSplit stands it beside
   * the conversation, or in the sheet on a phone.
   */
  import type { Snippet } from "svelte";
  import { animate } from "#lib/platform/motion/animate.js";
  import { dur, ease } from "#lib/platform/motion/curves.svelte.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { scrollPlaces } from "#lib/platform/scroll-places.js";
  import RegionBoundary from "../RegionBoundary.svelte";
  import FailedSurface from "../side/FailedSurface.svelte";
  import ChangesView from "./ChangesView.svelte";
  import FilesView from "./FilesView.svelte";
  import type { SideData } from "./side-data.svelte";
  import type { SideTab } from "./side-state.svelte";

  let {
    viewId,
    data,
    shown,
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
    /** The tab on show. */
    shown: SideTab;
    /** The pane is open, and its conversation on screen. */
    open: boolean;
    /** It stands in the phone's sheet. */
    sheet: boolean;
    /** The switch's slot in a tab's head: it holds the switch while that tab is on show. */
    slot: Snippet<[SideTab]>;
    /** The Preview tab: the preview pane, the switch's slot at its head's end. */
    preview: Snippet<[Snippet, boolean]>;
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

  /** The tabs built so far: kept once shown. */
  let built = $state<SideTab[]>([]);
  $effect.pre(() => {
    if (!built.includes(shown)) {
      built = [...built, shown];
    }
  });
  const isBuilt = (tab: SideTab) => tab === shown || built.includes(tab);
  /** Each tab's own slot, for its card's head. */
  const SLOTS: Record<SideTab, Snippet> = {
    preview: previewSlot,
    changes: changesSlot,
    files: filesSlot,
    task: taskSlot,
  };

  /** The tab on show comes in on a cross-fade; opacity only, so it runs with less motion too. */
  const fadeIn = (tab: SideTab) => (node: HTMLElement) => {
    if (tab === shown) {
      animate(node, [{ opacity: 0 }, { opacity: 1 }], {
        duration: dur("--duration-fast"),
        easing: ease("--ease-out"),
      });
    }
  };
</script>

{#snippet previewSlot()}{@render slot("preview")}{/snippet}
{#snippet changesSlot()}{@render slot("changes")}{/snippet}
{#snippet filesSlot()}{@render slot("files")}{/snippet}
{#snippet taskSlot()}{@render slot("task")}{/snippet}

{#snippet tabBody(tab: SideTab)}
  {#if tab === "preview"}
    {@render preview(previewSlot, sheet)}
  {:else if tab === "changes"}
    <ChangesView
      {data}
      instanceId={viewId}
      live={open && shown === "changes"}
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
  {#each ["preview", "changes", "files", "task"] as const as tab (tab)}
    {#if isBuilt(tab)}
      {@const away = tab !== shown}
      <div
        class="absolute inset-0 flex min-h-0 min-w-0 flex-col data-away:clipped-away data-away:content-visibility-hidden"
        data-away={away || undefined}
        data-offscreen={away || undefined}
        data-tab={tab}
        {@attach fadeIn(tab)}
        {@attach scrollPlaces}
        {@attach holdSkipped(away)}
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
