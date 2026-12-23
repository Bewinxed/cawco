<script lang="ts">
  /**
   * A first-run screen's one line, at display size: its words stand up out
   * of the line one after another, once, as the screen comes. With less
   * motion they fade in together. Read whole by a screen reader.
   */
  import { fades } from "#lib/platform/arrives.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";

  let { text, id }: { text: string; id?: string } = $props();

  const words = $derived(text.split(" "));
</script>

{#key text}
  <h1
    {id}
    class="m-0 max-w-[32ch] text-(length:--display) leading-[1.08] font-medium tracking-tight text-balance text-tx"
    in:fades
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
