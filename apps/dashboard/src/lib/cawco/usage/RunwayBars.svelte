<script lang="ts">
  /**
   * A bar for each account and plan in the sidebar meter's row (RunwayRow),
   * in the kit's dot-matrix language (tokens/dot-matrix.css `dm-meter-bar`):
   * a column of squares lit from its foot in its harness's ink as far as it
   * is used, its account's tag of two letters under it, faint while no new session
   * starts on it, flickering while sessions run on it. Pointing at a bar
   * names it, its limits and when new sessions stop
   * (`phrase`), in one tip that glides from bar to bar (ui/tooltip
   * glide-tip). No bar is a stop for the keyboard: the control the row
   * stands in says the same and opens each in full.
   */
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import RunwayBar from "./RunwayBar.svelte";
  import { type Charge, chargeSaid, shortNames } from "./runway";

  /** From this many on each is a column narrower, so they keep to one line. */
  const MANY = 12;
  /** A bar's rows, as tokens/dot-matrix.css draws them. */
  const ROWS = 7;

  let {
    charges,
    phrase,
    quiet = false,
  }: {
    charges: Charge[];
    /** When new sessions stop, or start again: every tip's last line. */
    phrase: string;
    /** Its tips stay shut: the list that names each account stands open. */
    quiet?: boolean;
  } = $props();

  keepDevicePixel();
  const glide = provideGlide();

  /** How far apart two bars' flickers start, as a share of its loop (the agent marks' idle phase step). */
  const PHASE_STEP = 0.29;
  const tags = $derived(shortNames(charges.map((one) => one.name)));

  /** The rows lit: what is used, to the nearest row; one at least where any is used or sessions run, and every one only at the limit. */
  const litOf = ({ running, used }: Charge): number => {
    if (used >= 100) {
      return ROWS;
    }
    const least = used > 0 || running ? 1 : 0;
    return Math.min(ROWS - 1, Math.max(least, Math.round((used / 100) * ROWS)));
  };
</script>

<span
  aria-hidden="true"
  class="flex min-w-0 flex-1 flex-wrap"
  data-many={charges.length >= MANY || undefined}
  data-slot="meter-bars"
>
  {#each charges as charge, i (charge.id)}
    <Tip
      disabled={quiet}
      {glide}
      label={chargeSaid(charge, phrase)}
      side="top"
      title={charge.name}
    >
      {#snippet children(props)}
        <!-- What answers the pointer is the bar, its tag, and the
             column's room after the bar. -->
        <span
          {...{ ...props, tabindex: undefined }}
          class="dm-meter-cell flex flex-col items-center gap-inside py-inside"
          data-apart={(i > 0 && charges[i - 1]?.color !== charge.color) ||
            undefined}
          data-meter-bar
        >
          <RunwayBar
            {charge}
            lit={litOf(charge)}
            phase={(i * PHASE_STEP) % 1}
          />
          <span class="dm-meter-tag text-tx-2">{tags[i]}</span>
        </span>
      {/snippet}
    </Tip>
  {/each}
</span>
<GlideTip tether={glide} />
