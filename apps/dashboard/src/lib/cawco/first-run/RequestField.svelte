<script lang="ts">
  /**
   * The first request, written at display size: the person's words are the
   * largest thing on the screen, a size down each time they run long, so
   * they stay in view whole. Enter sends where there are keys to press
   * Shift with; on a phone it is a new line, and Start sends. A pasted
   * picture or a long paste rides beside the words, as in any composer.
   */
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { autosize } from "#lib/platform/motion/autosize.svelte.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import AttachmentChips from "../transcript/AttachmentChips.svelte";
  import type { ComposerDraft } from "../transcript/composer-draft.svelte";

  let {
    draft,
    folder,
    settled,
    labelledby,
    busy,
    waits,
    onsend,
    share,
    ref = $bindable(null),
  }: {
    draft: ComposerDraft;
    /** The folder it runs in, by name, for the example the empty field shows; null for none to name. */
    folder: string | null;
    /** The folders are read, so the example is the one that stays. */
    settled: boolean;
    labelledby: string;
    /** It is on its way: the words stand and take no key. */
    busy: boolean;
    /** What it needs first is being asked over it: the words stand back. */
    waits: boolean;
    onsend: () => void;
    /** The key the words travel under, into the message they become. */
    share: string;
    ref?: HTMLTextAreaElement | null;
  } = $props();

  /** Up to these many characters, the words stand at the display size, then at half way down to the title's. */
  const DISPLAY = 90;
  const MIDDLE = 260;
  const size = $derived.by(() => {
    const { length } = draft.text;
    if (length <= DISPLAY) {
      return "display";
    }
    return length <= MIDDLE ? "middle" : "title";
  });

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.isComposing || event.shiftKey) {
      return;
    }
    const typed = matchMedia("(pointer: fine)").matches;
    if (typed || event.metaKey || event.ctrlKey) {
      event.preventDefault();
      onsend();
    }
  }
</script>

<!-- A narrow screen wraps the example onto a second line or a third, which
     a field as tall as its own words would cut. -->
<!-- After the question it answers, whose words are still standing up. -->
<div
  class="flex min-w-0 flex-col gap-items motion-safe:animate-ns-sec"
  style:--delay={staggered(4)}
>
  <div
    class="group/words first-words min-w-0"
    data-share={share}
    data-share-ttl="5000"
    data-size={size}
    data-waits={waits || undefined}
  >
    <textarea
      aria-labelledby={labelledby}
      autocapitalize="sentences"
      class="type-inherit block max-h-first-words-most w-full resize-none overflow-y-auto fold-flat border-0 bg-transparent p-0 text-tx transition-colors duration-(--duration-base) ease-out caret-accent group-data-waits/words:text-tx-2 outline-none placeholder:text-tx-3 wrap-anywhere max-desk:placeholder-shown:min-h-first-example"
      enterkeyhint="enter"
      onpaste={(event) => {
        if (draft.paste(event.clipboardData)) {
          event.preventDefault();
        }
      }}
      placeholder={settled ? firstRunWords.ask.placeholder(folder) : ""}
      readonly={busy || waits}
      rows={1}
      spellcheck="true"
      {onkeydown}
      bind:this={ref}
      bind:value={draft.text}
      {@attach autosize(() => draft.text)}></textarea>
  </div>
  <AttachmentChips {draft} />
</div>
