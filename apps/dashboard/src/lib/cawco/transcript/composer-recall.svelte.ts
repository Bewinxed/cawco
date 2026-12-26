/**
 * Recall: what you sent, rolled up on a wheel over the pill (↑, or a held
 * press on a touch screen). The wheel's shape grows out of the pill; the
 * pill's buttons fold into a deck while it is up, and its pick lands in the
 * field, which fits it on the wheel's fold.
 */
import { traitsOf } from "@cawco/core/harness/traits";
import { tick, untrack } from "svelte";
import { newId } from "#lib/platform/id.js";
import {
  CURVE,
  dur,
  easeDrawer,
  motionOk,
} from "#lib/platform/motion/curves.svelte.js";
import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
import { track } from "#lib/platform/track.js";
import type MentionField from "../find/MentionField.svelte";
import type { ComposerDraft } from "./composer-draft.svelte";
import type { ComposerFleet } from "./composer-parts";
import type {
  ComposerStack,
  OpenedOutline,
  OpenedSurface,
} from "./composer-stack.svelte";
import { fieldClock } from "./field-flight.svelte";
import { measureShape } from "./grown";
import { sentByReader } from "./recall";

/** One of the pill's buttons, where it stands in the deck. */
interface DeckPlace {
  card: HTMLElement;
  o: number;
  x: number;
}

/**
 * Where each of the pill's buttons stands in the deck they fold into
 * while the wheel is up, read before anything is written: Send where it
 * is, the one glyph the slot shows; each one before it slides under Send
 * as it fades out, so nothing of it shows behind Send once folded. With
 * reduced motion nothing slides: the ones behind fade out where they
 * stand. Returns each button's place, and where the deck starts (`deck`,
 * Send's leading edge) and where its first button stands now (`start`),
 * from the shell's inline start.
 */
function foldDeck(
  row: HTMLElement,
  from: number
): { deck: number; start: number; places: DeckPlace[] } {
  const cards = [...row.children]
    .filter((card): card is HTMLElement => card instanceof HTMLElement)
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0)
    .reverse();
  const [front] = cards;
  if (!front) {
    const none = Number.POSITIVE_INFINITY;
    return { deck: none, start: none, places: [] };
  }
  const slide = motionOk.current;
  const centre = front.box.left + front.box.width / 2;
  const places = cards.map(({ card, box }, i) => ({
    card,
    x: slide ? centre - (box.left + box.width / 2) : 0,
    o: Number(i === 0),
  }));
  const deck = front.box.left - from;
  const first = (cards.at(-1)?.box.left ?? front.box.left) - from;
  return { deck, start: slide ? first : deck, places };
}

/** What the session being written to holds, as the sessions store reads it. */
type Recalled = ReturnType<ComposerFleet["sessionsStore"]["session"]> | null;

export interface ComposerRecallParts {
  /** The `/` menu is put away: the wheel's opening closes it. */
  dismissMenu: () => void;
  draft: () => ComposerDraft;
  field: () => HTMLDivElement | null;
  /** The field's one-line height. */
  floor: () => number;
  /** Whether a draft of this height folds to its first line while the field is not written in. */
  folds: (whole: number) => boolean;
  mentionField: () => ReturnType<typeof MentionField> | undefined;
  pill: () => HTMLFormElement | undefined;
  /** The session being written to, as the sessions store reads it. */
  recalled: () => Recalled;
  /** The conversation whose sent messages the composer recalls. */
  recallOf: () => string | undefined;
  shell: () => HTMLElement | undefined;
  /** The composer's stack, which the wheel stands on in front of every pile. */
  stack: () => ComposerStack;
  /** mod+Enter's send, which the wheel's send is. */
  submit: (cuts: boolean) => void;
}

