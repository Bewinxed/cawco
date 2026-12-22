<!--
  What a conversation's connection wave leaves behind it (pane-said.svelte.ts):
  the latest turns, under the composer's quarter of the conversation, grey
  and dimmed. The wave itself is the attachment on the conversation
  (distortion-wave.svelte.ts), rising from under the composer; this follows
  its front while it crosses (`reach`), holds while it is out (`covered`),
  and where no wave can be drawn (motion reduced, no WebGL 2) crosses on
  opacity alone. Nothing here takes room or moves a row: the dim is a
  backdrop over what is there, left out of the picture the wave bends
  (`data-dw-skip`). The composer's connection row says the state.

  It stands over the transcript's foot fade (FootFade, `z-1`, before it in
  the pane): under it, the fade painted the pane's ground over the dim's
  darkest part, so the dim read as a grey band fading out toward the
  composer. Over it, the ground under the composer is dimmed too, darkest
  there and fading up. The wave's canvas, appended after it, still draws
  over it while it crosses.
-->
<script lang="ts" module>
  import type { WaveNumbers } from "./distortion-wave.svelte";

  /**
   * The wave from under the composer: no dots, a small pull before it
   * leaves, and about half the strength of the distortion wave's own (its
   * amplitude 34 to 17, its blur 10 to 2.5), a faint sheen and edge left.
   */
  export const CONNECTION_WAVE: WaveNumbers = {
    anticipation: 0.3,
    pull: 8,
    inhale: 18,
    gatherDots: 0,
    particleCount: 0,
    hairlineWhite: 0,
    amplitude: 17,
    swell: 7,
    aberration: 0.15,
    blur: 2.5,
    blurAhead: 60,
    blurBehind: 120,
    strength: 0.28,
    gatherGlow: 0.06,
    rimStrength: 0.18,
    rimWidth: 8,
    hairlineOpacity: 0.25,
  };

  /** Over the wave's numbers on a dark page, where what it brightens stands out far more. */
  export const CONNECTION_WAVE_NIGHT: WaveNumbers = {
    strength: 0.12,
    gatherGlow: 0.03,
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
  import { fades } from "#lib/platform/arrives.js";
  import type { DistortionWave } from "./distortion-wave.svelte";

  let {
    wave,
  }: {
    /** The wave on the conversation, whose front this follows. */
    wave: DistortionWave;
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
  /**
   * The dim stands under the composer and fades out gradually up to a
   * quarter of the conversation's height, eased so no edge shows (a room
   * the composer takes past that quarter, on a short pane, still fades).
   */
  const TOP =
    "max(25%, calc(var(--composer-clearance) + var(--spacing-sections)))";
  const stop = (share: number) =>
    `calc(var(--composer-clearance) + (${TOP} - var(--composer-clearance)) * ${share})`;
  const BAND = `linear-gradient(to top, black var(--composer-clearance), rgb(0 0 0 / 0.55) ${stop(0.4)}, rgb(0 0 0 / 0.18) ${stop(0.75)}, transparent ${TOP})`;
  const mask = $derived([front, BAND].filter(Boolean).join(", "));
  const shown = $derived(wave.mode === "wave" || wave.covered);

  /** Where no wave is drawn the veil crosses; behind one it stands at once. */
  const crosses = (node: HTMLElement) =>
    wave.mode === "fade" ? fades(node, "--duration-slow") : { duration: 0 };
</script>

{#if shown}
  <!-- Drawn only while it dims: a backdrop over the whole conversation,
       kept at no opacity while the connection holds, was a filtered layer
       over the transcript in every frame it scrolled and every resize a
       keyboard made. Where no wave is drawn it crosses on opacity, in and
       out; behind a wave it stands at once and goes with it. -->
  <div
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 z-1 backdrop-grayscale-70 backdrop-brightness-90 dark:backdrop-brightness-50 mask-(--wave-mask) mask-intersect"
    data-dw-skip
    data-slot="connection-veil"
    style:--wave-mask={mask}
    transition:crosses
  ></div>
{/if}
