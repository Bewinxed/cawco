<script lang="ts">
  /**
   * The ring that lights the element a question asks about (tsk-699): one
   * box of its own, standing on the element by CSS anchor positioning
   * (theme.css `asked-ring`), so it follows the element as the page
   * scrolls or an option resizes it, and so it travels to the next
   * question's element instead of going out on one and coming on at the
   * other: it glides from where it stood on the compositor, beside the
   * float gliding with it, or as the page scrolls under a docked sheet.
   * With less motion nothing travels: it crossfades from the element it
   * leaves to the next over the fast step (fade-across.ts).
   */
  import {
    anchorable,
    anchorName,
    nameOff,
    nameOn,
  } from "@cawco/core/anchor-names";
  import { animate } from "#lib/platform/motion/animate.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { fadeAcross } from "./fade-across";

  let {
    at,
  }: {
    /** The element it lights, as a selector. */
    at: string;
  } = $props();

  const name = anchorName("asked-ring");
  let ring = $state<HTMLElement | null>(null);
  /** Where it was last drawn, for the glide to the next element. */
  let stood: DOMRect | null = null;
  /** With less motion, the crossfade from the element it left, run once it stands at the next. */
  let leaving: (() => void) | null = null;

  $effect(() => {
    const element = document.querySelector(at);
    const box = ring;
    if (!(element && box && anchorable(element))) {
      return;
    }
    const from = motionOk.current ? stood : null;
    // Read before anything is written: it stands on the element's own box,
    // its corners rounding as the element's do, a step out.
    const to = element.getBoundingClientRect();
    const { borderRadius } = getComputedStyle(element);
    nameOn(element, name);
    box.style.setProperty("position-anchor", name);
    box.style.setProperty("border-radius", borderRadius);
    if (from && to.width > 0 && to.height > 0) {
      // Measured: Firefox (162) starts no transition as a box changes its
      // anchor, and where one starts it trails the anchor on every scroll.
      animate(
        box,
        [
          {
            translate: `${from.left - to.left}px ${from.top - to.top}px`,
            scale: `${from.width / to.width} ${from.height / to.height}`,
          },
          { translate: "0 0", scale: "1 1" },
        ],
        { duration: dur("--duration-slow"), easing: ease("--ease-drawer") }
      );
    }
    leaving?.();
    leaving = null;
    return () => {
      // Where it is drawn, mid-glide too. Off an element that left the page
      // it stands on nothing: the next one is lit where it is.
      const drawn = box.getBoundingClientRect();
      stood = drawn.width > 0 && drawn.height > 0 ? drawn : null;
      if (!motionOk.current) {
        leaving = fadeAcross(box, element);
      }
      nameOff(element, name);
    };
  });
</script>

<div aria-hidden="true" class="asked-ring" bind:this={ring}></div>
