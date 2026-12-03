<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * A conversation group's tab strip on the parts page: the real strip
   * (PaneTabs) over the fleet (fleet.ts), standing on the group's own row
   * over the transcript's ground as the group lays it out (PaneLeaf), light
   * over dark, so a desk gives the strip a desk's room. Four tabs: the conversation in front, working; one the
   * pointer rests on; one waiting on me; and the longest title. The
   * pointer's rest is a real one, sent to the strip as the browser sends
   * it, so its own hover draws.
   */
  import PaneTabs from "#lib/cawco/workspace/PaneTabs.svelte";
  import type { LeafNode } from "#lib/cawco/workspace/workspace.svelte.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { provideHangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { SESSIONS } from "./fleet";
  import SchemePair from "./SchemePair.svelte";

  // The layer a tab's session card hangs in, as the shell provides it.
  const uid = $props.id();
  const layer = provideHangLayer(uid);

  const leaf: LeafNode = {
    id: "parts-tabs",
    t: "l",
    tabs: [SESSIONS.working, SESSIONS.unread, SESSIONS.asking, SESSIONS.long],
    active: SESSIONS.working,
  };

  /** Rests the pointer on the strip's second tab, once it is laid out, as a mouse would. */
  const restOnSecond = (node: HTMLElement) => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const [, tab] = node.querySelectorAll<HTMLElement>(
          '[data-slot="ff-tab"]'
        );
        if (!tab) {
          return;
        }
        const box = tab.getBoundingClientRect();
        const at = {
          bubbles: true,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
          pointerType: "mouse",
        };
        tab.dispatchEvent(new PointerEvent("pointerover", at));
        tab.dispatchEvent(new PointerEvent("pointermove", at));
      });
    });
    return () => cancelAnimationFrame(frame);
  };

  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();
</script>

<SchemePair stacked>
  {#snippet children()}
    <div
      class="@container/leaf level-pane relative flex min-w-0 flex-col bg-(--ground)"
      data-hang-layer={layer.id}
      data-slot="leaf"
      {@attach restOnSecond}
    >
      <PaneTabs {leaf} />
      <!-- The top of the transcript under the strip, on the pane's own ground. -->
      <div aria-hidden="true" class="h-space-8 bg-(--ground)"></div>
    </div>
  {/snippet}
</SchemePair>
