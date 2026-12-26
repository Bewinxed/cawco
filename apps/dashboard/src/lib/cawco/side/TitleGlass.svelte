<script lang="ts">
  /**
   * A side card's title in a capsule of the head's glass (SideSurface
   * `titleControl`), as every other piece of the head stands, so it reads
   * over whatever is under it (an artifact's page, a file's text scrolled
   * beneath) and leaves what is round it as it is. It holds one BarItem
   * `title`, which cuts its words at its own end.
   */
  import type { Snippet } from "svelte";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";

  let { children }: { children: Snippet } = $props();
</script>

<div class="flex min-w-0 max-w-full [&>[data-slot=tools]]:min-w-0">
  <BarGlass form="group">
    {@render children()}
  </BarGlass>
</div>
