<script lang="ts">
  /**
   * The field a question or a pick is answered in, in the person's own
   * words: CawCo's composer, so pictures, files and pastes go with them, "@"
   * names things and "/" the skills of the session that asked. What is
   * written is the ask's own draft, as the one entry it is answered with
   * (core words-with-files.ts), so every card that draws the ask holds the
   * same words. Enter and the send glyph are the card's own next step
   * (`onsubmit`), and wait for a file still on its way.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import type { Said } from "@cawco/core/comments/model";
  import { askWords } from "@cawco/core/words/asks";
  import { commentEntry, commentParts } from "@cawco/core/words-with-files";
  import { type Snippet, untrack } from "svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import type { OwnWords } from "../ask-drafts.svelte";
  import CommentComposer from "../preview/CommentComposer.svelte";
  import { commentAttachments, saidDraft } from "../preview/comment-rows";
  import { OWN_FIELD } from "../question";
  import type { Reader } from "../reader-skills.svelte";

  let {
    own,
    value,
    onwrite,
    onsubmit,
    onescape,
    action,
    hint = askWords.yourAnswer.hint,
    head,
    optional = false,
    sends = true,
    sending = false,
    to,
  }: {
    /** The draft it is written in, the ask's. */
    own: OwnWords;
    /** What the ask holds for it now. */
    value: string;
    onwrite: (entry: string) => void;
    /** Enter, or the send glyph: what is written is on the ask. */
    onsubmit: () => void;
    /** Escape, once no menu of the field's is open. */
    onescape?: () => void;
    /** What Enter and the send glyph do, in words. */
    action: string;
    hint?: string;
    /** The option it is the answer of, its row over the field. */
    head?: Snippet;
    /** The step goes with nothing written. */
    optional?: boolean;
    /** The step has the field's own send; not where the card has a button for it. */
    sends?: boolean;
    sending?: boolean;
    /** Who asked, whose skills "/" names. */
    to: Reader | null;
  } = $props();

  const draft = $derived(own.draft);

  // The ask's words where they changed anywhere but here: read back after a reload, or written on another card of the same ask.
  $effect.pre(() => {
    const entry = value;
    untrack(() => {
      if (entry !== own.put) {
        const { attachments, words: text } = commentParts(entry);
        draft.fill(saidDraft({ attachments, text }));
        own.put = entry;
      }
    });
  });

  function keep({ attachments, text }: Said): void {
    const entry = commentEntry(text, attachments);
    if (entry !== own.put) {
      own.put = entry;
      onwrite(entry);
    }
  }

  function send(said: Said): void {
    keep(said);
    // The card holds them until its answer has landed, and a question gone back to finds them.
    if (draft.unsent) {
      draft.fill(draft.unsent);
      draft.settle();
    }
    onsubmit();
  }

  /**
   * The field stays in view as it grows a line, a file's row unfolds over it
   * or its card changes height: watched from it out to the scroller it
   * stands in, the least scroll that shows it, while it has the keys. A
   * touch screen's keyboard keeps its own watch of the same
   * (platform/keyboard.svelte.ts); a desk has none.
   */
  function keepsInView(root: HTMLElement) {
    const watch = frameObserver(null, {
      inside: () => () => {
        const field = document.activeElement;
        if (field?.matches(OWN_FIELD) && root.contains(field)) {
          bringIntoView(field);
        }
      },
    });
    const scroller = root.closest('[data-needs="body"]');
    for (
      let box: HTMLElement | null = root;
      box && scroller?.contains(box);
      box = box.parentElement
    ) {
      watch.observe(box);
    }
    return () => watch.disconnect();
  }

  function escaped(event: KeyboardEvent): void {
    if (event.key === "Escape" && onescape && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      onescape();
    }
  }
</script>

<!-- Grown from an option, its pill wears a picked option's ring: it is that
     option. -->
<!-- svelte-ignore a11y_no_static_element_interactions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
<!-- biome-ignore lint/a11y/noStaticElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
<!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
<div
  class={[
    "min-w-0 [&_[contenteditable]]:scroll-mt-inset [&_[contenteditable]]:scroll-mb-14",
    head && "[&_[data-slot=cin]]:edge-ink-accent",
  ]}
  data-slot="own-answer"
  onkeydown={escaped}
  {@attach keepsInView}
>
  <!-- Another question's words are another field. The composer's own coming
       and going are this block's, so it stands and goes with the option it
       grew from, whose row's height is what moves. -->
  {#key own}
    <CommentComposer
      {action}
      {draft}
      {head}
      onchange={() =>
        keep({
          attachments: commentAttachments(draft.files),
          text: draft.text,
        })}
      onsubmit={send}
      {optional}
      placeholder={{ full: hint, short: hint }}
      sends={sends ? "own" : "none"}
      {sending}
      {to}
    />
  {/key}
</div>
