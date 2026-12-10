/**
 * The comments' drafts in a pane: what the person half-wrote in the next
 * comment's composer and in each thread's reply, kept across a reload, and
 * the fleet markdown a thread reads where no host above provides it.
 */
import type { Pin } from "@cawco/core/comments/model";
import { markdownFleetAbove, provideMarkdownFleet } from "../markdown-fleet";
import { liveMarkdown } from "../markdown-live";
import { type CommentDrafts, commentDrafts } from "./comment-drafts.svelte";
import { commentAttachments, NEXT_COMMENT } from "./comment-rows";
import type { PaneSubject } from "./pane-subject.svelte";

/** What the person said in a draft just taken by its composer: its words, and its files by reference. */
export const saidIn = (
  draft: {
    unsent: { files: Parameters<typeof commentAttachments>[0] } | null;
  },
  text: string
) => ({ text, attachments: commentAttachments(draft.unsent?.files ?? []) });
export interface CommentKitDeps {
  readonly cardPin: () => Pin | null;
  readonly paneSubject: PaneSubject;
}
export class CommentKit {
  readonly #deps: CommentKitDeps;

  /** What the person has half-written: the next comment's, and each thread's reply, kept across a reload. */
  drafts = $state.raw<CommentDrafts | null>(null);

  /** The next comment's draft: its words and chips stay for the next composer. */
  readonly nextDraft = $derived.by(() =>
    this.drafts && this.#deps.paneSubject.artifactId
      ? this.drafts.draft(NEXT_COMMENT)
      : null
  );

  /** The open thread's reply. */
  readonly replyDraft = $derived.by(() => {
    const pin = this.#deps.cardPin();
    return this.drafts && pin ? this.drafts.draft(pin.id) : null;
  });
  constructor(deps: CommentKitDeps) {
    this.#deps = deps;
    // A thread's references draw as they do in the app: the app's hosts
    // provide the fleet, and a pane with none above it the live one.
    if (!markdownFleetAbove()) {
      provideMarkdownFleet(() => liveMarkdown);
    }
    $effect(() => {
      const held = commentDrafts(() => this.#deps.paneSubject.artifactId);
      this.drafts = held;
      return () => {
        held.release();
        this.drafts = null;
      };
    });
  }
}
