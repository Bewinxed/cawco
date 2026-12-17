<script lang="ts">
  /**
   * A conversation and its own pane (PRD §5.2, tsk-710): the transcript in
   * one side of the resizable split (Split), and on the other what the
   * session has besides its conversation (SessionSide): its preview, its
   * changes, what it made with its plan and its delegates, and a task stood
   * beside it while one is (tasks/beside.svelte.ts), one tab at a time
   * under the pane's one switch. On a desk and at an iPad's regular width
   * it is the split. On a phone, or in a pane under the phone breakpoint
   * (layoutPolicy.sideDrawer), the same pane rises as a sheet (SideSheet)
   * from the conversation's bar, the switch in its head: on a phone over
   * the composer, in the desk's narrow pane standing on it. Either way the
   * conversation stays on screen (DESIGN.md, The Open Page Rule). The plan's
   * ring stays the composer's too (plan/PlanPane).
   *
   * The pane opens by itself the first time the conversation has something
   * to show, and then stands as the person left it (the owner's pick, "By
   * itself the first time, then as you left it"): put away by the bar's
   * toggle (session-side/side-state.svelte.ts `sideToggles`), or opened by
   * a press on the switch. Put away on a desk, the switch floats at the
   * conversation's top trailing corner, and a press there opens the pane on
   * that tab, the switch moving into the pane's head (the owner,
   * 2026-12-12). An agent showing a preview opens it on Preview, and a task
   * stood beside it on Task, each time one is. Each tab keeps its own width
   * beside the conversation, kept per conversation (kept-split.svelte.ts),
   * Preview the widest by default (the owner's pin: "when switching to
   * preview mode it's natural that the sidebar needs to be bigger"); a tab
   * dragged past the conversation takes the whole split.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { type Snippet, untrack } from "svelte";
  import {
    BarGlass,
    BarItem,
    BarSegments,
  } from "#lib/components/ui/bar-glass/index.js";
  import {
    IconFileCode,
    IconFiles,
    IconLayersMinimal,
    IconListCheck,
    IconMonitor,
  } from "#lib/icons.js";
  import { moveInto } from "#lib/platform/move-node.js";
  import type PreviewPaneView from "../preview/PreviewPane.svelte";
  import { previewPaneModule } from "../preview/preview-pane-module";
  import SessionSide from "../session-side/SessionSide.svelte";
  import { followSide, sideData } from "../session-side/side-data.svelte";
  import {
    type KeptPane,
    keepPane,
    keptPane,
    SIDE_TABS,
    SIDE_WIDTHS,
    type SideTab,
    sideKeepOf,
    sideToggles,
  } from "../session-side/side-state.svelte";
  import { SwitchHome } from "../session-side/switch-home.svelte";
  import { closePreview, previewsStore } from "../stores/previews.svelte";
  import { besideAsked, putAway } from "../tasks/beside.svelte";
  import { type SideExpand, setSideExpand } from "./expand";
  import SideSheet from "./SideSheet.svelte";
  import Split from "./Split.svelte";

  let {
    viewId,
    visible,
    active,
    phone,
    taskOpen = false,
    task,
    share = $bindable(0),
    children,
  }: {
    /** The conversation: what its pane shows, and the key its widths and its state are kept under. */
    viewId: string;
    /**
     * The conversation is its group's active tab. A phone's sheet is laid
     * over the whole screen, outside the pane, so only the active tab's
     * stands there; a neighbour the swipe strip keeps shown has none.
     */
    active: boolean;
    visible: boolean;
    /**
     * The pane is a sheet, not a split (layoutPolicy.sideDrawer): a phone,
     * or a pane under the phone breakpoint (640px); a desk and an iPad's
     * regular width split a pane 640px or wider. `null` until the pane is
     * measured: neither the split nor a sheet opens before it is known
     * which one the pane asks for.
     */
    phone: boolean | null;
    /** A task stands beside the conversation (tasks/beside.svelte.ts). */
    taskOpen?: boolean;
    /** The task's card, handed the switch's slot, and whether it stands in the sheet. */
    task?: Snippet<[Snippet, boolean]>;
    /** The pane's share of the width, in percent: 0 while closed or a sheet. */
    share?: number;
    /** The transcript's side. */
    children: Snippet;
  } = $props();

  let root = $state<HTMLDivElement>();
  /**
   * The pane itself, built once: it moves between the split's side and
   * the sheet as the conversation's pane crosses the line (`phone`), never
   * built again, so a preview's page is never loaded again for it (the
   * owner's trace of 2026-12-06: four reloads of the stage in eleven
   * seconds of opening and closing DevTools).
   */
  let surfaceHost = $state<HTMLDivElement>();
  /** Where the pane stands while neither the split's side nor the sheet holds it: unseen, its pages kept. */
  let surfaceHold = $state<HTMLDivElement>();
  /**
   * The split's Expand, given to the pane's cards: they are built here,
   * outside the split, so the split's own context never reaches their heads
   * (Expand) or the drag they are told of. Nothing to expand until the
   * split is made, and none in the sheet.
   */
  let splitExpand = $state<SideExpand>();
  setSideExpand({
    get available() {
      return splitExpand?.available ?? false;
    },
    get expanded() {
      return splitExpand?.expanded ?? false;
    },
    get backLabel() {
      return splitExpand?.backLabel ?? "";
    },
    get resizing() {
      return splitExpand?.resizing ?? false;
    },
    toggle: () => splitExpand?.toggle(),
    collapse: () => splitExpand?.collapse() ?? false,
  });

  /**
   * A place the pane stands in (the split's side, the sheet), while it is
   * the place the conversation asks for (`sheet`: the sheet under the line,
   * the split's side over it): it takes the pane, and gives it back to the
   * hold as it goes or stops being that place.
   */
  const holdsSurface = (sheet: boolean) => (place: HTMLElement) => {
    const host = surfaceHost;
    if (!host || (phone === true) !== sheet) {
      return;
    }
    moveInto(place, host);
    return () => {
      if (host.parentElement === place && surfaceHold) {
        moveInto(surfaceHold, host);
      }
    };
  };
  /** The preview on show, for Escape (its Comment mode and card). */
  let previewPane = $state<ReturnType<typeof PreviewPaneView>>();

  // --- what the pane holds ---------------------------------------------------

  const data = sideData(() => viewId);
  $effect(() => {
    followSide(viewId);
  });
  const taskShown = $derived(taskOpen && !!task);
  /** The tabs with something in them, in the switch's order. */
  const tabs = $derived<SideTab[]>(
    SIDE_TABS.filter((tab) => {
      switch (tab) {
        case "preview":
          return data.preview;
        case "changes":
          return data.hasChanges;
        case "files":
          return data.hasFiles;
        case "task":
          return taskShown;
        default:
          return tab satisfies never;
      }
    })
  );
  const kept = $derived(keptPane(viewId));
  /**
   * The tab on show: the one last chosen while it has something in it, else
   * the first that has. Put away, or with nothing to show, it stays the one
   * chosen, which the pane draws while it closes: a preview closed with its
   * pane slides out with its page.
   */
  const shown = $derived<SideTab>(
    kept && (tabs.includes(kept.tab) || kept.away)
      ? kept.tab
      : (tabs[0] ?? kept?.tab ?? "preview")
  );
  /** The pane is open, wherever it stands: something to show, and not put away. */
  const open = $derived(tabs.length > 0 && kept?.away !== true);

  /** The tab the pane stood open on as of the last update; null while it was away. */
  let stoodOn: SideTab | null = null;

  /** Opens the pane on `tab`, as the person or an agent asked: on Preview, with the tab it takes over from. */
  function openOn(tab: SideTab): void {
    let from: KeptPane["from"];
    if (tab === "preview" && stoodOn !== null) {
      from = stoodOn === "preview" ? kept?.from : stoodOn;
    }
    keepPane(viewId, { tab, from });
    sheetAsked = true;
  }

  // An agent showing a preview brings it to the front; so does a task stood
  // beside it, each time one is.
  let previewAsks = untrack(() => previewsStore.previewRequests[viewId] ?? 0);
  $effect(() => {
    const now = previewsStore.previewRequests[viewId] ?? 0;
    if (now !== previewAsks) {
      previewAsks = now;
      untrack(() => openOn("preview"));
    }
  });
  let previewWas = untrack(() => data.preview);
  $effect(() => {
    const now = data.preview;
    if (now && !previewWas) {
      untrack(() => openOn("preview"));
    }
    previewWas = now;
  });
  let besideWas = untrack(() => besideAsked(viewId));
  $effect(() => {
    const now = besideAsked(viewId);
    if (now !== besideWas) {
      besideWas = now;
      untrack(() => openOn("task"));
    }
  });

  /** The split stands open beside the transcript: open, and the conversation is not taking a sheet. */
  const desktopOpen = $derived(open && phone !== true);

  /**
   * A sheet covers the conversation, so it rises only when asked for (the
   * phone's invariant: the page opens on the conversation, and nothing
   * stands over it uninvited): the bar's item, a preview shown or a task
   * stood beside, in this page's life.
   */
  let sheetAsked = $state(
    untrack(
      () =>
        (previewsStore.previewRequests[viewId] ?? 0) + besideAsked(viewId) > 0
    )
  );
  // Put away, it waits for the next ask.
  $effect(() => {
    if (!open) {
      sheetAsked = false;
    }
  });
  const sheetWanted = $derived(tabs.length > 0 && sheetAsked);
  /**
   * The sheet stays mounted while its conversation's tab is off screen,
   * closed (SideSheet), so its preview keeps its page as a desk's split
   * does; only the sheet of the tab in front is open. Put away while it
   * stands in front, it slides down and goes once it has (`standing` until
   * SideSheet's `onclosed`); put away off screen, it goes at once.
   */
  const sheetOpen = $derived(sheetWanted && visible && active);
  let standing = $state(untrack(() => sheetOpen));
  $effect(() => {
    if (sheetOpen) {
      standing = true;
    } else if (!(visible && active)) {
      standing = false;
    }
  });
  const sheetMounted = $derived(sheetWanted || (standing && visible && active));

  /** A place stands to hold the pane: the split's side on a desk's wide pane, the sheet as it stands on a narrow one. */
  const placed = $derived(phone === true ? sheetMounted : phone === false);
  /** The pane stood in a place while it held something: kept built as the conversation crosses the line. */
  let stood = $state(false);
  $effect(() => {
    if (placed && tabs.length > 0) {
      stood = true;
    } else if (tabs.length === 0) {
      stood = false;
    }
  });
  const surfaceBuilt = $derived(placed || (stood && tabs.length > 0));
  // Read by the next ask, so after everything above that may be one: an ask
  // in this update finds the tab it takes over from.
  $effect(() => {
    stoodOn = (phone === true ? sheetOpen : desktopOpen) ? shown : null;
  });

  /**
   * Puts the pane away, or opens it: the bar's toggle, the sheet's Close. On
   * the tab it was left on, whatever stands in for it: pressed before what
   * that tab holds has been read, the one standing in was kept in its place.
   */
  function toggle(): void {
    const tab = kept?.tab ?? shown;
    const from = kept?.from;
    if (phone === true && sheetOpen) {
      sheetAsked = false;
      return;
    }
    keepPane(viewId, desktopOpen ? { tab, from, away: true } : { tab, from });
    if (phone === true) {
      sheetAsked = true;
    }
  }

  /**
   * The preview's Close (the owner, 2026-12-17). Come to from Library, the
   * pane goes back to Library as it was left, the preview staying a press
   * away. Else in a sheet it puts the sheet away. Beside the conversation
   * the preview closes: back to the tab it took the pane over from while
   * that has something, else the pane goes with it, as its toggle puts it.
   */
  function closeFromPreview(): void {
    const from = kept?.from;
    const back = from && tabs.includes(from) ? from : undefined;
    if (back === "files") {
      openOn(back);
      return;
    }
    if (phone === true) {
      toggle();
      return;
    }
    keepPane(viewId, back ? { tab: back } : { tab: "preview", away: true });
    closePreview(viewId);
  }
  // The shell's toggle for this conversation, while its pane has anything.
  $effect(() => {
    if (tabs.length === 0) {
      return;
    }
    const id = viewId;
    sideToggles.set(id, {
      open: phone === true ? sheetOpen : desktopOpen,
      sheet: phone === true,
      toggle,
    });
    return () => {
      sideToggles.delete(id);
    };
  });

  /** A tab stopped on a render error, its card's Close pressed: what it held goes, else the pane is put away. */
  function closeFailed(tab: SideTab): void {
    if (tab === "preview") {
      closePreview(viewId);
    } else if (tab === "task") {
      putAway(viewId);
    } else {
      toggle();
    }
  }

  // --- the switch -------------------------------------------------------------

  const home = new SwitchHome();
  const GLYPH: Record<SideTab, typeof IconMonitor> = {
    preview: IconMonitor,
    changes: IconFileCode,
    files: IconFiles,
    task: IconListCheck,
  };
  const NAME: Record<SideTab, string> = {
    preview: words.preview,
    changes: words.changes,
    files: words.library,
    task: words.task,
  };
  /** Where the switch stands now: the tab on show's head while the pane is open, the corner while it is away on a desk. */
  const holder = $derived.by((): SideTab | "corner" | null => {
    if (phone === true ? sheetOpen : desktopOpen) {
      return shown;
    }
    return phone === false && tabs.length > 0 ? "corner" : null;
  });
