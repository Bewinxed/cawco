<script lang="ts">
  /**
   * A first-run screen's one line, at display size: its words stand up out
   * of the line one after another, once, as the screen comes. With less
   * motion they fade in together. Read whole by a screen reader.
   */
  import { fades } from "#lib/platform/arrives.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";

  let { text, id }: { text: string; id?: string } = $props();

  /**
   * The screen before went with what held the focus: it comes here, so a
   * keyboard and a screen reader start from what this screen is about. A
   * field that takes it (the request, a code) takes it after.
   */
  const takesFocus = (node: HTMLElement) => {
    if (!document.activeElement || document.activeElement === document.body) {
      node.focus({ preventScroll: true });
    }
  };
  const words = $derived(text.split(" "));
</script>

{#key text}
  <h1
    {id}
    class="m-0 outline-none max-w-[32ch] text-(length:--display) leading-[1.08] font-medium tracking-tight text-balance text-tx"
    in:fades
    tabindex="-1"
    {@attach takesFocus}
  >
    <span class="sr-only">{text}</span>
    <span aria-hidden="true"
      >{#each words as word, at (at)}<!-- The mask is a line tall, with room for what hangs under it. --><span
          class="-mb-[0.14em] inline-block overflow-clip pb-[0.14em] align-top"
          ><span
            class="inline-block motion-safe:animate-word-rise"
            style:--delay={staggered(at)}>{word}</span
          ></span
        >{at < words.length - 1 ? " " : ""}{/each}</span
    >
  </h1>
{/key}
