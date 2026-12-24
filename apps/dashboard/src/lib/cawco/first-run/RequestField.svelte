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
    asked,
    busy,
    waits,
    onsend,
    ref = $bindable(null),
  }: {
    draft: ComposerDraft;
    /** The folder it runs in, by name, for the example the empty field shows; null for none to name. */
    folder: string | null;
    /** The folders are read, so the example is the one that stays. */
    settled: boolean;
    labelledby: string;
    /** It is what the screen asks for: empty, it shows its edge, where the words go. */
    asked: boolean;
    /** It is on its way: the words stand and take no key. */
    busy: boolean;
    /** What it needs first is being asked over it: the words stand as typed and take no key. */
    waits: boolean;
    onsend: () => void;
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

  /** What the empty field shows: one plain request, once the folder it names is known. */
  const example = $derived(
    settled ? firstRunWords.ask.placeholder(folder) : ""
  );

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

<!-- After the question it answers, whose words are still standing up. -->
<div
  class="flex min-w-0 flex-col gap-items motion-safe:animate-ns-sec"
  style:--delay={staggered(4)}
>
  <div
    class={[
      // Empty, it shows the field's own edge under the example, as a code's
      // or a key's does, a step darker with the caret; typed, the words stand alone.
      "first-words grid min-w-0 border-b border-transparent pb-items transition-colors duration-(--duration-base) ease-out",
      asked &&
        "has-placeholder-shown:border-ui-3 has-focus:has-placeholder-shown:border-tx-2",
    ]}
    data-size={size}
  >
    {#if draft.text === ""}
      <!-- A narrow screen wraps the example, which a field as tall as its own
           words would cut: it holds the field's room. -->
      <span
        aria-hidden="true"
        class="invisible col-start-1 row-start-1 wrap-anywhere">{example}</span
      >
    {/if}
    <textarea
      aria-labelledby={labelledby}
      autocapitalize="sentences"
      class="type-inherit col-start-1 row-start-1 block max-h-first-words-most w-full resize-none overflow-y-auto fold-flat border-0 bg-transparent p-0 text-tx caret-accent outline-none placeholder:text-tx-2 wrap-anywhere placeholder-shown:min-h-full"
      enterkeyhint="enter"
      onpaste={(event) => {
        if (draft.paste(event.clipboardData)) {
          event.preventDefault();
        }
      }}
      placeholder={example}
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
