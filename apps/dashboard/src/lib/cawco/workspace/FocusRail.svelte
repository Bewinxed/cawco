<script lang="ts">
  /**
   * The mark of the group the keyboard belongs to: a hairline rail down its
   * leading edge, and nothing at all on the others. Graphite, never the
   * accent: the one loud colour in this product means a session is asking
   * for something, and "you are typing here" must not compete with it. The
   * group draws it over its pane (PaneLeaf) and the shell's bar over the
   * group's column of tabs (Shell), one line down both, so its ink is opaque
   * and mixed on the pane's ground (theme.css `--color-focus-rail`): see-through, it stood
   * darker over the chosen tab's line than over the pane under it, and read
   * as a line that steps aside where the two meet. It is told on the mark
   * itself: told on the group, every focus change invalidated the group's
   * whole subtree, both panes and their composer.
   */
  import { PANE_LEVEL } from "#lib/components/ui/ladder-root/pane-level.js";

  let { shown }: { shown: boolean } = $props();
</script>

<span
  aria-hidden="true"
  class="{PANE_LEVEL} bg-focus-rail pointer-events-none absolute inset-y-0 start-0 z-2 w-1 opacity-0 data-shown:opacity-100 motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
  data-shown={shown || undefined}
  data-slot="focus-rail"
></span>
