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
 * A tab holds one draft a box, whoever draws it: a thread open in the pane
 * and from its chip in the conversation (CommentChip) is one reply, the same
 * words in both as they are typed.
 *
 * Loaded on demand with the composer and the thread (PreviewPane's comment
 * kit), so an artifact's own tab loads none of the composer's code at first
 * paint.
 */

import { DraftKeeping } from "../draft-keeping";
import { composerDrafts } from "../draft-store";
import {
  ComposerDraft,
  type DraftContent,
} from "../transcript/composer-draft.svelte";

/** A box's draft in this tab, and those who hold it, each with what it does when the words leave for the tab they were taken from. */
interface Kept {
  draft: ComposerDraft;
  holders: Set<() => void>;
  keeping: DraftKeeping<DraftContent>;
}

const boxes = new Map<string, Kept>();

/** One holder's hold on a box's draft. */
export interface HeldDraft {
  readonly draft: ComposerDraft;
  readonly keeping: DraftKeeping<DraftContent>;
  /** The holder goes: the last one to writes what waits, and the keeping ends. */
  release: () => void;
}

/** The draft of artifact `artifact`'s `key` (the next comment's, or a pin's reply), held until released. */
export const holdDraft = (
  artifact: string,
  key: string,
  onback?: () => void
): HeldDraft => holdBox(`comment:${artifact}:${key}`, onback);

/**
 * The draft of box `box`, everything in it by reference, held until
 * released: whatever else the person writes to an agent outside its
 * conversation (a task's comment) is kept as a comment is.
 */
export function holdBox(
  box: string,
  onback: () => void = () => undefined
): HeldDraft {
  let kept = boxes.get(box);
  if (!kept) {
    const draft = new ComposerDraft({ byReference: true });
    const holders = new Set<() => void>();
    const keeping = new DraftKeeping(composerDrafts, draft, box, {
      onback: () => {
        for (const back of holders) {
          back();
        }
      },
    });
    kept = { draft, holders, keeping };
    boxes.set(box, kept);
  }
  const { draft, holders, keeping } = kept;
  // Each hold is its own entry, whoever shares a callback.
  const back = () => onback();
  holders.add(back);
  return {
    draft,
    keeping,
    release: () => {
      if (holders.delete(back) && holders.size === 0) {
        boxes.delete(box);
        keeping.stop();
      }
    },
  };
}

export function commentDrafts(
  artifact: () => string | null | undefined,
  /** The words of `key`'s draft left for the tab they were taken from, open after all. */
  onback: (key: string) => void
) {
  /** Each draft held, by `<artifact>:<key>`. */
  const held = new Map<string, HeldDraft>();
  /** What a draft asked for while no artifact is known is, kept nowhere. */
  const loose = new Map<string, ComposerDraft>();

  const of = (key: string): HeldDraft | undefined => {
    const id = artifact();
    if (!id) {
      return;
    }
    const slot = `${id}:${key}`;
    const had = held.get(slot);
    if (had) {
      return had;
    }
    const made = holdDraft(id, key, () => {
      if (artifact() === id) {
        onback(key);
      }
    });
    held.set(slot, made);
    return made;
  };

  return {
    /** The draft for `key` (the next comment's, or a pin's reply), its stored copy read back the first time. */
    draft: (key: string): ComposerDraft => {
      const kept = of(key)?.draft ?? loose.get(key);
      if (kept) {
        return kept;
      }
      const draft = new ComposerDraft({ byReference: true });
      loose.set(key, draft);
      return draft;
    },
    /** What keeps the draft for `key`; null while no artifact is known. */
    keeping: (key: string): DraftKeeping<DraftContent> | null =>
      of(key)?.keeping ?? null,
    /** The draft for `key` changed: written soon. */
    changed: (key: string) => of(key)?.keeping.changed(),
    /** The draft for `key` is said (or its pin is gone): its stored copy goes now. */
    discard: (key: string) => {
      const kept = of(key);
      kept?.draft.settle();
      kept?.keeping.end();
    },
    /** The pane goes: its hold on each draft with it. */
    release: () => {
      for (const { release } of held.values()) {
        release();
      }
      held.clear();
    },
  };
}

export type CommentDrafts = ReturnType<typeof commentDrafts>;
