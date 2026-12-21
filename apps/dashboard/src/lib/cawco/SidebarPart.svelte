<script lang="ts">
  /**
   * One part of the sidebar: every slot of it (its places, Recent,
   * Projects, Machines) stands in one, a section of the rail: it pads
   * nothing, its rows stand on the rail's inset, so the parts share one
   * left edge and one rhythm. A part with a name heads
   * itself with it (SidebarHead), never a row of the tree under it, its
   * controls (`actions`) at the head's end; a part that folds
   * (`ontoggle`) is folded from its name, and folded holds nothing. How it
   * ends (`data-ends`: on its rows, on a folded heading of its list, or on
   * its own name, folded) sets the room under it in the rail (design.css
   * `rail-parts`).
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import SidebarHead from "./SidebarHead.svelte";

  let {
    ref = $bindable(null),
    label,
    open = true,
    endsOnHead = false,
    ontoggle,
    note,
    actions,
    children,
    ...rest
  }: {
    /** Its box (the rail's regroup reads Recent's). */
    ref?: HTMLElement | null;
    /** Its name, heading it; none for a part that needs none (the places). */
    label?: string;
    /** Its rows are out. */
    open?: boolean;
    /** The last row of its list is a heading, folded: no row stands under it. */
    endsOnHead?: boolean;
    /** Folds or unfolds it from its name. */
    ontoggle?: () => void;
    /** A fact about it, at the header's end ("2 online"). */
    note?: string;
    /** Its own controls, at the header's end (a grouping, a filter). */
    actions?: Snippet;
    children: Snippet;
  } & Omit<HTMLAttributes<HTMLElement>, "children"> = $props();

  const ends = $derived.by(() => {
    if (!open) {
      return "folded";
    }
    return endsOnHead ? "head" : "rows";
  });
</script>

<Sidebar.Group aria-label={label} data-ends={ends} {...rest} bind:ref>
  {#if label}
    <SidebarHead {actions} {label} {note} {ontoggle} {open} />
  {/if}
  {#if open}
    {@render children()}
  {/if}
</Sidebar.Group>
