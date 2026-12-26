/**
 * THE RUN: every ask waiting on a conversation, of any kind (a permission,
 * a question, a pick, its delegates' too), in the one order they are taken
 * in, and the one of them its composer stands at. The card's head walks it
 * (AskPlace), "2 of 5" being that ask's place among those waiting now.
 *
 * The person moves it: by its previous and next, by a row of the list of
 * what waits, or by answering. The one they are at keeps the front
 * whatever arrives. Once it waits no more (answered here, settled elsewhere,
 * withdrawn), the next one after it comes up, then those before it. One
 * that left without being in front moves nothing.
 *
 * Put down, the whole run is: every ask in it folds to one bar
 * (minimized-cards.svelte.ts), the one they were at, and bringing any of it
 * back brings back the run. One raised after that comes up by itself, over
 * the folded ones, and leaves their bar.
 */
import { track } from "#lib/platform/track.js";
import { minimizedCards } from "../minimized-cards.svelte";

export interface AskRunParts {
  /** The composer stands at the run's front: before the page knows what waits, no ask has the person yet. */
  stands: () => boolean;
  /** The asks waiting, by id, in the order they are taken in. */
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
  #at: { id: string; ids: readonly string[] } | null;
  /** How many times the person walked. */
  #walks = $state(0);

  /** The asks waiting, by id, in the order they are taken in. */
  readonly ids = $derived.by(() => this.#parts.waiting());

  /** The ask the composer stands at, up or as the run's bar; none with none waiting. */
  readonly front = $derived.by((): string | null => {
    track(this.#walks);
    const { ids } = this;
    const at = this.#at;
    const up = (id: string) => ids.includes(id) && !minimizedCards.has(id);
    if (at && up(at.id)) {
      return at.id;
    }
    const next = at ? after(at, ids) : ids;
    return next.find(up) ?? minimizedCards.lastOf(ids) ?? null;
  });

  constructor(parts: AskRunParts) {
    this.#parts = parts;
    this.#at = null;
    $effect(() => {
      const { front, ids } = this;
      if (front !== null && parts.stands()) {
        this.#at = { id: front, ids };
      }
    });
  }

  /** Brings ask `id` up, the run with it; false when it waits no more. */
  bring(id: string): boolean {
    const { ids } = this;
    if (!ids.includes(id)) {
      return false;
    }
    minimizedCards.raise(...ids);
    this.#at = { id, ids };
    this.#walks += 1;
    return true;
  }

  /** Folds the run to one bar, the ask in front's: the last folded, which a reload finds it by. */
  fold(): void {
    const { front, ids } = this;
    if (front !== null) {
      minimizedCards.fold(...ids.filter((id) => id !== front), front);
    }
  }
}
