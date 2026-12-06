<!--
  What a conversation's connection wave leaves behind it (pane-said.svelte.ts):
  the conversation it crossed, grey and dimmed, and over the whole
  conversation a quiet line saying the state. The wave itself is the
  attachment on the conversation (distortion-wave.svelte.ts); this follows
  its front while it crosses (`reach`), holds while it is out (`covered`),
  and where no wave can be drawn (motion reduced, no WebGL 2) crosses on
  opacity alone. Nothing here takes room or moves a row: the dim is a
  backdrop over what is there, and the line stands over the dimmed rows.
  Both are left out of the picture the wave bends (`data-dw-skip`).
-->
<script lang="ts" module>
  import type { WaveNumbers } from "./distortion-wave.svelte";

  /**
   * The wave, made quiet: its tint at little strength, a small pull before
   * it leaves, no dots, a thin rim whose hairline keeps the tint.
   */
  export const CONNECTION_WAVE: WaveNumbers = {
    anticipation: 0.3,
    pull: 12,
    inhale: 28,
    gatherGlow: 0.12,
    gatherDots: 0,
    strength: 0.55,
    aberration: 0.35,
    swell: 14,
    blur: 10,
    rimStrength: 0.35,
    rimWidth: 10,
    hairlineOpacity: 0.5,
    hairlineWhite: 0,
    particleCount: 0,
  };

  /**
   * The wave on a dark page: its band at less strength, so it lifts the
   * dark ground by about as much as it lifts a light one.
   */
  export const CONNECTION_WAVE_NIGHT: WaveNumbers = {
    strength: 0.25,
    gatherGlow: 0.06,
  };

  /**
   * The wave's colour: white by day, where it lies on a pale page as a
   * sheen; by night the muted text grey, so its rim reads as a quiet edge
   * on the dark page and never as a white glow around it.
   */
  export const CONNECTION_WAVE_TINT =
    "light-dark(var(--color-on-fill), var(--color-tx-3))";
</script>

<script lang="ts">
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import type { PaneSaid, SaidPlace } from "../pane-said.svelte";
  import type { DistortionWave } from "./distortion-wave.svelte";

  let {
    wave,
    said,
    place,
  }: {
    /** The wave on the conversation, whose front this follows. */
    wave: DistortionWave;
    /** What the conversation says of its connection; null while all is well. */
    said: PaneSaid | null;
    /** Where the direction on show puts the wave. */
    place: SaidPlace;
  } = $props();

  /** The front's ellipse: what it has crossed is dimmed, what it has not is as it was. */
  const front = $derived.by(() => {
    const at = wave.reach;
    if (!at) {
      return null;
    }
    // Nothing crossed yet, or again: no dim anywhere.
    return at.ry > 0
      ? `radial-gradient(${at.rx}px ${at.ry}px at ${at.x}px ${at.y}px, black 82%, transparent)`
      : "linear-gradient(transparent, transparent)";
  });
  /** Rising from under the composer, the dim stands only around it, fading out above. */
  const band =
    "linear-gradient(to top, black calc(var(--composer-clearance) + var(--spacing-space-4)), transparent calc(var(--composer-clearance) + var(--spacing-space-8) * 4))";
  const mask = $derived(
    [front, place === "below" ? band : null].filter(Boolean).join(", ") ||
      undefined
  );
  const shown = $derived(wave.mode === "wave" || wave.covered);
</script>

<div
  aria-hidden="true"
  class={[
    "pointer-events-none absolute inset-0 z-0 backdrop-grayscale-70 backdrop-brightness-90 dark:backdrop-brightness-50 mask-(--wave-mask) mask-intersect",
    shown ? "opacity-100" : "opacity-0",
    wave.mode === "fade" &&
      "transition-opacity duration-(--duration-slow) ease-out",
  ]}
  data-dw-skip
  data-slot="connection-veil"
  style:--wave-mask={mask}
></div>

{#if place === "over" && said}
  <!-- The line stands at the top of the conversation the wave crossed. -->
  <div
    class="pointer-events-none absolute inset-x-0 top-space-3 z-2 flex justify-center px-space-3"
    data-dw-skip
    in:crossIn
    out:crossOut
  >
    <p
      class="flex min-w-0 items-center gap-space-2 rounded-pill lift lift-ink px-space-3 py-space-1 type-meta"
      data-slot="connection-line"
      role="status"
    >
      <LiveDot status={said.status} />
      <span class="min-w-0 truncate"><MorphText text={said.words} /></span>
    </p>
  </div>
{/if}
