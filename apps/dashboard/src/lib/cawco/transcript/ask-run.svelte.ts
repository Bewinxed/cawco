/**
 * THE RUN: every ask a conversation's list holds, of any kind (a permission,
 * a question, a pick, its delegates' too), in the list's own order, and the
 * one of them its composer stands at. The card's head walks it
 * (AskHeadControls), "2 of 5" being that ask's place in the list now.
 *
 * The person moves it: by its previous and next, by a row of the list, or
 * by answering. The one they are at keeps the front whatever arrives, and
 * so does the one its asker puts in its place. Once it waits no more
 * (answered here, settled elsewhere, withdrawn), the next one after it
 * comes up, then those before it. One that left without being in front
 * moves nothing.
 *
 * One whose subject is being worked on (core changing.ts) stands in the run
 * and comes up only as the person goes to it (`comes`): the one in front
 * leaves it as its work starts, unless he has something in it unsent
 * (`holds`), whether it came up by itself or by his press on its bar. One
 * he goes to while it is worked on stays, also as it waits on him again.
 *
 * Put down, the whole run is: every ask in it folds to one bar
 * (minimized-cards.svelte.ts), the one they were at, and bringing any of it
 * back brings back the run. One raised after that comes up by itself, over
 * the folded ones, and leaves their bar.
 */
import { track } from "#lib/platform/track.js";
import { minimizedCards } from "../minimized-cards.svelte";

export interface AskRunParts {
  /** Ask `id` waits on the person, so it comes up by itself; one being worked on does not. All do unless given. */
  comes?: (id: string) => boolean;
  /** The ask waiting that took ask `id`'s place, asked again by its asker; none with none. */
  heir?: (id: string) => string | undefined;
  /** The person has something in ask `id` they have not sent. */
  holds?: (id: string) => boolean;
  /** The composer stands at the run's front: before the page knows what waits, no ask has the person yet. */
  stands: () => boolean;
  /** The asks, by id, in the order they are taken in. */
  waiting: () => readonly string[];
}

/** The asks of `ids` from the one after `at.id` on, round to those before it, as they stood when the person was at it; any raised since come last. */
function after(
  at: { id: string; ids: readonly string[] },
  ids: readonly string[]
): string[] {
  const stood = at.ids.indexOf(at.id);
  const round = [...at.ids.slice(stood + 1), ...at.ids.slice(0, stood)];
  return [
    ...round.filter((id) => ids.includes(id)),
    ...ids.filter((id) => !at.ids.includes(id)),
  ];
}

export class AskRun {
  readonly #parts: AskRunParts;
  /**
   * The ask the person was at last, and the run as it stood then: what
   * {@link front} goes on from when the run changes. No state of its own, as
   * it only ever says what `front` said; a walk says so by `#walks`.
   */
  #at: {
    id: string;
    ids: readonly string[];
    /** Being worked on, it is there by the person's going to it as it was, or by what they have in it. One gone to while it waited is not: it leaves as its work starts. */
    kept: boolean;
  } | null;
  /** How many times the person walked. */
  #walks = $state(0);
  /** The ask the person went to, by its bar, the head's walk or the list, until its card goes: that one may take the keys, and none that came up by itself. */
  went: string | null;

  /** The asks, by id, in the order they are taken in. */
  readonly ids = $derived.by(() => this.#parts.waiting());

  /** Those of {@link ids} that wait on the person: what its bar stands for. */
  readonly waiting = $derived.by(() => this.ids.filter(this.#comes));

  /** The ask the composer stands at, up or as the run's bar; none with none waiting. */
  readonly front = $derived.by((): string | null => {
    track(this.#walks);
    const { ids } = this;
    const at = this.#at;
    const up = (id: string) => ids.includes(id) && !minimizedCards.has(id);
    if (
      at &&
      up(at.id) &&
      (this.#comes(at.id) || at.kept || this.#parts.holds?.(at.id))
    ) {
      return at.id;
    }
    const heir = at && this.#parts.heir?.(at.id);
    if (heir && up(heir)) {
      return heir;
    }
    const waiting = (at ? after(at, ids) : ids).filter(this.#comes);
    // All folded, the bar is of any that waits, the one he was at among them:
    // that one is not among those after it (`after`).
    return waiting.find(up) ?? minimizedCards.lastOf(this.waiting) ?? null;
  });

  /**
   * The asks that come up after the one in front as each is answered, in
   * the order {@link front} takes them: their cards are built behind the
   * front's, so the press that answers one stands the next in its place.
   * None that is folded.
   */
  readonly after = $derived.by((): readonly string[] => {
    const { front, ids } = this;
    if (front === null) {
      return [];
    }
    return after({ id: front, ids }, ids).filter(
      (id) => this.#comes(id) && !minimizedCards.has(id)
    );
  });

  constructor(parts: AskRunParts) {
    this.#parts = parts;
    this.#at = null;
    this.went = null;
    $effect(() => {
      const { front, ids } = this;
      if (front !== null && parts.stands()) {
        this.#at = { id: front, ids, kept: !this.#comes(front) };
      }
    });
  }

  readonly #comes = (id: string): boolean => this.#parts.comes?.(id) ?? true;

  /** Brings ask `id` up, the run with it; false when it waits no more. */
  bring(id: string): boolean {
    const { ids } = this;
    if (!ids.includes(id)) {
      return false;
    }
    this.went = id;
    minimizedCards.raise(...ids);
    this.#at = { id, ids, kept: !this.#comes(id) };
    this.#walks += 1;
    return true;
  }

  /** Folds the run to one bar, the ask in front's: the last folded, which a reload finds it by. One being worked on has no bar: it is left, and the bar is of those that wait. */
  fold(): void {
    const { front } = this;
    if (front === null) {
      return;
    }
    const { waiting } = this;
    minimizedCards.fold(
      ...waiting.filter((id) => id !== front),
      ...waiting.filter((id) => id === front)
    );
    if (!this.#comes(front)) {
      this.#at = null;
      this.#walks += 1;
    }
  }
}
