<script lang="ts">
  /**
   * A comment's composer where it stands on a page (CommentComposer.stories):
   * at a comment's width in open room on a desk, and at the screen's foot on
   * a phone, as PinFloat stands it. The composer, its draft and its menus
   * are the product's own; the hub's answers are the story's.
   */
  import { commentWords } from "@cawco/core/words/comments";
  import { tick, untrack } from "svelte";
  import {
    ComposerDraft,
    type PendingFile,
  } from "../transcript/composer-draft.svelte";
  import CommentComposer from "./CommentComposer.svelte";

  let {
    text = "",
    files = [],
    types = "",
    over = false,
  }: {
    /** What is written already. */
    text?: string;
    /** What rides with it, uploaded. */
    files?: PendingFile[];
    /** Typed after it as the story stands, as a person types: a "/" or an "@" opens its menu. */
    types?: string;
    /** A file is held over it. */
    over?: boolean;
  } = $props();

  const draft = new ComposerDraft({ byReference: true });
  untrack(() => {
    draft.text = text;
    draft.files = files;
    draft.over = over;
  });
  let chosen = $state(0);
  let frame = $state<HTMLElement>();
  $effect(() => {
    const field = frame?.querySelector<HTMLElement>("[data-editor]");
    const typed = types;
    if (!(field && typed)) {
      return;
    }
    tick().then(() => {
      field.focus();
      getSelection()?.selectAllChildren(field);
      getSelection()?.collapseToEnd();
      document.execCommand("insertText", false, typed);
    });
  });
</script>

<div
  class="flex h-dvh flex-col justify-center max-phone:justify-end phone:items-center"
  bind:this={frame}
>
  <div class="w-full phone:max-w-90">
    <CommentComposer
      action="Comment"
      chain={["Invoice total", "Invoices table", "Whole page"]}
      {chosen}
      {draft}
      onchoose={(index) => {
        chosen = index;
      }}
      onhold={() => undefined}
      onsubmit={() => undefined}
      placeholder={commentWords.composeHint}
      to={{ session: "s-invoices" }}
    />
  </div>
</div>
