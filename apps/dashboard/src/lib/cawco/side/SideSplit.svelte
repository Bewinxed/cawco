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
   * The pane stays away until the conversation makes an artifact, opens by
   * itself then, and afterwards stands as the person left it (the owner,
   * 2026-12-22: "it should not open at all unless i toggle it on, and its
   * first show-up should be when artifacts are created"): put away by the bar's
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
  import { detach } from "@cawco/core/detach";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { type Snippet, tick, untrack } from "svelte";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconLayersMinimal } from "#lib/icons.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import { moveInto } from "#lib/platform/move-node.js";
  import { track } from "#lib/platform/track.js";
  import type PreviewPaneView from "../preview/PreviewPane.svelte";
  import { previewPaneModule } from "../preview/preview-pane-module";
  import SessionSide from "../session-side/SessionSide.svelte";
  import { followSide, sideData } from "../session-side/side-data.svelte";
  import {
    type KeptPane,
    keepPane,
    keepPaneOpen,
    paneStandOf,
    SIDE_TABS,
    SIDE_WIDTHS,
    type SideTab,
    sideKeepOf,
    sideTabsOf,
    sideToggles,
  } from "../session-side/side-state.svelte";
  import { SwitchHome } from "../session-side/switch-home.svelte";
  import {
    closePreview,
    previewsStore,
    takePaneAsk,
    takePress,
  } from "../stores/previews.svelte";
  import { besideAsked, putAway } from "../tasks/beside.svelte";
  import { type SideExpand, setSideExpand } from "./expand";
  import { pageAnchorOf } from "./page-anchor";
  import SideSheet from "./SideSheet.svelte";
  import SideSwitch from "./SideSwitch.svelte";
  import Split from "./Split.svelte";

  let {
    viewId,
    visible,
    active,
    phone,
    taskOpen = false,
    task,
    pageAway = $bindable(false),
    pageHold = $bindable(0),
    children,
  }: {
    /** The conversation: what its pane shows, and the key its widths and its state are kept under. */
    viewId: string;
    /**
     * The conversation is its group's active tab, in a group the person
     * sees. A phone's sheet is laid over the whole screen, outside the pane,
     * so only that tab's stands there; a neighbour the swipe strip keeps
     * shown has none, nor has the tab of a group the deck stands off.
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
    /** The pane has the whole split: the conversation is out of reach. */
    pageAway?: boolean;
    /** The width the conversation's words keep while the pane has the whole split, in px; 0 beside it. */
    pageHold?: number;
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
  /** The split's own word on the width a name lands at (Split `landing`). */
  let landing = $state<(keep: string, fallback: number) => number | null>();
  /** The width tab `tab` is laid out at beside the conversation, in px; null where it is as wide as the pane: the tab the pane stands at the width of, and every one in the sheet. */
  const widthOf = (tab: SideTab): number | null =>
    phone === false
      ? (landing?.(sideKeepOf(viewId, tab), SIDE_WIDTHS[tab]) ?? null)
      : null;
  /** The preview on show, for Escape (its Comment mode and card). */
  let previewPane = $state<ReturnType<typeof PreviewPaneView>>();

  // --- what the pane holds ---------------------------------------------------

  const data = sideData(() => viewId);
  $effect(() => {
    followSide(viewId);
  });
  const taskShown = $derived(taskOpen && !!task);
  /** The tabs with something in them, in the switch's order. */
  const tabs = $derived<SideTab[]>(sideTabsOf(data, taskShown));
  /** How the pane stands on them (side-state.svelte.ts `paneStandOf`). */
  const stand = $derived(paneStandOf(viewId, tabs, data.hasArtifacts));
  const kept = $derived(stand.kept);
  /** The tab on show. */
  const shown = $derived(stand.shown);
  /** The pane is open, wherever it stands. */
  const open = $derived(stand.open);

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

  /** A press answered by the split is spent: no sheet of a pane made narrow later opens over a card for it (SideSheet). */
  function dropPress(): void {
    if (phone === false) {
      takePress(viewId);
    }
  }
  // An agent showing a preview brings it to the front; so does a task stood
  // beside it, each time one is, before this pane was built too.
  $effect(() => {
    const asked = takePaneAsk(viewId, tabs);
    if (asked) {
      untrack(() => {
        openOn(asked);
        dropPress();
      });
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
      untrack(() => {
        openOn("task");
        dropPress();
      });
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
   * The sheet is built as it first opens, its conversation's tab in front:
   * a preview an agent shows to a conversation off screen builds nothing
   * until the person comes to it. Then it stays mounted while that tab is
   * off screen, closed (SideSheet), so its preview keeps its page as a
   * desk's split does; only the sheet of the tab in front is open. Put away
   * while it stands in front, it slides down and goes once it has
   * (`standing` until SideSheet's `onclosed`); put away off screen, it goes
   * at once. Gone, what it held goes with it (`stood`).
   */
  const sheetOpen = $derived(sheetWanted && visible && active);
  let standing = $state(untrack(() => sheetOpen));
  /** The sheet has opened since it was last asked for. */
  let sheetBuilt = $state(untrack(() => sheetOpen));
  $effect(() => {
    if (sheetOpen) {
      standing = true;
      sheetBuilt = true;
    } else if (!(visible && active)) {
      standing = false;
    }
    if (!sheetWanted) {
      sheetBuilt = false;
    }
  });
  const sheetMounted = $derived(
    (sheetWanted && sheetBuilt) || (standing && visible && active)
  );

  /** A place stands to hold the pane: the split's side on a desk's wide pane, the sheet as it stands on a narrow one. */
  const placed = $derived(phone === true ? sheetMounted : phone === false);
  /**
   * The pane stood in a place while it held something: kept built as the
   * conversation crosses the line. A phone's sheet put away lets it go, a
   * preview's page with it.
   */
  let stood = $state(false);
  $effect(() => {
    if (placed && tabs.length > 0) {
      stood = true;
    } else if (tabs.length === 0 || phone === true) {
      stood = false;
    }
  });
  const surfaceBuilt = $derived(placed || (stood && tabs.length > 0));
  // Read by the next ask, so after everything above that may be one: an ask
  // in this update finds the tab it takes over from.
  $effect(() => {
    stoodOn = (phone === true ? sheetOpen : desktopOpen) ? shown : null;
  });

  // --- the focus, between Library and the artifact it opened -------------------

  /** The Library card last pressed, where the way back puts the focus. */
  let opener: { id: string; byKeyboard: boolean } | null = null;
  /** An artifact was opened from the keyboard: the focus goes on to the preview once it stands in front. */
  let focusPreview = $state(false);
  function pickedInFiles(id: string, byKeyboard: boolean): void {
    opener = { id, byKeyboard };
    focusPreview = byKeyboard;
  }
  $effect(() => {
    if (!(focusPreview && shown === "preview" && previewPane)) {
      return;
    }
    focusPreview = false;
    detach(focusThePreview(), "focus the preview");
  });
  async function focusThePreview(): Promise<void> {
    // The tab is turned in this update: put away until it lands, it takes no focus.
    await tick();
    // The card's tab went, and the focus with it; a person who has moved it on keeps it.
    const { activeElement } = document;
    if (
      shown === "preview" &&
      (activeElement === document.body || surfaceHost?.contains(activeElement))
    ) {
      previewPane?.focus();
    }
  }

  /** The pane back on Library from the artifact opened there, the focus on the card that opened it, else on the list's one Tab stop. */
  async function backToFiles(): Promise<void> {
    openOn("files");
    await tick();
    const cards = [
      ...(surfaceHost?.querySelectorAll<HTMLElement>("[data-files-card]") ??
        []),
    ];
    (
      cards.find((card) => card.dataset.artifact === opener?.id) ??
      cards.find((card) => card.tabIndex === 0)
    )?.focus({ preventScroll: true });
  }

  /** An artifact chosen in Library was refused: back to it from the Preview the press opened, while the pane still stands there. */
  function backFromRefusal(): void {
    if (kept?.tab === "preview" && kept.from === "files" && !kept.away) {
      detach(backToFiles(), "back to Library");
    }
  }

  /**
   * Escape goes back to Library as the preview's Close does, from an artifact
   * opened there with the keyboard while the focus is in its pane: after the
   * page's own Escape, the pane's unwinding and the split's expansion.
   */
  function escapeToFiles(event: KeyboardEvent): void {
    // The sheet hands on its own copy of the key, which names no target.
    const target = event.target ?? document.activeElement;
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      !opener?.byKeyboard ||
      !(visible && active && shown === "preview" && kept?.from === "files") ||
      splitExpand?.expanded ||
      !(target instanceof Element && surfaceHost?.contains(target)) ||
      target.closest(
        "iframe, [data-lone-frame], input, textarea, [contenteditable='true']"
      )
    ) {
      return;
    }
    previewPane?.parentEscape(event);
    if (event.defaultPrevented || previewPane?.holdsEscape()) {
      return;
    }
    event.preventDefault();
    closeFromPreview();
  }

  /** Puts the pane away, or opens it: the bar's toggle, the sheet's Close. */
  function toggle(): void {
    if (phone === true && sheetOpen) {
      sheetAsked = false;
      return;
    }
    keepPaneOpen(viewId, stand, !desktopOpen);
    if (phone === true) {
      sheetAsked = true;
    }
  }

  /**
   * The preview's Close (the owner, 2026-12-17). Come to from Library, the
   * pane goes back to Library as it was left, on the card that opened it,
   * the preview staying a press away. Else in a sheet it puts the sheet away. Beside the conversation
   * the preview closes: back to the tab it took the pane over from while
   * that has something, else the pane goes with it, as its toggle puts it.
   */
  function closeFromPreview(): void {
    const from = kept?.from;
    const back = from && tabs.includes(from) ? from : undefined;
    if (back === "files") {
      detach(backToFiles(), "back to Library");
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
  // A pane not measured yet is a sheet's to the bar: a phone's bar holds no
  // toggle, and a desk's shows it either way.
  $effect(() => {
    if (tabs.length === 0) {
      return;
    }
    const id = viewId;
    sideToggles.set(id, {
      open: phone === true ? sheetOpen : desktopOpen,
      sheet: phone !== false,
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
  /**
   * Where the switch stands now: the tab on show's head while the pane is
   * open, the corner while it is away on a desk. A phone's sheet keeps it
   * in its head while its tab is off screen, unseen with the sheet: a
   * switch between tabs moves nothing of a sheet.
   */
  const holder = $derived.by((): SideTab | "corner" | null => {
    if (phone === true ? sheetMounted : desktopOpen) {
      return shown;
    }
    return phone === false && tabs.length > 0 ? "corner" : null;
  });
  // The switch crosses between the corner and a head as the pane opens or
  // closes: where it stands is read before anything of that is drawn.
  const inCorner = $derived(holder === "corner");
  $effect.pre(() => {
    track(inCorner);
    home.leaves();
  });
  /**
   * The tab in front: the one on show, once the switch has moved to its
   * head. The tab the switch leaves is put away after it, never before: put
   * away with the switch still in it, the focus fell off the switch at each
   * arrow press.
   */
  const front = $derived(
    SIDE_TABS.find((tab) => tab === home.at && holder !== "corner") ?? shown
  );
</script>

<svelte:window onkeydown={escapeToFiles} />

<!-- A slot the one switch is moved into while it is the switch's place. -->
{#snippet slot(at: SideTab | "corner")}
  <div
    class="flex"
    data-slot="switch-slot"
    {@attach home.holds(holder === at, at)}
  ></div>
{/snippet}

{#snippet previewTab(switcher: Snippet, sheet: boolean, came: boolean)}
  <LateModule load={previewPaneModule}>
    {#snippet children({ default: PreviewPane })}
      <PreviewPane
        instanceId={viewId}
        onclose={closeFromPreview}
        onScreen={came && (sheet ? visible && active : visible)}
        {sheet}
        {switcher}
        switcherAt="end"
        bind:this={previewPane}
      />
    {/snippet}
  </LateModule>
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
      onkeyescape={(event) => {
        previewPane?.parentEscape(event);
        escapeToFiles(event);
      }}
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
        onpicked={pickedInFiles}
        onrefused={backFromRefusal}
        open={visible && (phone === true ? sheetOpen : desktopOpen)}
        preview={previewTab}
        sheet={phone === true}
        {front}
        {shown}
        {slot}
        {tabs}
        {task}
        {viewId}
        {widthOf}
      />
    {/if}
  </div>
  <div bind:this={home.parking}>
    <div
      bind:this={home.box}
      class="flex"
      data-opens-artifact={shown === "preview" && holder !== "corner"
        ? undefined
        : previewsStore.previews[viewId]?.artifact?.id}
      data-slot="side-switch"
    >
      <SideSwitch
        onchoose={openOn}
        {tabs}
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
  pageAnchor={phone === false ? pageAnchorOf(viewId) : undefined}
  side={beside}
  {visible}
  bind:expand={splitExpand}
  bind:landing
  bind:root
  bind:pageAway
  bind:pageHold
/>