export class ComposerRecall {
  /**
   * The wheel, while it is up: whether keys reach it from the field (a held
   * press leaves the keyboard down), the composer's text when it came up,
   * and where the caret stood in it.
   */
  recall = $state<{
    keys: boolean;
    text: string;
    caret: [number, number];
    measured: ReturnType<typeof measureShape>;
  } | null>(null);
  /** The pill's buttons, which fold into a deck while the wheel is up. */
  ctrls = $state<HTMLElement>();
  /** The field's box: the draft's row on the wheel. */
  fieldWrap = $state<HTMLElement>();
  wheel = $state<ReturnType<ComposerFleet["RecallWheel"]>>();
  /** ↑ pressed while the wheel was folding: it comes up again once folded. */
  reopen: boolean;
  /** The wheel's row on the field's line, for a screen reader. */
  recallActive = $state<string>();
  /**
   * The wheel is up and not yet folding: the field has no caret, and a
   * pick fits the field on the fold's clock once it is off (`.settling`).
   * The pill's own surface steps aside for as long as the wheel is mounted
   * (`.recalling`): its shape is the composer until it has folded away.
   */
  wheeling = $state(false);
  /**
   * The field's hint fading back in after the wheel has folded away (its
   * timer while it does): it is not drawn while the wheel is up, where it
   * would stand doubled under the row on the line.
   */
  hintBack = $state<ReturnType<typeof setTimeout> | 0>(0);
  readonly recallId = `recall-${newId()}`;
  readonly #parts: ComposerRecallParts;
  /**
   * The wheel as it stands on the composer's stack: in front of every
   * pile, holding the composer until it has folded away; a press outside
   * the composer puts it back to the draft, one on its outline rolls it as
   * a press on its rows does, and a touch it rolls pans no page; an ask
   * arriving leaves it, its keys being the person's.
   */
  readonly #surface: OpenedSurface = {
    holdsTouch: true,
    kind: "recall",
    pointer: (event) => this.wheel?.pointer(event),
    press: (event, outside) => {
      if (outside) {
        this.wheel?.back();
      } else {
        this.wheel?.grab(event);
      }
    },
    putAway: () => this.putAway(),
    stays: true,
  };
  /** The wheel's outline, grown and folded by the stack. */
  readonly outline: OpenedOutline = {
    fold: (base) => this.#parts.stack().fold(this.#surface, base),
    grow: (measure, ext, how) =>
      this.#parts.stack().grow(this.#surface, measure, ext, how),
  };
  /** What the wheel rolls, read only while it is up. */
  readonly sentHere = $derived.by(() => {
    const recalled = this.#parts.recalled();
    return this.recall && recalled ? sentByReader(recalled.messages) : [];
  });
  /** Whose queued sends this harness calls queued, for the wheel's rows. */
  readonly queuedWord = $derived.by(() =>
    traitsOf(this.#parts.recalled()?.harness).queuesSends ? "Queued" : undefined
  );
  /**
   * The buttons folded into the deck, and their motion, while they are, and
   * where the first of them stands unfolded (from the shell's inline start).
   */
  #decked: { places: DeckPlace[]; runs: Animation[]; start: number } | null =
    null;
  /**
   * The deck's leading edge on the move, from the shell's inline start:
   * from `from` to `to` on `run`'s clock, the drawer curve. Every button
   * slides on the same curve, so the first one's edge leads the whole way.
   */
  #deckSlide: { from: number; to: number; run: Animation | null } | null = null;
  /**
   * The field's next fit, while a pick taken off the wheel waits on it
   * (autosize `measured`): it runs in the fit, so whatever moves with the
   * field's new height starts in the frame the height does.
   */
  onFit: ((whole: number) => void) | null = null;

  constructor(parts: ComposerRecallParts) {
    this.#parts = parts;
    this.reopen = false;

    // A composer handed another conversation's draft puts the last one's
    // wheel away at once: what it rolled was that conversation's.
    $effect.pre(() => {
      track(parts.draft());
      untrack(() => this.putAway());
    });
  }

  /** The wheel is put away at once: its deck back, nothing rolling. */
  putAway(): void {
    const was = this.recall;
    this.deckOut(0);
    this.recall = null;
    // Only one that stood: a composer first handed its draft has put none
    // on its stack, which is not made yet.
    if (was) {
      this.#parts.stack().close(this.#surface);
    }
    this.reopen = false;
    this.wheeling = false;
  }

  /**
   * ↑ starts recall only from an empty field or with the caret at its very
   * start, so in a draft it still moves the caret, as a shell's does.
   */
  startsRecall(): boolean {
    const { draft, field, mentionField } = this.#parts;
    if (
      !(this.#parts.recallOf() && field()) ||
      this.recall ||
      draft().lifted ||
      this.#parts.stack().refuses
    ) {
      return false;
    }
    const [from, to] = mentionField()?.selection() ?? [0, 0];
    return from === to && (draft().text === "" || from === 0);
  }

  /**
   * Where the deck's leading edge stands this frame (from the shell's
   * inline start), and whether it has stopped: arithmetic off its motion's
   * clock, no layout read. The wheel's row on the field's line stops short
   * of it at every frame.
   */
  deckAt = (): { at: number; still: boolean } => {
    const slide = this.#deckSlide;
    if (!slide) {
      return { at: Number.POSITIVE_INFINITY, still: true };
    }
    const { run } = slide;
    const ms = Number(run?.effect?.getTiming().duration) || 0;
    const moving = run?.playState === "running" || run?.playState === "paused";
    const t =
      run && moving && ms > 0
        ? Math.min(1, Math.max(0, Number(run.currentTime ?? 0) / ms))
        : 1;
    return {
      at: slide.from + (slide.to - slide.from) * easeDrawer(t),
      still: t >= 1,
    };
  };

  /**
   * The buttons slide under Send on the wheel's own growth, fading as they
   * go: its --duration-slow on the drawer curve. Translate and opacity only, by the
   * Web Animations API, so the buttons' own transitions stay theirs.
   */
  #deckIn(places: DeckPlace[], from: number, to: number): void {
    this.deckOut(0);
    const timing = { duration: dur("--duration-slow"), easing: CURVE.drawer };
    const runs = places.map(({ card, x, o }) => {
      const tucked = { translate: `${x.toFixed(2)}px 0`, opacity: String(o) };
      // Under Send until they fan back out (`deckOut`).
      Object.assign(card.style, tucked);
      // CSS can't: each goes under Send from a place read as it opens, and the wheel reads the run's clock.
      const run = card.animate(
        [{ translate: "0 0", opacity: "1" }, tucked],
        timing
      );
      run.onfinish = () => run.cancel();
      return run;
    });
    this.#decked = { places, runs, start: from };
    this.#deckSlide = { from, to, run: runs.at(-1) ?? null };
  }

  /**
   * They fan back out to their places from wherever they are, on the
   * wheel's fold: its --duration-slow on the drawer curve (`ms`: 0 puts
   * them back at once).
   */
  deckOut(ms = dur("--duration-slow")): void {
    const was = this.#decked;
    this.#decked = null;
    if (!was) {
      return;
    }
    const edge = this.deckAt().at;
    this.#deckSlide = null;
    // Where each one is drawn now, read before the motion that held it goes.
    const from = was.places.map(({ card }) => {
      const style = getComputedStyle(card);
      return {
        translate: style.translate,
        opacity: Number(style.opacity),
      };
    });
    for (const run of was.runs) {
      run.cancel();
    }
    for (const { card } of was.places) {
      for (const property of ["translate", "opacity"]) {
        card.style.removeProperty(property);
      }
    }
    if (ms <= 0) {
      return;
    }
    const runs = was.places.map(({ card }, i) => {
      // CSS can't: it goes on from where it is drawn over its own full time, and the wheel reads the run's clock.
      const run = card.animate([from[i], { translate: "0 0", opacity: 1 }], {
        duration: ms,
        easing: CURVE.drawer,
      });
      run.onfinish = () => run.cancel();
      return run;
    });
    this.#deckSlide = { from: edge, to: was.start, run: runs.at(-1) ?? null };
  }

  openRecall(keys: boolean): void {
    const { draft, field, mentionField, shell, pill } = this.#parts;
    const [fieldEl, shellEl, pillEl] = [field(), shell(), pill()];
    if (
      !(this.#parts.recallOf() && fieldEl && shellEl && pillEl && this.ctrls) ||
      this.recall ||
      draft().lifted ||
      this.#parts.stack().refuses
    ) {
      return;
    }
    // Every size first, before anything is written: one layout per open.
    const measured = measureShape(shellEl, pillEl, fieldEl);
    const deck = foldDeck(this.ctrls, shellEl.getBoundingClientRect().left);
    this.#deckIn(deck.places, deck.start, deck.deck);
    this.recall = {
      keys,
      text: draft().text,
      caret: mentionField()?.selection() ?? [0, 0],
      measured,
    };
    this.#parts.stack().open(this.#surface);
    this.wheeling = true;
    this.#parts.dismissMenu();
    // Keys reach the wheel from the field.
    if (keys) {
      fieldEl.focus();
    }
  }

  /**
   * The wheel's pick, into the field. Its first line stays where the
   * wheel's row stood, the words they share in place, and the field fits
   * it on the wheel's fold (`.settling`): growing, its top carries the
   * further lines up; shrinking, the text stands as low as the line and
   * the field's top comes down to it on the same curve. The caret goes
   * after it once it has landed (`recallDone`). Resolves to the pill's
   * height, fitted.
   */
  recallTake = (text: string): Promise<number> => {
    const { draft, pill } = this.#parts;
    const node = this.#parts.field();
    const was = node?.offsetHeight ?? 0;
    const base = pill()?.offsetHeight ?? 0;
    this.deckOut();
    this.wheeling = false;
    if (!node || text === draft().text) {
      draft().text = text;
      return Promise.resolve(base);
    }
    const fitted = new Promise<number>((done) => {
      this.onFit = (whole) => {
        this.onFit = null;
        const cap =
          Number.parseFloat(getComputedStyle(node).maxHeight) ||
          Number.POSITIVE_INFINITY;
        const next = this.#parts.folds(whole)
          ? this.#parts.floor()
          : Math.min(whole, cap);
        const drop = was - next;
        if (drop > 0.5 && motionOk.current) {
          // CSS can't: it rides the height the field lost, read off the page.
          const ride = node.animate(
            [{ translate: `0 ${drop}px` }, { translate: "0 0" }],
            { duration: fieldClock(node).ms, easing: CURVE.drawer }
          );
          ride.onfinish = () => ride.cancel();
        }
        done(base + next - was);
      };
    });
    draft().text = text;
    return fitted;
  };

  /**
   * Back to the draft, the caret where it was, so a key typed lands there. A
   * held wheel leaves the field alone: a caret set in it focuses it, and the
   * pill takes no hold while the field is written in.
   */
  recallBack = (): void => {
    this.deckOut();
    this.wheeling = false;
    if (this.recall?.keys && this.#parts.field()) {
      this.#parts.mentionField()?.select(...this.recall.caret);
    }
  };

  recallDone = async (send: boolean): Promise<void> => {
    const { draft, mentionField } = this.#parts;
    const was = this.recall;
    const again = this.reopen;
    this.reopen = false;
    this.recall = null;
    this.#parts.stack().close(this.#surface);
    // The field's hint comes back once the rows are gone, never under them.
    clearTimeout(this.hintBack);
    this.hintBack = setTimeout(() => {
      this.hintBack = 0;
    }, dur("--duration-base"));
    await tick();
    const took = was?.text !== draft().text;
    // Back to the draft and asked for again: it comes straight back up. A
    // pick taken or sent stands; the ↑ was too late for it.
    if (again && !took && !send) {
      this.openRecall(was?.keys ?? true);
      return;
    }
    const field = this.#parts.field();
    // Back to the field if you were typing in it, or to edit what you took;
    // a hold put away leaves the keyboard down.
    if (was?.keys || took) {
      field?.focus();
    }
    if (took && field) {
      // The caret after the pick, ready to edit. A pick past the field's
      // ceiling scrolls to its end, gliding rather than jumping there.
      const from = field.scrollTop;
      mentionField()?.select(draft().text.length);
      const to = Math.max(0, field.scrollHeight - field.clientHeight);
      if (to !== from) {
        field.scrollTop = from;
        field.scrollTo({
          top: to,
          behavior: scrollMotion(motionOk.current),
        });
      }
    }
    // The wheel sends only on mod+Enter, so its send is mod+Enter's.
    if (send) {
      this.#parts.submit(true);
    }
  };
}
