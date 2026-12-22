/**
 * What the person has half-written about an artifact's comments, kept by the
 * pane rather than by whichever composer draws it: the next comment's (one
 * per artifact, comment-rows.ts `NEXT_COMMENT`: a composer closed by Esc or
 * a press outside leaves its words and its chips there for the next one,
 * and an upload in flight goes on), and each thread's reply, by its pin.
 * Each is a composer draft that keeps everything by reference (a comment's,
 * core comments.ts `CommentAttachment`), kept as every composer's is, a tab's
 * own and offered on once its tab is gone (draft-keeping.ts), in the box
 * `comment:<artifact>:<key>`: read back once, when it is first asked for. The
 * next comment's holds where it stands on the page too, so its words never
 * come back on what another tab was writing about.
 *
 * Loaded on demand with the composer and the thread (PreviewPane's comment
 * kit), so an artifact's own tab loads none of the composer's code at first
 * paint.
 */

import { DraftKeeping } from "../draft-keeping";
import { ComposerDraft } from "../transcript/composer-draft.svelte";

export function commentDrafts(
  artifact: () => string | null | undefined,
  /** The words of `key`'s draft left for the tab they were taken from, open after all. */
  onback: (key: string) => void
) {
  /** Each draft, by `<artifact>:<key>`, and what keeps it; nothing does while no artifact is known. */
  const held = new Map<
    string,
    { draft: ComposerDraft; keeping: DraftKeeping | null }
  >();

  const of = (key: string) => {
    const id = artifact();
    const slot = `${id ?? ""}:${key}`;
    const had = held.get(slot);
    if (had) {
      return had;
    }
    const draft = new ComposerDraft({ byReference: true });
    const keeping = id
      ? new DraftKeeping(draft, `comment:${slot}`, {
          onback: () => {
            if (artifact() === id) {
              onback(key);
            }
          },
        })
      : null;
    const made = { draft, keeping };
    held.set(slot, made);
    return made;
  };

  return {
    /** The draft for `key` (the next comment's, or a pin's reply), its stored copy read back the first time. */
    draft: (key: string): ComposerDraft => of(key).draft,
    /** What keeps the draft for `key`; null while no artifact is known. */
    keeping: (key: string): DraftKeeping | null => of(key).keeping,
    /** The draft for `key` changed: written soon. */
    changed: (key: string) => of(key).keeping?.changed(),
    /** The draft for `key` is said (or its pin is gone): its stored copy goes now. */
    discard: (key: string) => {
      const { draft, keeping } = of(key);
      draft.settle();
      keeping?.end();
    },
    /** The pane goes: what waits is written, and the keeping ends. */
    release: () => {
      for (const { keeping } of held.values()) {
        keeping?.stop();
      }
    },
  };
}

export type CommentDrafts = ReturnType<typeof commentDrafts>;
