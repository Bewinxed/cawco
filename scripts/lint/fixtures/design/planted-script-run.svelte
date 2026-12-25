<script lang="ts">
  import { flip } from "svelte/animate";
  import type { TransitionConfig } from "svelte/transition";
  // CSS can't: the chips glide between two rows' boxes, read off the page.
  import { crossfade } from "svelte/transition";

  let { ms }: { ms: number } = $props();
  const fades = (node: HTMLElement) => {
    node.animate([{ opacity: 0 }, { opacity: 1 }], ms);
  };
  const flies = (node: HTMLElement, from: DOMRect) => {
    const { left } = node.getBoundingClientRect();
    // CSS can't: it flies between two boxes read off the page.
    const run = node.animate(
      [{ translate: `${from.left - left}px` }, { translate: "0px" }],
      { duration: ms, delay: ms, fill: "backwards" }
    );
    run.onfinish = () => run.cancel();
  };
  const slides = (_node: Element): TransitionConfig => ({
    duration: ms,
    css: (t) => `opacity: ${t}`,
  });
  const widens = (node: HTMLElement): TransitionConfig => {
    const width = node.offsetWidth;
    return {
      duration: ms,
      // CSS can't: it widens to its content's width, read off the page.
      css: (t) => `inline-size: ${t * width}px`,
    };
  };
  const stays = (_node: Element) => ({ duration: ms });
  const [send, receive] = crossfade({ duration: ms });
</script>

<div {@attach fades} {@attach (node) => flies(node, new DOMRect())}></div>

<div in:slides out:widens></div>
<div in:slides out:stays></div>
<div in:receive={{ key: 1 }} out:send={{ key: 1 }}></div>
{#each [1] as one (one)}<div animate:flip></div>{/each}
