<script lang="ts">
  /**
   * A conversation and the surface beside it (PRD §5.2): the transcript in
   * one side of the resizable split (Split), and on the other, inset on the
   * preview sheet's recipe, what the conversation has to show — its
   * preview, a task (a task or to-do chip pressed in its transcript, or a
   * task's review opening it: tasks/beside.svelte.ts), or both under a
   * switch. On a desk and at an iPad's regular width it is the split. On a
   * phone, or in a pane under the phone breakpoint (layoutPolicy.sideDrawer), the
   * same surface rises as a sheet (SideSheet), the switch in its head while
   * both are open: on a phone over the composer, which it covers while it
   * is up; in the desk's narrow pane standing on it, so the mouse can write
   * while it is up. Either way the conversation stays on screen (DESIGN.md,
   * The Open Page Rule). The plan is not here: its ring is the composer's,
   * so it opens as a layer of the composer over the transcript
   * (plan/PlanPane), never beside it.
   *
   * The split opens when there is something to show and the reader or the
   * agent asked for it: an agent showing a preview opens it on Preview, a
   * task stood beside it on the task, each time one is (`besideAsked`). Each
   * pane closes its own content; with nothing left the split collapses. Its
   * width and expansion are the conversation's own, kept across visits.
   */
  import { sideWords } from "@cawco/core/words/side";
  import { type Snippet, untrack } from "svelte";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { moveInto } from "#lib/platform/move-node.js";
  import type PreviewPaneView from "../preview/PreviewPane.svelte";
  import { previewPaneModule } from "../preview/preview-pane-module";
  import RegionBoundary from "../RegionBoundary.svelte";
  import { closePreview, previewsStore } from "../stores/previews.svelte";
  import { besideAsked, putAway } from "../tasks/beside.svelte";
  import { type SideExpand, setSideExpand } from "./expand";
  import FailedSurface from "./FailedSurface.svelte";
  import { previewSplitKey } from "./kept-split.svelte";
  import SideSheet from "./SideSheet.svelte";
  import Split from "./Split.svelte";

  type Shown = "preview" | "task";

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
    /** The conversation: its preview, and the key its width is kept under. */
    viewId: string;
    /**
     * The conversation is its group's active tab. A phone's sheet is laid
     * over the whole screen, outside the pane, so only the active tab's
     * stands there; a neighbour the swipe strip keeps shown has none.
     */
    active: boolean;
    visible: boolean;
    /**
     * The surface is a sheet, not a split (layoutPolicy.sideDrawer): a phone,
     * or a pane under the phone breakpoint (640px); a desk and an iPad's
     * regular width split a pane 640px or wider. `null` until the pane is measured: neither the
     * split nor a sheet opens before it is known which one the pane asks for.
     */
    phone: boolean | null;
    /** A task stands beside the conversation (tasks/beside.svelte.ts). */
    taskOpen?: boolean;
    /** The task's card, handed the switch while another surface is open too, and whether it stands in the sheet. */
    task?: Snippet<[Snippet | undefined, boolean]>;
    /** The surface's share of the width, in percent: 0 while closed or a sheet. */
    share?: number;
    /** The transcript's side. */
    children: Snippet;
  } = $props();

  let root = $state<HTMLDivElement>();
  /**
   * The surface itself, built once: it moves between the split's side and
   * the sheet as the pane crosses the line (`phone`), never built again. Built
   * in each, a desk window narrowed past the line (DevTools opened beside
   * it) tore the preview down and made it anew, its page with it: a design
   * graph's whole stage page, every module of its component, loaded again
   * at each crossing (the owner's trace of 2026-12-06: four reloads of the
   * stage in eleven seconds of opening and closing DevTools).
   */
  let surfaceHost = $state<HTMLDivElement>();
  /** Where the surface stands while neither the split's side nor the sheet holds it: unseen, its page kept. */
  let surfaceHold = $state<HTMLDivElement>();
  /**
   * The split's Expand, given to the surface: it is built here, outside the
   * split, so the split's own context never reaches its head (Expand) or
   * its pane (the drag it is told of). Nothing to expand until the split
   * is made, and none in the sheet, where the split is closed.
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
   * A place the surface stands in (the split's side, the sheet), while it
   * is the place the pane asks for (`sheet`: the sheet under the line, the
   * split's side over it): it takes the surface, and gives it back to the
   * hold as it goes or stops being that place. The split keeps its side
   * built under the line too, so standing alone would not say which holds
   * it.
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
  /** The preview on show, for the sheet's Escape (its Comment mode and card). */
  let previewPane = $state<ReturnType<typeof PreviewPaneView>>();

  // --- what the surface holds --------------------------------------------------

  const previewOpen = $derived(
    previewsStore.previews[viewId]?.state === "open"
  );
  const taskShown = $derived(taskOpen && !!task);
  const open = $derived(previewOpen || taskShown);
  /** What is open, in the switch's order. */
  const opened = $derived<Shown[]>([
    ...(previewOpen ? (["preview"] as const) : []),
    ...(taskShown ? (["task"] as const) : []),
  ]);
  let tab = $state<Shown>("preview");
  /**
   * The one on show: the one chosen while it is open, else the newest there
   * is. With nothing open it stays the one chosen, which the surface draws
   * while it closes: put away, it goes with what it held still in it. A
   * task's card stays drawn as the split slides shut and the sheet slides
   * down (SessionPane hands `task` the task just put away until then); a
   * preview stays in the sheet, as it did before the sheet held a task.
   */
  const shown = $derived<Shown>(
    opened.includes(tab) ? tab : (opened.at(-1) ?? tab)
  );
  // An agent showing a preview brings it to the front; so does a task card.
  let previewWas = untrack(() => previewOpen);
  $effect(() => {
    const now = previewOpen;
    if (now && !previewWas) {
      tab = "preview";
    }
    previewWas = now;
  });
  let taskWas = untrack(() => taskShown);
  $effect(() => {
    const now = taskShown;
    if (now && !taskWas) {
      tab = "task";
    }
    taskWas = now;
  });
  // A task stood beside it while it is open (another chip, the same one
  // again over the preview) comes to the front too.
  let askedWas = untrack(() => besideAsked(viewId));
  $effect(() => {
    const now = besideAsked(viewId);
    if (now !== askedWas) {
      tab = "task";
    }
    askedWas = now;
  });

  /**
   * The surface beside the transcript, on screen or not: a pane that splits,
   * or one not measured yet (the server's paint), where the split stands open
   * and its surface stands away by the pane's width alone where the pane will
   * take it as the sheet (Split `drawerFirst`), so the first paint is the
   * layout the measured pane keeps.
   */
  const desktopOpen = $derived(open && phone !== true);

  /**
   * A sheet covers the conversation, so it rises only when asked for while
   * the conversation is here (the phone's invariant: the page opens on the
   * conversation, and nothing stands over it uninvited): a show heard after
   * the page's first read of the fleet or a card of it pressed
   * (`previewRequests`, stores/previews.svelte.ts `revealPreview`), a task
   * stood beside (`besideAsked`), in this page's life, an ask made before
   * the pane mounted included (an address followed to the artifact). What
   * was open before the page came stays behind its card in the transcript,
   * which brings it up. The split beside a desk's transcript leaves the
   * conversation in view and opens on what is open.
   */
  const asks = () =>
    (previewsStore.previewRequests[viewId] ?? 0) + besideAsked(viewId);
  let asksHeard = untrack(asks);
  let sheetAsked = $state(untrack(asks) > 0);
  $effect(() => {
    const now = asks();
    if (now !== asksHeard) {
      asksHeard = now;
      sheetAsked = true;
    }
  });
  // Put away, it waits for the next ask.
  $effect(() => {
    if (!open) {
      sheetAsked = false;
    }
  });
  const sheetWanted = $derived(open && sheetAsked);
  /**
   * The sheet stays mounted while its conversation's tab is off screen,
   * closed (SideSheet), so its preview keeps its page as a desk's split
   * does (held while off screen, PreviewPane `onScreen`); only the sheet of
   * the tab in front is open. Put away while it stands in front (its
   * Close, Escape, an agent closing the preview), it slides down and goes
   * once it has: it stood open in front (`standing`) until SideSheet's
   * `onclosed`. Put away while its tab is off screen, nothing of it is
   * drawn and it goes at once.
   *
   * `standing` is set as the sheet opens, before any close, so the render
   * that closes the last of what it holds still reads it and keeps the sheet. Set by an
   * effect as the close was seen, after that render, the `{#if}` below had
   * already taken the sheet away, and a new one mounted closed: never open,
   * its close never landed, so it never went (preview-touch 2).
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

  /** A place stands to hold the surface: the split's side on a desk's wide pane, the sheet as it stands on a narrow one. */
  const placed = $derived(phone === true ? sheetMounted : phone === false);
  /** The surface stood in a place while what it holds is open: kept built as the pane crosses the line, a sheet not yet asked for holding it unseen. */
  let stood = $state(false);
  $effect(() => {
    if (placed && open) {
      stood = true;
    } else if (!open) {
      stood = false;
    }
  });
  /** The surface is built: a place holds it, or it stood in one and what it holds is still open. */
  const surfaceBuilt = $derived(placed || (stood && open));

  const LABEL: Record<Shown, string> = {
    preview: sideWords.preview,
    task: sideWords.task,
  };

  /** What a failed card's head names (FailedSurface): the artifact, or the task's id where no switch says Task. */
  function failedTitle(what: Shown): string | undefined {
    if (what === "task") {
      return;
    }
    const preview = previewsStore.previews[viewId];
    return preview?.artifact?.title ?? preview?.title;
  }
  /** A failed card's Close: what was on show goes, as its own Close puts it away. */
  const closeFailed = (what: Shown) =>
    what === "task" ? putAway(viewId) : closePreview(viewId);