</script>

<!-- A slot the one switch is moved into while it is the switch's place. -->
{#snippet slot(at: SideTab | "corner")}
  <div
    class="flex"
    data-slot="switch-slot"
    {@attach home.holds(holder === at, at)}
  ></div>
{/snippet}

{#snippet previewTab(switcher: Snippet, sheet: boolean)}
  {@const PreviewPane = (await previewPaneModule()).default}
  <PreviewPane
    instanceId={viewId}
    onclose={closeFromPreview}
    onScreen={sheet ? visible && active : visible}
    {sheet}
    {switcher}
    switcherAt="end"
    bind:this={previewPane}
  />
{/snippet}

{#snippet beside()}
  <div class="contents" {@attach holdsSurface(false)}></div>
{/snippet}

{#snippet main()}
  <!-- The pane's own row, as the split's pane lays it out, for the corner
       the put-away switch stands in. -->
  <div class="relative flex min-h-0 min-w-0 flex-1">
    {@render children()}
    {#if phone === false}
      <!-- Put away, the switch floats at the conversation's top trailing
         corner: a press opens the pane on that tab. -->
      <div
        class="pointer-events-none absolute end-items top-items z-3 [&>*]:pointer-events-auto"
      >
        {@render slot("corner")}
      </div>
    {:else if phone === true && tabs.length > 0}
      <!-- On a phone the pane's toggle floats in the same corner, one item
           in the kit's glass, so the phone's top bar keeps its room for the
           tabs (the owner, 2026-12-17), the sidebar's toggle mirroring it
           at the leading corner (RailFloat); the transcript clears both at
           rest (PaneLeaf `--head-room`). A sheet in a desk's narrow pane keeps the bar's
           toggle (Shell), so it stands only under the shell's desk line. -->
      <div
        class="pointer-events-none absolute end-items top-items z-3 @desk/shell:hidden [&>*]:pointer-events-auto"
        data-slot="side-toggle"
      >
        <BarGlass>
          <BarItem
            expanded={sheetOpen}
            icon={IconLayersMinimal}
            label={sheetOpen ? words.hide : words.show}
            onclick={toggle}
          />
        </BarGlass>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet sheets()}
  {#if sheetMounted && phone}
    <SideSheet
      away={!(visible && active)}
      content={root}
      instanceId={viewId}
      onclosed={() => {
        standing = false;
      }}
      onkeyescape={(event) => previewPane?.parentEscape(event)}
      open={sheetOpen}
    >
      <div class="contents" {@attach holdsSurface(true)}></div>
    </SideSheet>
  {/if}
{/snippet}

<!-- The pane, built once (`surfaceHost`), held here until the split's side
     or the sheet takes it; the switch waits here while no slot holds it. -->
<div bind:this={surfaceHold} hidden>
  <div bind:this={surfaceHost} class="contents">
    {#if surfaceBuilt}
      <SessionSide
        {closeFailed}
        {data}
        onclose={phone === true ? toggle : undefined}
        onpicked={() => openOn("preview")}
        preview={previewTab}
        sheet={phone === true}
        {shown}
        {slot}
        {task}
        {viewId}
      />
    {/if}
  </div>
  <div bind:this={home.parking}>
    <div bind:this={home.box} class="flex" data-slot="side-switch">
      <BarSegments
        label={words.label}
        onValueChange={(next) => {
          const tab = tabs.find((one) => one === next);
          if (tab) {
            openOn(tab);
          }
        }}
        segments={tabs.map((tab) => ({
          value: tab,
          label: NAME[tab],
          icon: GLYPH[tab],
        }))}
        value={holder === "corner" ? null : shown}
      />
    </div>
  </div>
</div>

<Split
  {active}
  after={sheets}
  backLabel={words.backToConversation}
  defaultWidth={SIDE_WIDTHS[shown]}
  drawerFirst={phone !== false}
  flush
  keep={sideKeepOf(viewId, shown)}
  landKey="preview:{viewId}"
  {main}
  onescape={(event) => previewPane?.parentEscape(event)}
  open={desktopOpen}
  side={beside}
  {visible}
  bind:expand={splitExpand}
  bind:root
  bind:share
/>
