<script lang="ts" module>
  import { seedSidebar } from "./sidebar-fixture.js";

  // The fleet the sidebar reads (sidebar-fixture.ts), as the sidebar's own
  // states file seeds it: four projects, three machines with one away, a
  // session in every state the rail draws.
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The kit's Sheet in a frame of its own (its states file's, RailSheet),
   * as the app opens it: the phone's sidebar, from the left over its scrim (Shell), the
   * real Sidebar in it over a fleet shaped like the product's. Drawn in
   * place, out of the top layer (`data-layer-frame`), in a box that holds it
   * (`contain: layout`, so its fixed surface and scrim stand in the frame)
   * a phone wide. Its brand row names it, so no header row stands. It stays
   * open: a press outside or Esc leaves it.
   */
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import Sidebar from "./Sidebar.svelte";
  import { openInFront } from "./sidebar-fixture.js";

  let {
    height,
  }: {
    /** The frame's height, px. */
    height: number;
  } = $props();

  openInFront();
</script>

<div
  data-layer-frame
  class="relative h-(--frame-h) w-phone max-w-full overflow-clip fold-flat contain-layout"
  style:--frame-h={`${height}px`}
>
  <Sheet.Root open>
    <Sheet.Content
      class="w-rail-sheet"
      escapeKeydownBehavior="ignore"
      interactOutsideBehavior="ignore"
      onOpenAutoFocus={(event) => event.preventDefault()}
      side="left"
      title="Navigation"
      titleHidden
      trapFocus={false}
    >
      <Sidebar narrow sheet />
    </Sheet.Content>
  </Sheet.Root>
</div>
