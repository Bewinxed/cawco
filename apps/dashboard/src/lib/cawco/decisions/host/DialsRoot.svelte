<!--
  An HTML page's dials, drawn in a shadow root of their own (dials.ts,
  house-root.svelte.ts): each panel the page's script called for, in the page's own
  dock, else in a column at the page's bottom-right. The kit's selects,
  menus and tips open where they open, inside the same root (ui/top-layer),
  so none of them lands on the page.
-->
<script lang="ts" module>
  import type { DialValues } from "../../graph/dials";

  /** A panel the page's script called for: its name, its config, and what hears each turn's values. */
  export interface Panel {
    config: Record<string, unknown>;
    name: string;
    onvalues: (values: DialValues) => void;
  }

  /** The page's panels, in the order its script called for them. */
  class Shown {
    /** The page has a dock of its own (`[data-cawco-dials]`): the panels stand in its flow. */
    docked = $state(false);
    list = $state.raw<Panel[]>([]);
  }
  export const shown = new Shown();
</script>

<script lang="ts">
  import Dials from "./Dials.svelte";
</script>

<!-- Undocked, a box over the page inset by 16px that takes no pointer, the
     column at its bottom-right: the room's width at most, scrolling inside
     the box past the window's height. -->
<div
  class={[
    "type-body",
    !shown.docked &&
      "pointer-events-none fixed inset-inset flex flex-col items-end justify-end",
  ]}
>
  <div
    class={[
      "flex flex-col gap-items",
      !shown.docked &&
        "pointer-events-auto max-h-full w-100 max-w-full min-h-0 overflow-y-auto fold-room-0",
    ]}
    data-slot="dials-column"
  >
    {#each shown.list as panel (panel)}
      <Dials
        onvalues={panel.onvalues}
        props={{ name: panel.name, config: panel.config }}
      />
    {/each}
  </div>
</div>
