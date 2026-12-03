<script lang="ts">
  /**
   * One step's status, as the kit's live mark (LiveDot): the dot-matrix
   * waves into a check once done or a cross once failed, turns while the
   * step runs, fills its queue while it waits its turn, and rests where it
   * stopped. A change of state is the glyph's own sequence in its one cell.
   * Status is never the mark alone: the row's words say it.
   */
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import type { MarkState } from "./steps";

  let {
    state,
    size = "md",
  }: {
    state: MarkState;
    /** 16px in the window's rows, 12px beside the band's meta line. */
    size?: "sm" | "md";
  } = $props();

  const STATUS: Record<MarkState, GlyphStatus> = {
    done: "done",
    current: "working",
    failed: "failed",
    stopped: "idle",
    future: "queued",
  };
</script>

<LiveDot data-box size={size === "sm" ? "dot" : "md"} status={STATUS[state]} />
