<script lang="ts">
  /**
   * Once, the first time the address goes live: a handful of paper bits
   * thrown up from where Caw stands and falling inside the tray only
   * (Family's "rare important setup"). Each bit is one keyframe run on the
   * compositor (design.css `animate-confetti`), its throw a share of the
   * tray's own box; none plays for a reader who asked for less motion. The
   * colours are the brand's and the marks', never a status's, so nothing
   * reads as a state.
   */
  import { onMount } from "svelte";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";

  /** How many bits, and the inks they are cut from. */
  const COUNT = 28;
  const INKS = [
    "var(--color-accent)",
    "var(--color-spark)",
    "var(--color-label-cyan)",
    "var(--color-label-yellow)",
    "var(--color-label-blue)",
  ];

  /** Each bit's throw, drawn at random; one that has fallen is gone. */
  let bits = $state.raw<
    { across: string; down: string; key: number; up: string }[]
  >([]);
  onMount(() => {
    if (motionOk.current) {
      bits = Array.from({ length: COUNT }, (_, key) => ({
        across: `${((Math.random() - 0.5) * 90).toFixed(2)}cqw`,
        down: `${(55 + Math.random() * 40).toFixed(2)}cqh`,
        key,
        up: `${-(8 + Math.random() * 18).toFixed(2)}cqh`,
      }));
    }
  });
</script>

<div
  aria-hidden="true"
  class="pointer-events-none absolute inset-0 overflow-clip fold-flat rounded-inherit @container-size"
  data-slot="confetti"
>
  {#each bits as bit (bit.key)}
    <span
      class="animate-confetti absolute top-0 start-1/2 h-2 w-1 rounded-xs bg-(--ink)"
      onanimationend={() => {
        bits = bits.filter((one) => one !== bit);
      }}
      style:--across={bit.across}
      style:--down={bit.down}
      style:--ink={INKS[bit.key % INKS.length]}
      style:--later="calc(var(--duration-fast) * {Math.random().toFixed(3)})"
      style:--longer="calc(var(--duration-slow) * {Math.random().toFixed(3)})"
      style:--turn="{((Math.random() - 0.5) * 900).toFixed(0)}deg"
      style:--up={bit.up}
    ></span>
  {/each}
</div>
