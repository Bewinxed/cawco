<script lang="ts">
  /**
   * What the Curve chip opens: the curve list (ChoiceList: the design
   * system's curves with their glyphs, Spring, and the agent's own curve
   * as written while it is none of them) and, for a spring, its Bounce at
   * the foot, brought into view as Spring is picked: on a phone the list
   * was cut at 320px and Bounce stood below it with nothing to say so.
   *
   * Over the list, the chosen curve drawn (`bend`), its two control points
   * dragged or moved with the arrow keys, as Jitter's easing popover draws
   * its preset (his pick, animation-face-questions#curve-draw: "The list
   * with a curve to drag"); a curve kept in a transition's frames has
   * none. A spring is drawn there instead, read only (`springDrawn`): its
   * response from rest to rest, overshoot and all.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { graphWords as words } from "@cawco/core/words/graph";
  import { Slider } from "bits-ui";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { scrub, shareAcross } from "#lib/platform/motion/scrub.js";
  import ChoiceList from "./ChoiceList.svelte";
  import CurveGraph from "./CurveGraph.svelte";

  let {
    options,
    value,
    onpick,
    spring,
    bend = null,
    springDrawn = null,
    ref = $bindable(),
  }: {
    options: { value: string; name: string; glyph: string | null }[];
    value: string;
    onpick: (value: string) => void;
    /** The spring's bounce, 0 to `most`, when the curve is a spring. */
    spring: {
      bounce: number;
      most: number;
      onbounce: (bounce: number) => void;
    } | null;
    /** The chosen curve's four numbers to drag, when he may draw his own. */
    bend?: { at: number[]; onbend: (at: number[]) => void } | null;
    /** The spring's own easing (`linear(…)`), drawn read only while Spring is picked. */
    springDrawn?: string | null;
    ref?: HTMLElement;
  } = $props();

  /** Bounce while a drag holds it; the spring's own at rest. */
  let held = $state<number | null>(null);
  let bounceRow = $state<HTMLElement>();
  const BOUNCE_STEP = 0.05;
  /**
   * Bounce under a pointer. Its slider (bits-ui) keeps the keys and what a
   * reader is told; the pointer is ours, since the slider takes its value at
   * the touch, and the list it stands in scrolls under that same finger.
   */
  const bounceScrub = scrub({
    scrolls: true,
    take: (_, row) => {
      const thumb = row.querySelector<HTMLElement>("[data-slot=bounce]");
      if (!(spring && thumb)) {
        return null;
      }
      const { most, onbounce } = spring;
      const end = thumb.offsetWidth / 2;
      thumb.focus({ preventScroll: true });
      return {
        move: ({ x }) => {
          const at = Math.min(1, Math.max(0, shareAcross(x, row, end))) * most;
          held = Math.min(
            most,
            Number((Math.round(at / BOUNCE_STEP) * BOUNCE_STEP).toFixed(2))
          );
        },
        lift: () => {
          const next = held;
          held = null;
          if (next !== null && next !== spring?.bounce) {
            onbounce(next);
          }
        },
        cancel: () => {
          held = null;
        },
      };
    },
  });
  // Spring picked: its Bounce brought into the list's view.
  $effect(() => {
    if (spring && bounceRow) {
      bringIntoView(bounceRow);
    }
  });
</script>

{#if bend}
  <div class="px-inset pt-items pb-items">
    <CurveGraph at={bend.at} onbend={bend.onbend} />
  </div>
{:else if springDrawn}
  <div class="px-inset pt-items pb-items">
    <CurveGraph easing={springDrawn} />
  </div>
{/if}
<ChoiceList bind:ref label={words.curve} {onpick} {options} {value} />
{#if spring}
  <!-- The spring's one setting: how far it overshoots. -->
  <div
    bind:this={bounceRow}
    class="flex min-w-0 items-center gap-items border-t border-ui px-inset pt-items pb-inside"
  >
    <span class="type-label text-tx-2">{words.bounce}</span>
    <!-- The slider takes no pointer: what stands round it does (`bounceScrub`). -->
    <div
      {@attach bounceScrub}
      class="hitbox pointer-coarse:hitbox:touch-area h-control-sm min-w-0 flex-1 cursor-ew-resize select-none"
      role="presentation"
    >
      <Slider.Root
        class="pointer-events-none relative flex size-full items-center"
        max={spring.most}
        min={0}
        onValueChange={(next: number) => {
          held = next;
        }}
        onValueCommit={(next: number) => {
          held = null;
          spring.onbounce(next);
        }}
        step={BOUNCE_STEP}
        type="single"
        value={held ?? Math.min(spring.most, spring.bounce)}
      >
        <span
          class="relative h-1 w-full overflow-clip fold-flat rounded-pill bg-ui"
        >
          <Slider.Range class="absolute h-full rounded-pill bg-tx-2" />
        </span>
        <Slider.Thumb
          aria-label={words.bounce}
          class={elevatedVariants({
            look: "panel",
            class: "block size-4 rounded-pill focus-halo p-0",
          })}
          data-slot="bounce"
          index={0}
        />
      </Slider.Root>
    </div>
    <span class="w-6 text-end type-meta text-tx-2 num"
      >{Math.round((held ?? spring.bounce) * 100)}%</span
    >
  </div>
{/if}
