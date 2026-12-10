<script lang="ts">
  /**
   * A kind's glyph in the session's pane (its tab, its card's head, its
   * strip button), with the live dot cut into its top end while any of it
   * is at work (a delegate working, a check running): running work shows a
   * live mark (DESIGN.md, State), so the pane put away still says it.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import type { SessionSideData, SideKind } from "./side-data";
  import { SIDE_GLYPH } from "./side-glyphs";

  let {
    data,
    kind,
    size = "16",
  }: {
    data: SessionSideData;
    kind: SideKind;
    /** The icon scale's step: 16 in a row or tab, 20 as a control's own symbol. */
    size?: "16" | "20";
  } = $props();

  const Glyph = $derived(SIDE_GLYPH[kind]);
  /** Whether any of the kind is at work: a delegate working, a check running. */
  const WORKING: Partial<Record<SideKind, (of: SessionSideData) => boolean>> = {
    delegates: (of) => of.delegates.some((one) => one.status === "live"),
    pulls: (of) =>
      of.pulls.some((pull) =>
        pull.checks.some((check) => check.state === "running")
      ),
  };
  const working = $derived(WORKING[kind]?.(data) ?? false);
</script>

<span class="relative inline-grid flex-none" data-slot="kind-glyph">
  <Glyph
    class={size === "20" ? "size-icon-20 text-tx-2" : "size-icon-16 text-tx-2"}
  />
  {#if working}
    <LiveDot class="absolute -end-space-1 -top-space-1" cut data-live />
  {/if}
</span>
