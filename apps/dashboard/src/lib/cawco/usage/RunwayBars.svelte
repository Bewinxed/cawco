<script lang="ts">
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  /**
   * A bar for each account and plan in the sidebar meter's row (RunwayRow),
   * in the kit's dot-matrix language (tokens/dot-matrix.css `dm-meter-bar`):
   * a column of squares lit from its foot in its harness's ink as far as it
   * has left, faint while no new session starts on it. The row carries no
   * words: pointing at a bar names it, its limits and when new sessions stop
   * (`phrase`), in one tip that glides from bar to bar (ui/tooltip
   * glide-tip). No bar is a stop for the keyboard: the control the row
   * stands in says the same and opens each in full.
   */
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { type Charge, chargeSaid } from "./runway";

  /** From this many on they stand on the smaller grid, so many keep to the row. */
  const MANY = 8;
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

  /** The rows lit: what is left, to the nearest row, and one for anything left at all. */
  const litOf = (left: number): number =>
    left > 0 ? Math.max(1, Math.round((left / 100) * ROWS)) : 0;
</script>

<span
  aria-hidden="true"
  class="flex flex-none"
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
        <!-- What answers the pointer is the row's whole height, and the
             column's room after the bar. -->
        <span
          {...{ ...props, tabindex: undefined }}
          class="dm-meter-cell flex h-runway-row items-center"
          data-apart={(i > 0 && charges[i - 1]?.color !== charge.color) ||
            undefined}
          data-meter-bar
        >
          <span
            class="dm-meter-bar text-tx"
            data-held={charge.blocked !== null || undefined}
            style:--c={charge.color}
            style:--dm-lit={litOf(charge.left)}
          ></span>
        </span>
      {/snippet}
    </Tip>
  {/each}
</span>
<GlideTip tether={glide} />
