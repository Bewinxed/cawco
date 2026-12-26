<script lang="ts">
  /**
   * A decision page's own note: the person's words to the session that
   * wrote it, or to whichever session of its project takes the page once
   * that one has ended, never a Send of its picks. Written in the composer
   * a comment is (CommentComposer), kept across a close and a reload until
   * it is sent, and back in the field with the hub's reason when it can't
   * go. It stands in its host's flow, at its host's width.
   */
  import type { Said } from "@cawco/core/comments/model";
  import { detach } from "@cawco/core/detach";
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { type Snippet, untrack } from "svelte";
  import { failureWords } from "#lib/platform/hub-read.js";
  import CommentComposer from "../preview/CommentComposer.svelte";
  import { type HeldDraft, holdBox } from "../preview/comment-drafts.svelte";
  import { sendDecision } from "./decisions-api";

  let {
    projectId,
    name,
    writer,
    act,
    onsent,
  }: {
    projectId: string;
    /** The page, by its name in the project. */
    name: string;
    /** The session that wrote it, while it takes input. */
    writer: string | null;
    /** What else the page's foot does, before the send glyph (Make tasks). */
    act?: Snippet;
    /** The note went: the page is read again. */
    onsent: () => unknown;
  } = $props();

  let held = $state.raw<HeldDraft | null>(null);
  /** Its box's name, one value however often the page is read again. */
  const slot = $derived(`decision-note:${projectId}:${name}`);
  $effect.pre(() => {
    const named = slot;
    const mine = untrack(() => holdBox(named));
    held = mine;
    return () => mine.release();
  });
  let sending = $state(false);
  let refused = $state("");

  async function send({ draft, keeping }: HeldDraft, said: Said) {
    sending = true;
    refused = "";
    try {
      await sendDecision(projectId, name, null, said);
      draft.settle();
      keeping.end();
      await onsent();
    } catch (error) {
      if (draft.unsent) {
        draft.fill(draft.unsent);
        draft.settle();
      }
      refused = failureWords(error);
    } finally {
      sending = false;
    }
  }
</script>

{#if held}
  {const box = $derived(held)}
  <CommentComposer
    action={words.send}
    beside={act}
    draft={box.draft}
    onchange={() => box.keeping.changed()}
    onsubmit={(said) => {
      detach(send(box, said), "sendPageNote");
    }}
    placeholder={words.noteHint}
    sends={act === undefined ? "own" : "quiet"}
    sendError={refused}
    {sending}
    to={writer ? { session: writer } : { project: projectId }}
  />
{/if}
