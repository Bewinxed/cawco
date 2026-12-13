<script lang="ts">
  import { planWords } from "@cawco/core/words/plan";
  /**
   * The pane's Session tab: what the session has besides its conversation
   * and its changes, each its own view in a paneforge pane the person
   * arranges (the owner, 2026-12-12: "each item inside here must be a
   * paneforge subpane so the user can rearrange if they want"). What it
   * made stands on top and its plan under it, on the workspace's own tree
   * and grid (views-tree.svelte.ts, PaneGrid): resized by their dividers,
   * split and joined by a view's head dragged onto another. Its delegates
   * are pinned at the end (the owner: "delegates should be pinned to end
   * too"), resizing against what stands above them. A view with nothing in
   * it is not drawn; the arrangement keeps its place.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { Progress } from "#lib/components/ui/progress/index.js";
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import FilesHere from "../files/FilesHere.svelte";
  import { planProgress } from "../plan";
  import SideSurface from "../side/SideSurface.svelte";
  import PaneGrid from "../workspace/PaneGrid.svelte";
  import type { LeafNode, PaneNode } from "../workspace/tree";
  import DelegatesView from "./DelegatesView.svelte";
  import PlanView from "./PlanView.svelte";
  import type { SideData } from "./side-data.svelte";
  import ViewGroup from "./ViewGroup.svelte";
  import { type SessionView, ViewsTree } from "./views-tree.svelte";

  let {
    instanceId,
    data,
    switcher,
    sheet = false,
    onclose,
    onpicked,
  }: {
    instanceId: string;
    data: SideData;
    /** The pane's switch's slot, at the head's end. */
    switcher: Snippet;
    sheet?: boolean;
    /** Puts the pane away: the sheet's Close; none beside the page. */
    onclose?: () => void;
    /** An artifact chosen in Made has been shown: the pane turns to Preview. */
    onpicked: () => void;
  } = $props();

  const tree = new ViewsTree((view) =>
    view === "made" ? (data.made ?? 0) > 0 : data.planShows
  );
  const delegates = $derived(data.delegates.length > 0);
  const progress = $derived(data.plan ? planProgress(data.plan) : null);

  /** The group at the views' top end: of a row its last, of a column its first, down to a group. */
  const topEnd = (node: PaneNode | undefined): string | null => {
    if (!node) {
      return null;
    }
    return node.t === "l"
      ? node.id
      : topEnd(node.dir === "h" ? node.kids.at(-1) : node.kids[0]);
  };
  /**
   * The group whose head stands under the card's floating head, beside its
   * switch, beside the page; on the sheet the views start under the head.
   */
  const underHead = $derived(sheet ? null : topEnd(tree.shown ?? undefined));

  /*
   * The room each view takes until the person arranges the tab: Files, the
   * view the tab stands first, takes the height of what it holds first
   * (the owner's pins, 2026-12-12: Files "so small it's useless", and
   * 2026-12-13: the regions scrolled with room to spare), Plan and
   * Delegates no less than their floors; what is left goes to Plan and
   * Delegates up to the height of what they hold, past which they scroll,
   * and any room still over to Files. Drawn once their heights are read.
   */
  let room = $state(0);
  const naturals = $state<{ files: number; plan: number; delegates: number }>({
    files: 0,
    plan: 0,
    delegates: 0,
  });
  const noteFiles = (px: number) => {
    naturals.files = px;
  };
  const notePlan = (px: number) => {
    naturals.plan = px;
  };
  const noteDelegates = (px: number) => {
    naturals.delegates = px;
  };
  /** The narrowest a view stands at, and the tree above Delegates, in percent (the panes' `minSize`s). */
  const FLOOR = 15;
  const TREE_FLOOR = 20;
  $effect(() => {
    const files = (data.made ?? 0) > 0;
    const plan = data.planShows;
    if (!(room > 0 && files && (plan || delegates))) {
      tree.fit = null;
      return;
    }
    if (
      naturals.files === 0 ||
      (plan && naturals.plan === 0) ||
      (delegates && naturals.delegates === 0)
    ) {
      return;
    }
    const floor = (room * FLOOR) / 100;
    const planWant = plan ? Math.max(floor, naturals.plan) : 0;
    const delWant = delegates ? Math.max(floor, naturals.delegates) : 0;
    // Files first, short of the others' floors; then the others, each up
    // to what it holds, the one that holds less giving the other its rest.
    const filesPx = Math.min(
      naturals.files,
      room - (plan ? floor : 0) - (delegates ? floor : 0)
    );
    const left = room - filesPx;
    let planPx = 0;
    let delPx = 0;
    if (planWant + delWant <= left) {
      planPx = planWant;
      delPx = delWant;
    } else if (plan && delegates) {
      planPx = Math.min(planWant, Math.max(left / 2, left - delWant));
      delPx = left - planPx;
    } else {
      planPx = plan ? left : 0;
      delPx = delegates ? left : 0;
    }
    // Held to the panes' own floors (their `minSize`s), so paneforge lays
    // the fit out as given and never clamps it into a share of its own.
    const above = room - delPx;
    const planShare = Math.min(
      100 - FLOOR,
      Math.max(FLOOR, (planPx / above) * 100)
    );
    tree.fit = {
      pin: Math.min(100 - TREE_FLOOR, Math.max(FLOOR, (delPx / room) * 100)),
      files: 100 - planShare,
      plan: planShare,
    };
  });
  /** paneforge's group of the tree and the pinned Delegates. */
  let pinGroup = $state<{
    getLayout: () => number[];
    setLayout: (layout: number[]) => void;
  }>();
  // Fitted shares are laid out as they change; paneforge reads its panes'
  // `defaultSize` only as the group is made.
  $effect(() => {
    const { pin } = tree;
    const group = pinGroup;
    if (!(group && tree.shown && delegates && tree.fitted)) {
      return;
    }
    const now = group.getLayout();
    if (now.length === 2 && Math.abs((now[1] ?? 0) - pin) > 0.5) {
      group.setLayout([100 - pin, pin]);
    }
  });

  /** Where a group alone of its view says its height: Files, or Plan. */
  const naturalOf = (leaf: LeafNode) => {
    if (leaf.tabs.length !== 1) {
      return;
    }
    if (leaf.tabs[0] === "made") {
      return noteFiles;
    }
    return leaf.tabs[0] === "plan" ? notePlan : undefined;
  };

  const NAMES: Record<SessionView, string> = {
    made: words.made,
    plan: words.plan,
    delegates: words.delegates,
  };
