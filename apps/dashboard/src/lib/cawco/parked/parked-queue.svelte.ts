/**
 * What a session put to the person outside a tool call (core parked.ts),
 * as its pane holds it: the hub's list (stores/parked.svelte.ts), read while the pane is on screen
 * and again whenever what needs him may have moved (`questionsMoved`: a
 * pick, a note, a new ask, a withdrawal), the same moments its list of what
 * waits is read (waiting/session-waiting.svelte.ts).
 *
 * Each still open parks in the composer, after the asks that hold an
 * agent's turn (SessionPane `composerAsks`), and the pane holds the doc of
 * the one the composer stands at while it does (preview/artifact-doc.ts
 * `joinArtifact`), as the panel holds it: a pick or a note made on the
 * graph or the page shows in the composer at once, and the composer's pick
 * is written there exactly as the graph's head or the page's option writes
 * it; an answer in his own words (core choices.ts `ownWordsEntry`) is
 * written there too, on the same key.
 * Answered here, an item leaves the queue at once. Answered where it
 * lives while it stands here, the composer says what was picked for a beat
 * ({@link ELSEWHERE_MS}) before it folds back.
 *
 * The transcript reads every item, answered ones too, to keep each where
 * its call opened it (ParkedRecord): {@link of}.
 */
import type { ChoiceEntry } from "@cawco/core/choices";
import { pickMade } from "@cawco/core/decisions";
import { detach } from "@cawco/core/detach";
import { type ParkedItem, parkedId } from "@cawco/core/parked";
import { parkedWords } from "@cawco/core/words/parked";
import { getContext, setContext, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { endAskDrafts } from "../ask-drafts.svelte";
import { type ArtifactDoc, joinArtifact } from "../preview/artifact-doc";
import { needsStore } from "../stores/needs.svelte";
import { holdParked, parkedStore, readParked } from "../stores/parked.svelte";

/** How long a pick made where it lives is said in the composer before it folds back, ms. Our call: long enough to read four words. */
const ELSEWHERE_MS = 1600;

/** The key on its artifact that `item`'s answer or dismissal is kept under: its graph's `picked`, or its card's id. */
const keyOf = (item: ParkedItem): string =>
  item.kind === "directions" ? "picked" : item.card.id;

/** What picked item `item` in `choices`, by its options' names; null while nothing is. */
const pickedIn = (item: ParkedItem, entry: ChoiceEntry): string | null => {
  if (item.kind === "directions") {
    return item.directions.find((one) => one.key === entry.value)?.name ?? null;
  }
  if (pickMade(item.card, entry)) {
    return entry.options
      .map((id) => item.card.options.find((option) => option.id === id)?.label)
      .filter((label) => label !== undefined)
      .join(", ");
  }
  return entry.note?.trim() ? parkedWords.yourNote : null;
};

/** What the composer says of item `item` answered in `choices` where it lives; null while it is not. */
const answeredIn = (
  item: ParkedItem,
  choices: Readonly<Record<string, ChoiceEntry>>
): string | null => {
  const entry: ChoiceEntry | undefined = choices[keyOf(item)];
  if (!entry) {
    return null;
  }
  if (entry.ownWords) {
    return parkedWords.answeredThere;
  }
  if (entry.dismissed) {
    return parkedWords.dismissedThere;
  }
  const picked = pickedIn(item, entry);
  return picked === null
    ? null
    : parkedWords.pickedThere(
        item.kind === "directions" ? "graph" : "page",
        picked
      );
};

export interface ParkedQueueInput {
  /** The session the pane shows. */
  instanceId: () => string;
  /** The pane is on screen and the hub holds the session's row: only then is the list read. */
  onScreen: () => boolean;
  /** The picks its composer parks, its own and its delegates', those still waiting on the person (stores/open-asks.svelte.ts). */
  open: () => readonly { holder: string; item: ParkedItem }[];
  /**
   * The delegates under the session whose open picks its composer parks
   * too (tsk-521): each with an artifact waiting on him. Their every pick
   * parks here, quick or enlarged, since their panels are not this pane's.
   */
  others?: () => string[];
  /** The session's own list as the page's server load read it (waiting/served-waits.ts): the first read's, until the pane's own lands. */
  served?: ParkedItem[];
  /** The item the composer stands at, by its id (core `parkedId`); null while it stands at none of these. */
  standing: () => string | null;
}

export class ParkedQueue {
  /** The session's own quick picks as the hub last listed them, oldest first; an enlarged one is made in the panel alone. */
  readonly items = $derived.by((): ParkedItem[] =>
    (this.#own() ?? []).filter((item) => item.pick === "quick")
  );
  /** The session's own list has been read since the pane came on screen. */
  readonly ownRead = $derived.by(
    () =>
      parkedStore.tried(this.#input.instanceId()) ||
      this.#input.served !== undefined
  );
  /** Every delegate it parks the picks of has been read since they were named. */
  readonly othersRead = $derived.by(() =>
    (this.#input.others?.() ?? []).every((id) => parkedStore.settled(id))
  );
  /** The artifact whose doc the pane holds, and its choices as the doc says them now. */
  held = $state<{
    artifactId: string;
    choices: Record<string, ChoiceEntry>;
  } | null>(null);
  /** Items the person pressed on here: a several-pick card picked here waits for its Answer, not the doc. */
  readonly #touched = new SvelteSet<string>();
  /** The item answered where it lives while it stands here, and what with: said until its beat runs. */
  elsewhere = $state<{ id: string; said: string } | null>(null);
  readonly #input: ParkedQueueInput;
  #doc: ArtifactDoc | null = null;

  /** The item the composer stands at, with the session whose list holds it; null while it stands at none of these. */
  readonly #standing = $derived.by(() => {
    const id = this.#input.standing();
    return this.#input.open().find((one) => parkedId(one.item) === id) ?? null;
  });

  /** The artifact of the item the composer stands at, and its session: its doc is held while it does. */
  readonly #heldArtifact = $derived(
    this.#standing
      ? `${this.#standing.holder}\n${this.#standing.item.artifact.id}`
      : null
  );

  /** The item the composer stands at, by its id, and what it was answered with where it lives; null while it wasn't. */
  readonly #standingAnswered = $derived.by(() => {
    const item = this.#standing?.item;
    if (!item) {
      return null;
    }
    const said = answeredIn(item, this.choicesOf(item));
    if (said === null) {
      return null;
    }
    return { id: parkedId(item), item, said };
  });
  /** Its words, one string, so the beat starts once per answer and not on every change of the doc. */
  readonly #standingAnsweredKey = $derived(
    this.#standingAnswered
      ? `${this.#standingAnswered.id}\n${this.#standingAnswered.said}`
      : null
  );

  /** The choices of `item`'s artifact as the doc held here says them, else as the hub listed them. */
  choicesOf = (item: ParkedItem): Record<string, ChoiceEntry> =>
    this.held?.artifactId === item.artifact.id ? this.held.choices : {};

  /** Every item artifact `artifactId` holds, each as it stands now: the transcript's record. */
  of = (artifactId: string): ParkedItem[] =>
    this.items.filter((item) => item.artifact.id === artifactId);

  /** The session's own list, every pick in it: the page's server load's until the pane's own read lands. */
  readonly #own = (): ParkedItem[] | undefined =>
    parkedStore.itemsOf(this.#input.instanceId()) ?? this.#input.served;

  constructor(input: ParkedQueueInput) {
    this.#input = input;
    // Its list, and that of each delegate whose picks it parks: kept while
    // the pane stands, read while it is on screen.
    $effect(() =>
      holdParked([input.instanceId(), ...(input.others?.() ?? [])])
    );
    $effect(() => {
      if (!input.onScreen()) {
        return;
      }
      needsStore.questionsMoved();
      readParked(input.instanceId());
    });
    $effect(() => {
      const others = input.others?.() ?? [];
      if (!input.onScreen()) {
        return;
      }
      needsStore.questionsMoved();
      for (const id of others) {
        readParked(id);
      }
    });
    // The doc of the item the composer stands at, held while it does, from
    // the session that holds it.
    $effect(() => {
      const held = this.#heldArtifact;
      if (!held) {
        return;
      }
      const [instanceId = "", artifactId = ""] = held.split("\n");
      this.held = { artifactId, choices: {} };
      const doc = joinArtifact(
        instanceId,
        artifactId,
        (view) => {
          if (this.held?.artifactId === artifactId) {
            this.held = { artifactId, choices: view.choices };
          }
        },
        () => undefined,
        () => undefined
      );
      this.#doc = doc;
      return () => {
        doc.destroy();
        if (this.#doc === doc) {
          this.#doc = null;
        }
      };
    });
    // Answered where it lives while it stands here: said for a beat, then gone.
    $effect(() => {
      if (this.#standingAnsweredKey === null) {
        return;
      }
      const answered = untrack(() => this.#standingAnswered);
      if (!answered || untrack(() => this.#touched.has(answered.id))) {
        return;
      }
      this.elsewhere = answered;
      const beat = setTimeout(() => {
        parkedStore.answered(answered.item);
        this.elsewhere = null;
      }, ELSEWHERE_MS);
      return () => clearTimeout(beat);
    });
  }

  /** What the composer says of `item` answered where it lives; null while it isn't. */
  elsewhereOf = (item: ParkedItem): string | null =>
    this.elsewhere?.id === parkedId(item) ? this.elsewhere.said : null;

  /** A direction of `item` picked here, by its key: its graph's `picked`, as the head's Pick writes it; a sentence when it was not kept. */
  pick = (item: ParkedItem, key: string): string | null => {
    this.#touched.add(parkedId(item));
    // A write kept answers null: only a doc not held yet is "joining".
    const doc = this.#docOf(item);
    return doc ? doc.keep("picked", key) : parkedWords.joining;
  };

  /** A card of `item` picked or noted here, as its page's option and note write it, or its page's dials turned here, under their own key; a sentence when it was not kept. */
  choose = (
    item: ParkedItem,
    card: string,
    change: { options: string[] } | { note: string } | { value: unknown }
  ): string | null => {
    const doc = this.#docOf(item);
    if ("value" in change) {
      return doc ? doc.keep(card, change.value) : parkedWords.joining;
    }
    this.#touched.add(parkedId(item));
    return doc ? doc.choose(card, change) : parkedWords.joining;
  };

  /**
   * `item` answered here in the person's own words, with no pick: kept on
   * its artifact as its graph's head or its page's card would keep an
   * answer, which tells its session as a pick does; a sentence when it was
   * not kept.
   */
  answerInWords = (item: ParkedItem, words: string): string | null => {
    this.#touched.add(parkedId(item));
    const doc = this.#docOf(item);
    return doc ? doc.answerInWords(keyOf(item), words) : parkedWords.joining;
  };

  /** The doc held here when it is `item`'s artifact's; null while none is. */
  readonly #docOf = (item: ParkedItem): ArtifactDoc | null =>
    this.held?.artifactId === item.artifact.id ? this.#doc : null;

  /** `item` answered here: it leaves the queue now. */
  answered = (item: ParkedItem): void => {
    parkedStore.answered(item);
    detach(endAskDrafts([parkedId(item)]), "end the pick's draft");
  };
}

/** The context the transcript finds its session's queue under. */
const PARKED = "cawco-parked";

/** The pane's queue, for the transcript under it. */
export const provideParked = (queue: ParkedQueue): void => {
  setContext(PARKED, queue);
};

/** The queue of the pane this transcript stands in; none outside one. */
export const parkedHere = (): ParkedQueue | undefined =>
  getContext<ParkedQueue | undefined>(PARKED);
