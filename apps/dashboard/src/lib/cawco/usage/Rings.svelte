<script lang="ts" module>
  /**
   * Rim width and the gap inside it, in px, per size: the rim reads at 16px;
   * at the usage popover's dial wall (32px) and the Usage page's limits
   * (56px) the week is a band wide enough, and far enough off the disc,
   * that weeks compare by eye from cell to cell.
   */
  const RIMS = {
    16: [1.5, 1],
    24: [2, 1.5],
    32: [3.5, 1.5],
    56: [6, 3],
  } as const;
</script>

<script lang="ts">
  /**
   * An account's double dial: the inner disc is its 5-hour window, filled as
   * a sector clockwise from 12 o'clock for the share used, over a track disc
   * (an account with no 5-hour window draws its week's rim alone);
   * the outer rim, outside it, is its week, drawn the same way. The disc is
   * the account's colour, the rim the same hue at another lightness
   * (--account-week-toward, --account-week-mix). At its limit the spent
   * window is full; a reading out of date draws at --account-stale-opacity (3:1 on
   * the raised surface for every hue). Past its weekly reserve the
   * part of the rim used of the reserve is the reserved neutral, with a notch
   * cut where the reserve starts, in the ground's paint (`--ring-ground`).
   *
   * Motion: a new reading eases each arc to its value (--duration-slow,
   * in-out); a window that resets empties (--duration-slow, ease-out); with
   * `reveal`, the arcs draw from empty as the mark first appears. Reduced
   * motion: every change lands at once.
   */
  import { onMount, untrack } from "svelte";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import type { RingAccount } from "./rings";

  let {
    ring,
    size,
    reveal = false,
    index = 0,
  }: {
    ring: RingAccount;
    size: keyof typeof RIMS;
    /** Draw the arcs from empty as it mounts (the strip and the page). */
    reveal?: boolean;
    /** Its place among the marks it appears with: the reveal's stagger. */
    index?: number;
  } = $props();

  const geometry = $derived.by(() => {
    const [rim, gap] = RIMS[size];
    const u = 24 / size;
    const w = rim * u;
    const rr = 12 - w / 2;
    const rd = 12 - w - gap * u;
    return { w, rr, rd, notch: w + 1.2 * u };
  });

  const disc = $derived(ring.w5?.used ?? 0);
  const rim = $derived(ring.week?.used ?? 0);
  const reserve = $derived(ring.reserveFrom);
  /** The rim in the account's own shade: what is used up to the reserve. */
  const own = $derived(reserve === null ? rim : Math.min(rim, reserve));
  const off = (used: number) => (100 - used).toFixed(2);

  /** A window coming back from its limit empties, a beat slower. */
  let empties = $state(false);
  let wasLimit = untrack(() => ring.state === "limit");
  $effect(() => {
    const limit = ring.state === "limit";
    if (wasLimit && !limit && motionOk.current) {
      empties = true;
      const timer = setTimeout(
        () => {
          empties = false;
        },
        dur("--duration-slow") * 2
      );
      wasLimit = limit;
      return () => clearTimeout(timer);
    }
    wasLimit = limit;
  });

  /** The page draws its rings in once it has mounted them: the server's paint stands them full. */
  let draws = $state(false);
  onMount(() => {
    draws = reveal;
  });
</script>

<svg
  aria-hidden="true"
  class="group/rings block flex-none overflow-visible"
  data-account={ring.id}
  data-disc={disc}
  data-draws={draws || undefined}
  data-limit={ring.state === "limit" || undefined}
  data-empties={empties || undefined}
  data-rim={rim}
  data-stale={ring.state === "stale" || undefined}
  height={size}
  viewBox="0 0 24 24"
  width={size}
  style:--c={ring.color}
>
  {#if ring.w5}
    <circle
      class="fill-ui-2 origin-center -rotate-90"
      cx="12"
      cy="12"
      r={geometry.rd.toFixed(3)}
    />
    <circle
      class="fill-none stroke-(--c) origin-center -rotate-90 transition-ring-arc motion-safe:group-data-draws/rings:animate-ring-draw group-data-empties/rings:transition-[stroke-dashoffset] group-data-empties/rings:duration-(--duration-slow) group-data-empties/rings:ease-out group-data-stale/rings:opacity-82 motion-reduce:transition-off"
      cx="12"
      cy="12"
      data-arc="disc"
      style:--n={index * 2}
      data-full={disc >= 100 || undefined}
      pathLength="100"
      r={(geometry.rd / 2).toFixed(3)}
      stroke-dasharray={disc >= 100 ? "none" : "100 100"}
      stroke-width={geometry.rd.toFixed(3)}
      style:stroke-dashoffset={off(disc)}
    />
  {/if}
  <circle
    class="fill-none stroke-ui-2 origin-center -rotate-90"
    cx="12"
    cy="12"
    r={geometry.rr.toFixed(3)}
    stroke-width={geometry.w.toFixed(3)}
  />
  <circle
    class="fill-none stroke-tx-2 origin-center -rotate-90 transition-ring-arc group-data-empties/rings:transition-[stroke-dashoffset] group-data-empties/rings:duration-(--duration-slow) group-data-empties/rings:ease-out not-data-off:group-data-stale/rings:opacity-82 data-off:opacity-0 motion-reduce:transition-off"
    cx="12"
    cy="12"
    data-off={reserve === null || undefined}
    pathLength="100"
    r={geometry.rr.toFixed(3)}
    data-full={rim >= 100 || undefined}
    stroke-dasharray={rim >= 100 ? "none" : "100 100"}
    stroke-width={geometry.w.toFixed(3)}
    style:stroke-dashoffset={off(reserve === null ? 0 : rim)}
  />
  <circle
    class="fill-none arc-week origin-center -rotate-90 transition-ring-arc motion-safe:group-data-draws/rings:animate-ring-draw group-data-empties/rings:transition-[stroke-dashoffset] group-data-empties/rings:duration-(--duration-slow) group-data-empties/rings:ease-out group-data-stale/rings:opacity-82 motion-reduce:transition-off"
    cx="12"
    cy="12"
    data-arc="rim"
    style:--n={index * 2 + 1}
    data-full={own >= 100 || undefined}
    pathLength="100"
    r={geometry.rr.toFixed(3)}
    stroke-dasharray={own >= 100 ? "none" : "100 100"}
    stroke-width={geometry.w.toFixed(3)}
    style:stroke-dashoffset={off(own)}
  />
  <circle
    class="fill-none arc-ground origin-center -rotate-90 transition-[opacity] duration-(--duration-base) ease-out data-off:opacity-0 motion-reduce:transition-off"
    cx="12"
    cy="12"
    data-off={reserve === null || undefined}
    pathLength="100"
    r={geometry.rr.toFixed(3)}
    stroke-dasharray="1.6 98.4"
    stroke-width={geometry.notch.toFixed(3)}
    style:stroke-dashoffset={(-(reserve ?? 0) + 0.8).toFixed(2)}
  />
</svg>