</script>

{#snippet viewOf(view: SessionView, want: (px: number) => void)}
  {#if view === "made"}
    <FilesHere
      close={() => undefined}
      {instanceId}
      onwant={want}
      picked={onpicked}
    />
  {:else if view === "plan"}
    {#if data.plan}
      <PlanView plan={data.plan} />
    {/if}
  {:else}
    <DelegatesView delegates={data.delegates} />
  {/if}
{/snippet}

<!-- How far the plan has got, on its head after its name (the owner's
     pin, 2026-12-12: "why wouldn't u put this progress bar in the same line
     as the header?"), a segment a step (the owner's pin, 2026-12-13: "the
     progress bar is continuous despite this being a "stepped" progress?"). -->
{#snippet headTrail(view: SessionView)}
  {#if view === "plan" && progress}
    <Progress
      aria-label={words.plan}
      class="min-w-0 flex-auto"
      max={progress.total}
      segmented
      steps={progress.total}
      value={progress.done}
    />
    <span class="flex-none num type-meta text-tx-2"
      >{planWords.figure(progress.done, progress.total)}</span
    >
  {/if}
{/snippet}

{#snippet groupOf(leaf: LeafNode)}
  <ViewGroup
    {leaf}
    underHead={leaf.id === underHead}
    names={NAMES}
    fills={leaf.tabs.length === 1 && leaf.tabs[0] === "made"}
    onnatural={naturalOf(leaf)}
    trail={headTrail}
    {tree}
    view={viewOf}
  />
{/snippet}

<SideSurface
  label={words.session}
  of="session"
  {onclose}
  placement={sheet ? "sheet" : "beside"}
  recessed={false}
  {switcher}
  switcherAt="end"
>
  <!-- The views run to the card's top under its floating head: the first
       group's name stands on the switch's line (the owner's pin,
       2026-12-12: "THE BAR ABOVE IS FLOATING SO IT DOESN'T NEED TO PUSH
       EVERYTHING DOWN"). -->
  <!-- In the sheet its head leads with Close, where a group's name would
       stand: the views start under the head's room there. -->
  <div
    class={["flex min-h-0 flex-auto flex-col", sheet && "pt-side-room"]}
    data-slot="session-views"
    {@attach frameSize(
      (node: HTMLElement) => node.clientHeight,
      (px) => {
        room = px;
      }
    )}
  >
    <Resizable.PaneGroup
      direction="vertical"
      bind:this={pinGroup}
      onLayoutChange={(sizes) => {
        const [, pin] = sizes;
        if (tree.shown && delegates && pin !== undefined) {
          tree.keepPin(pin);
        }
      }}
    >
      {#if tree.shown}
        <Resizable.Pane
          defaultSize={delegates ? 100 - tree.pin : 100}
          look="grid"
          minSize={TREE_FLOOR}
        >
          <PaneGrid grid={tree.grid} leaf={groupOf} node={tree.shown} />
        </Resizable.Pane>
      {/if}
      {#if tree.shown && delegates}
        <Resizable.Handle look="grid" />
      {/if}
      {#if delegates}
        <Resizable.Pane
          defaultSize={tree.shown ? tree.pin : 100}
          look="grid"
          minSize={FLOOR}
        >
          <ViewGroup
            leaf={{ pinned: "delegates" }}
            names={NAMES}
            underHead={!(sheet || tree.shown)}
            onnatural={noteDelegates}
            {tree}
            view={viewOf}
          />
        </Resizable.Pane>
      {/if}
    </Resizable.PaneGroup>
  </div>
</SideSurface>
