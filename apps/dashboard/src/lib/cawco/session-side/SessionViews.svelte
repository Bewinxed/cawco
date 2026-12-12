<script lang="ts">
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
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import FilesHere from "../files/FilesHere.svelte";
  import SideSurface from "../side/SideSurface.svelte";
  import PaneGrid from "../workspace/PaneGrid.svelte";
  import type { LeafNode } from "../workspace/tree";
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

  const NAMES: Record<SessionView, string> = {
    made: words.made,
    plan: words.plan,
    delegates: words.delegates,
  };
</script>

{#snippet viewOf(view: SessionView)}
  {#if view === "made"}
    <FilesHere close={() => undefined} {instanceId} picked={onpicked} />
  {:else if view === "plan"}
    {#if data.plan}
      <PlanView plan={data.plan} />
    {/if}
  {:else}
    <DelegatesView delegates={data.delegates} />
  {/if}
{/snippet}

{#snippet groupOf(leaf: LeafNode)}
  <ViewGroup {leaf} names={NAMES} {tree} view={viewOf} />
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
  >
    <Resizable.PaneGroup
      direction="vertical"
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
          minSize={20}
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
          minSize={15}
        >
          <ViewGroup
            leaf={{ pinned: "delegates" }}
            names={NAMES}
            {tree}
            view={viewOf}
          />
        </Resizable.Pane>
      {/if}
    </Resizable.PaneGroup>
  </div>
</SideSurface>
