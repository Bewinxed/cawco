<!--
  What a conversation's connection wave leaves behind it (pane-said.svelte.ts):
  the latest turns, under the composer's quarter of the conversation, grey
  and dimmed. The wave itself is the attachment on the conversation
  (distortion-wave.svelte.ts), rising from under the composer; this follows
  its front while it crosses (`reach`), holds while it is out (`covered`),
  and where no wave can be drawn (motion reduced, no WebGL 2) crosses on
  opacity alone. Nothing here takes room or moves a row: the dim is a
  backdrop over what is there, left out of the picture the wave bends
  (`data-dw-skip`). The composer's hint says the state.
-->
<script lang="ts" module>
  import type { SaidLook } from "../pane-said.svelte";
  import type { WaveNumbers } from "./distortion-wave.svelte";

  /** A look of the wave: its numbers, and over them on a dark page. */
  interface WaveLook {
    night?: WaveNumbers;
    numbers: WaveNumbers;
  }

  /** What every look shares: no dots, a small pull before it leaves. */
  const QUIET_START: WaveNumbers = {
    anticipation: 0.3,
    pull: 8,
    inhale: 18,
    gatherDots: 0,
    particleCount: 0,
    hairlineWhite: 0,
  };

  /**
   * The looks a direction gives the wave from under the composer, each
   * quieter than the wave it came from (amplitude 34, aberration 0.35,
   * swell 14, blur 10, band 0.55, rim 0.35):
   * - `clean`, Clean bend: the bend alone, no colour, no split, no rim;
   * - `haze`, Heat haze: a thin, low, soft swell with no colour and no
   *   rim, so no front reads, only the turns shimmering as it passes;
   * - `quiet`, Turned down: that wave at about half its strength.
   */
  export const WAVE_LOOKS: Record<SaidLook, WaveLook> = {
    clean: {
      numbers: {
        ...QUIET_START,
        amplitude: 16,
        swell: 7,
        aberration: 0,
        blur: 2,
        strength: 0,
        gatherGlow: 0,
        rimStrength: 0,
        hairlineOpacity: 0,
      },
    },
    haze: {
      numbers: {
        ...QUIET_START,
        anticipation: 0.15,
        pull: 3,
        inhale: 6,
        amplitude: 7,
        lensWidth: 48,
        swell: 3,
        aberration: 0.08,
        blur: 6,
        blurAhead: 40,
        blurBehind: 70,
        strength: 0,
        gatherGlow: 0,
        rimStrength: 0,
        hairlineOpacity: 0,
      },
    },
    quiet: {
      numbers: {
        ...QUIET_START,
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
      },
      // What the wave brightens stands out far more on a dark ground.
      night: { strength: 0.12, gatherGlow: 0.03 },
    },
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
    "max(25%, calc(var(--composer-clearance) + var(--spacing-space-8)))";
  const stop = (share: number) =>
    `calc(var(--composer-clearance) + (${TOP} - var(--composer-clearance)) * ${share})`;
  const BAND = `linear-gradient(to top, black var(--composer-clearance), rgb(0 0 0 / 0.55) ${stop(0.4)}, rgb(0 0 0 / 0.18) ${stop(0.75)}, transparent ${TOP})`;
  const mask = $derived([front, BAND].filter(Boolean).join(", "));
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
