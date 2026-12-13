<script lang="ts">
  /**
   * A group of the Session tab's views (views-tree.svelte.ts), as the
   * workspace's groups are drawn: its head names the view in front, a
   * switch between them where the group holds more than one, and the view
   * under it in a scroller of its own. A view is moved by its head: dragged
   * onto another group's edge it splits that group there, into its middle
   * it joins that group (dnd.svelte.ts `treeDropTarget`, the drop's box
   * drawn as the workspace draws it, DropPreview). The pinned group
   * (Delegates) has no drag and takes no drop: it stays at the end.
   */
  import type { Snippet } from "svelte";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import DropPreview from "../workspace/DropPreview.svelte";
  import { dragTab, treeDropTarget } from "../workspace/dnd.svelte";
  import type { LeafNode } from "../workspace/tree";
  import {
    type SessionView,
    type TreeView,
    VIEW_DRAG,
    type ViewsTree,
  } from "./views-tree.svelte";

  let {
    leaf,
    tree,
    names,
    view,
    trail,
    underHead = false,
    onnatural,
    fills = false,
  }: {
    /** The group; null for the pinned group, which holds `pinned` alone. */
    leaf: LeafNode | { pinned: SessionView };
    tree: ViewsTree;
    /** Each view's name, as its head says it. */
    names: Record<SessionView, string>;
    /**
     * A view's body, and where a view that fills its room (`fills`) says the
     * height it would stand at whole, in px.
     */
    view: Snippet<[SessionView, (px: number) => void]>;
    /** What stands on a view's head after its name (the plan's progress). */
    trail?: Snippet<[SessionView]>;
    /**
     * Its head stands on the card's floating head's line, under its
     * controls at the card's end (the switch, Expand): it keeps their room
     * clear at its end (SideSurface `--side-trail`), so what trails its name
     * (the plan's progress) ends a step short of where they start.
     */
    underHead?: boolean;
    /**
     * The height the view's head and content stand at whole, in px, as it
     * changes: what the tab gives it where its room follows its content
     * (SessionViews). Measured only where it is given.
     */
    onnatural?: (px: number) => void;
    /**
     * The view fills its room and scrolls inside it (Files): it says itself
     * the height it would stand at whole (`view`'s second argument), and
     * the group adds its head and its body's room.
     */
    fills?: boolean;
  } = $props();
  let body = $state<HTMLElement>();
  /** A filling view's whole height, with the group's head and its body's room round it. */
  const wantWhole = (px: number) => {
    const head = body?.previousElementSibling;
    const pad = body ? getComputedStyle(body) : null;
    onnatural?.(
      px +
        (head instanceof HTMLElement ? head.offsetHeight : 0) +
        (pad
          ? Number.parseFloat(pad.paddingTop) +
            Number.parseFloat(pad.paddingBottom)
          : 0)
    );
  };
  /** The head's and the body's own room round the content, as laid out. */
  const naturalOf = (content: HTMLElement): number => {
    const holder = content.parentElement;
    const head = holder?.previousElementSibling;
    const pad = holder ? getComputedStyle(holder) : null;
    return (
      content.offsetHeight +
      (head instanceof HTMLElement ? head.offsetHeight : 0) +
      (pad
        ? Number.parseFloat(pad.paddingTop) +
          Number.parseFloat(pad.paddingBottom)
        : 0)
    );
  };
  /** The content's height read in frames, handed on as the view's whole height (`naturalOf`). */
  const measureNatural = frameSize(
    (content: HTMLElement) => naturalOf(content),
    (px: number) => onnatural?.(px)
  );

  const pinned = $derived("pinned" in leaf ? leaf.pinned : null);
  const group = $derived("pinned" in leaf ? null : leaf);
  const shown = $derived<SessionView>(
    pinned ?? ((group?.active ?? group?.tabs[0] ?? "made") as TreeView)
  );
  const tabs = $derived((group?.tabs ?? []) as TreeView[]);
</script>

<section
  aria-label={names[shown]}
  class="relative flex size-full min-h-0 flex-col"
  data-pinned={pinned ? "" : undefined}
  data-slot="view-group"
  data-view={shown}
  {@attach (node) => {
    if (!group) {
      return;
    }
    const target = treeDropTarget(node, { leafId: group.id, tree: tree.drops });
    return () => target.destroy?.();
  }}
>
  <header
    class={[
      "flex h-control-lg flex-none items-center gap-space-2 px-space-3",
      underHead && "pe-side-trail",
      group && "cursor-grab active:cursor-grabbing",
    ]}
    data-slot="view-head"
    {@attach (node) => {
      if (!group) {
        return;
      }
      const drag = dragTab(node, {
        kind: VIEW_DRAG,
        tab: shown,
        from: group.id,
      });
      return () => drag.destroy?.();
    }}
  >
    {#if group && tabs.length > 1}
      <Tabs
        onValueChange={(next) => {
          const picked = tabs.find((one) => one === next);
          if (picked) {
            tree.show(group.id, picked);
          }
        }}
        size="compact"
        value={shown}
      >
        <TabsList aria-label={names[shown]}>
          {#each tabs as each (each)}
            <TabItem label={names[each]} value={each} />
          {/each}
        </TabsList>
      </Tabs>
    {:else}
      <h3 class="m-0 min-w-0 flex-none truncate type-label font-medium text-tx">
        {names[shown]}
      </h3>
    {/if}
    {@render trail?.(shown)}
  </header>
  <div
    bind:this={body}
    class="flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain px-space-3 pb-space-3"
    data-slot="view-body"
  >
    {#if onnatural && !fills}
      <!-- The content at its own height, measured for the tab's fit. -->
      <div class="flex-none" {@attach measureNatural}>
        {@render view(shown, wantWhole)}
      </div>
    {:else}
      {@render view(shown, wantWhole)}
    {/if}
  </div>
  {#if group}
    <DropPreview leafId={group.id} />
  {/if}
</section>
