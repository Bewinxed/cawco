/**
 * The comment kit: the composer, the thread, the list and their drafts, loaded once the page in the pane is up, or as soon as one is asked for.
 */
import type { Pin } from "@cawco/core/comments/model";
import { untrack } from "svelte";
import { reportError } from "#lib/platform/error-report.js";
import { afterPaint } from "../workspace/warm.svelte";
import type { CommentDrafts } from "./comment-drafts.svelte";
import { HELD_NOTE, NEXT_COMMENT } from "./comment-rows";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";

export interface CommentKitDeps {
  readonly cardPin: () => Pin | null;
  readonly paneSubject: PaneSubject;
  readonly previewFrame: PreviewFrame;
}
export class CommentKit {
  readonly #deps: CommentKitDeps;

  /**
   * The comment kit: the composer, the thread, the list, what each floats or
   * rises in, and their drafts, loaded once the frame has settled (its page
   * up, or its down page standing), or as soon as one of them is asked for. They are the conversation's code (the chat composer, the
   * transcript's turns), which no pane loads before its first frame.
   */
  kit = $state.raw<{
    CardNote: typeof import("./CardNote.svelte").default;
    CommentComposer: typeof import("./CommentComposer.svelte").default;
    CommentRail: typeof import("./CommentRail.svelte").default;
    PinCard: typeof import("./PinCard.svelte").default;
    PinFloat: typeof import("./PinFloat.svelte").default;
    ThreadSheet: typeof import("./ThreadSheet.svelte").default;
    commentDrafts: typeof import("./comment-drafts.svelte").commentDrafts;
  } | null>(null);

  kitLoading: Promise<void> | null = null;

  loadKit = (): Promise<void> => {
    this.kitLoading ??= Promise.all([
      import("./CardNote.svelte"),
      import("./CommentComposer.svelte"),
      import("./CommentRail.svelte"),
      import("./PinCard.svelte"),
      import("./PinFloat.svelte"),
      import("./ThreadSheet.svelte"),
      import("./comment-drafts.svelte"),
    ])
      .then(([note, composer, rail, card, float, sheet, kept]) => {
        this.kit = {
          CardNote: note.default,
          CommentComposer: composer.default,
          CommentRail: rail.default,
          PinCard: card.default,
          PinFloat: float.default,
          ThreadSheet: sheet.default,
          commentDrafts: kept.commentDrafts,
        };
      })
      .catch((error: unknown) => {
        // Told, and the kit stays unloaded until it is next asked for.
        this.kitLoading = null;
        reportError(error);
      });
    return this.kitLoading;
  };

  /** What the person has half-written: the next comment's, and each thread's reply, kept across a reload. */
  drafts = $state.raw<CommentDrafts | null>(null);

  /** Asked for once the drafts are here ({@link withDrafts}). */
  readonly #waiting: ((drafts: CommentDrafts) => void)[] = [];

  /** `act` on the drafts, now or as soon as the kit has loaded: none is loaded for it. */
  withDrafts(act: (drafts: CommentDrafts) => void) {
    if (this.drafts) {
      act(this.drafts);
    } else {
      this.#waiting.push(act);
    }
  }

  /** The words of a draft left for the tab they were taken from (comment-drafts `onback`). */
  onback: (key: string) => void = () => undefined;

  /** The next comment's draft: its words and chips stay for the next composer. */
  readonly nextDraft = $derived.by(() =>
    this.drafts && this.#deps.paneSubject.artifactId
      ? this.drafts.draft(NEXT_COMMENT)
      : null
  );

  /** Send all's note, with the comments held. */
  readonly noteDraft = $derived.by(() =>
    this.drafts && this.#deps.paneSubject.artifactId
      ? this.drafts.draft(HELD_NOTE)
      : null
  );

  /** The open thread's reply. */
  readonly replyDraft = $derived.by(() => {
    const pin = this.#deps.cardPin();
    return this.drafts && pin ? this.drafts.draft(pin.id) : null;
  });
  constructor(deps: CommentKitDeps) {
    this.#deps = deps;
    $effect(() => {
      if (this.#deps.previewFrame.settled) {
        return untrack(() => afterPaint(this.loadKit));
      }
    });
    $effect(() => {
      const ready = this.kit;
      if (!ready) {
        return;
      }
      const held = ready.commentDrafts(
        () => this.#deps.paneSubject.artifactId,
        (key) => this.onback(key)
      );
      this.drafts = held;
      for (const act of this.#waiting.splice(0)) {
        untrack(() => act(held));
      }
      return () => {
        held.release();
        this.drafts = null;
      };
    });
  }
}
