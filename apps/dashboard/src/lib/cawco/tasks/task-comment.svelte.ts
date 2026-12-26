/**
 * What the person is writing on a task, in one of its fields (its activity's
 * comment, its review's note): the draft, kept across a reload as a page's
 * comment is, and its way to the task's file. A refusal puts all of it back
 * in the field, with the hub's reason over it.
 */
import type { Said } from "@cawco/core/comments/model";
import { commentEntry } from "@cawco/core/task-comment-files";
import { untrack } from "svelte";
import { failureWords, unreachable } from "#lib/platform/hub-read.js";
import { idForWords, type SentWords } from "#lib/platform/id.js";
import { type HeldDraft, holdBox } from "../preview/comment-drafts.svelte";
import { commentAttachments } from "../preview/comment-rows";

export class TaskCommenting {
  /** The field's draft; null until its box is held. */
  held = $state.raw<HeldDraft | null>(null);
  sending = $state(false);
  /** Why the last one didn't go; empty when it did. */
  refused = $state("");
  /** It never reached the hub: its line offers Send again. */
  again = $state(false);
  /** What a comment that did not go through said, and its id: the same again is the same comment. */
  #unsent: SentWords | null = null;
  readonly #write: (said: Said, id: string) => Promise<void>;

  /** Made as its component is: `box` names what the draft is of, `write` leaves the comment on the task under the id given, and throws the hub's refusal. */
  constructor(
    box: () => string,
    write: (said: Said, id: string) => Promise<void>
  ) {
    this.#write = write;
    // One value however often what it is read off is read again: the draft is let go only for another's.
    const name = $derived(box());
    $effect.pre(() => {
      const named = name;
      const mine = untrack(() => holdBox(named));
      this.held = mine;
      return () => mine.release();
    });
  }

  /** Something is written, and all of it is on the hub. */
  get ready(): boolean {
    const draft = this.held?.draft;
    return !!draft && draft.hasContent && !draft.unready;
  }

  /** A file of it is not on the hub, so none of it can go yet. */
  get unready(): boolean {
    return this.held?.draft.unready ?? false;
  }

  /** What is written, sent as the field's own send is; true with nothing written, or once it is on the task. */
  readonly leave = async (): Promise<boolean> => {
    const draft = this.held?.draft;
    if (!draft?.hasContent) {
      return true;
    }
    const { text } = draft.take();
    return await this.send({
      text,
      attachments: commentAttachments(draft.unsent?.files ?? []),
    });
  };

  /** `said`, just taken from the draft, left on the task; whether it is there. */
  readonly send = async (said: Said): Promise<boolean> => {
    const { held } = this;
    if (!held) {
      return false;
    }
    const { draft, keeping } = held;
    this.sending = true;
    this.refused = "";
    this.again = false;
    const unsent = idForWords(
      this.#unsent,
      commentEntry(said.text, said.attachments)
    );
    this.#unsent = unsent;
    try {
      await this.#write(said, unsent.id);
      this.#unsent = null;
      draft.settle();
      keeping.end();
      return true;
    } catch (error) {
      if (draft.unsent) {
        draft.fill(draft.unsent);
        draft.settle();
      }
      this.again = unreachable(error);
      this.refused = this.again
        ? "Your comment may not have gone: the hub didn't answer. It's back in the field. Send again once the hub answers, and it goes once."
        : failureWords(error);
      return false;
    } finally {
      this.sending = false;
    }
  };
}