</script>

<!-- The switch, while more than one has something to show. -->
{#snippet switcher()}
  <Tabs
    onValueChange={(next) => {
      const picked = opened.find((one) => one === next);
      if (picked) {
        tab = picked;
      }
    }}
    size="compact"
    value={shown}
  >
    <TabsList aria-label={sideWords.label}>
      {#each opened as each (each)}
        <TabItem label={LABEL[each]} value={each} />
      {/each}
    </TabsList>
  </Tabs>
{/snippet}

{#snippet surface(sheet: boolean)}
  {@const switched = opened.length > 1 ? switcher : undefined}
  {#if shown === "task" && task && (taskShown || !open)}
    {@render task(switched, sheet)}
  {:else if previewOpen || (sheet && !open && shown === "preview")}
    {@const PreviewPane = (await previewPaneModule()).default}
    <PreviewPane
      instanceId={viewId}
      onScreen={sheet ? visible && active : visible}
      {sheet}
      switcher={switched}
      bind:this={previewPane}
    />
  {/if}
{/snippet}

<!-- What stood beside the conversation, stopped on a render error: its
     card's switch, name and Close outlive it, round its face (RegionBoundary,
     FailedSurface), in the split and in the sheet alike. A press on the
     switch builds the other one afresh. -->
{#snippet bounded(sheet: boolean)}
  {@const switched = opened.length > 1 ? switcher : undefined}
  {#key shown}
    <RegionBoundary part={shown}>
      {@render surface(sheet)}
      {#snippet chrome(face)}
        <FailedSurface
          onclose={() => closeFailed(shown)}
          switcher={switched}
          title={failedTitle(shown)}
          what={shown}
        >
          {@render face()}
        </FailedSurface>
      {/snippet}
    </RegionBoundary>
  {/key}
{/snippet}

{#snippet beside()}
  <div class="contents" {@attach holdsSurface(false)}></div>
{/snippet}

{#snippet sheets()}
  {#if sheetMounted && phone}
    <!-- The sheet on the composer, holding what the split would: the
         preview, the task, or both under the switch. Off screen it stays,
         closed, with its page held. -->
    <SideSheet
      content={root}
      instanceId={viewId}
      away={!(visible && active)}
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

<!-- The surface, built once (`surfaceHost`), held here until the split's
     side or the sheet takes it. -->
<div bind:this={surfaceHold} hidden>
  <div bind:this={surfaceHost} class="contents">
    {#if surfaceBuilt}
      {@render bounded(phone === true)}
    {/if}
  </div>
</div>

<Split
  {active}
  after={sheets}
  backLabel="Back to conversation"
  drawerFirst={phone !== false}
  keep={previewSplitKey(viewId)}
  landKey="preview:{viewId}"
  main={children}
  onescape={(event) => previewPane?.parentEscape(event)}
  open={desktopOpen}
  side={beside}
  {visible}
  bind:expand={splitExpand}
  bind:root
  bind:share
/>
