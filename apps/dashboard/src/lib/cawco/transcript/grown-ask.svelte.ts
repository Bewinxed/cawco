/**
 * A parked ask (a permission, a question) is the composer itself while it
 * waits. The composer grows up out of its pill into the ask's
 * card: the shape the recall wheel and a queued edit grow (grown.ts), its
 * sides straight and its top solid, since an ask has no rows leaning back
 * and no oldest row fading out. What stands over the pill (the delegate
 * tray, the plan's ring, the suggestion chips, an offer) steps
 * aside while it is up, so nothing covers it, and so do the pill's own
 * controls and the attachments: the only controls in the composer are the
 * ask's. The card stands on the shell's foot, over the pill, so no empty
 * band is left under it; the shape keeps the pill's measured height as its
 * foot and reaches the rest of the card's height above it. The draft stays
 * in the field, unseen and untouched. Answered, dismissed or withdrawn, the
 * ask folds back into the pill and the draft and its attachments are as they
 * were;
 * the next ask waiting takes its place in the grown shape without folding,
 * its parts staggering in again.
 *
 * A question the reader has minimized (minimized-asks.svelte.ts) is not
 * grown: the shape folds back into the pill exactly as for an answer, the
 * tray row and the pill's controls come back, and the question stands as a
 * one-line bar over the tray row (`asked`) until the bar is pressed, when
 * the composer grows into it again. Nothing is answered either way: the
 * ask stays parked on the hub, as it does on iOS, where the pill stays
 * writable under a parked card. A finger folds it too, pulling the card
 * down (`swipe`): the shape's top goes with the card (GrownShape `sink`)
 * as far as the top of the bar it leaves, where the fold takes it on.
 */

import type { ChoiceEntry } from "@cawco/core/choices";
import {
  type ParkedDirection,
  type ParkedItem,
  type ParkedPick,
  parkedId,
} from "@cawco/core/parked";
import { questionsOf } from "@cawco/core/question";
import type { PermissionResult } from "@cawco/core/session-messages";
import { flushSync, type Snippet, tick, untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import type { GrowChange } from "#lib/platform/motion/grow-cut.js";
import { track } from "#lib/platform/track.js";
import { minimizedAsks } from "../minimized-asks.svelte";
import type { PendingPermission } from "../stores/sessions.svelte";
import { askSize } from "./ask-size.svelte";
import type { ComposerDraft } from "./composer-draft.svelte";
import { GrownShape, layoutScale, measureShape } from "./grown";
import { type Standing, swipeAway } from "./grown-swipe";

/** What every ask parked on a composer carries. */
interface AskCommon {
  /** It waited before the page came, which is still arriving: it stands as its bar until the page knows whether it folds here. */
  arriving?: boolean;
  /** Who asks, as the conversation names its agent ("Caw" in a project's conversation). */
  asker: string;
  /** The asks waiting behind this one, by their ids (`askIdOf`). */
  behind: readonly string[];
}

/**
 * A pick the session put to the person outside a tool call (core
 * parked.ts): a design's directions or a decision card, answered in the
 * composer as where it lives (ParkedPrompt) or in the person's own words.
 * It folds to its bar as a question does.
 */
export interface ParkedAsk extends AskCommon {
  /** Its artifact's choices as its doc holds them now. */
  choices: Record<string, ChoiceEntry>;
  /** A direction of a pick, drawn from its design's build (DirectionDrawing). */
  drawing: Snippet<[ParkedPick, ParkedDirection]>;
  /** Picked where it lives while it stood here: what, said before it folds. */
  elsewhere: string | null;
  item: ParkedItem;
  kind: "parked";
  onanswered: () => void;
  onchoose: (
    card: string,
    change: { options: string[] } | { note: string }
  ) => string | null;
  /**
   * Its design opened at full size on its graph, at direction `key` (none:
   * as it stands), on the panel of the conversation the composer writes to,
   * whichever session made the design: the card's open and each option's
   * expand. Why it was not opened, in words, else null.
   */
  onopen: (key: string | null) => Promise<string | null>;
  onpick: (file: string) => string | null;
  /** Answered in the person's own words, with no pick; a sentence when it was not kept. */
  onwords: (words: string) => string | null;
}

/**
 * A permission or a question the session's turn is parked on: the
 * composer grows into it until it is answered or withdrawn.
 */
export interface PermissionAsk extends AskCommon {
  kind?: "permission";
  /** Submits its answer; the id of the command it went out as (Prompt). */
  onanswer: (result: PermissionResult) => string | null;
  /**
   * A browser ask taken over from here that a delegate asked: the hub
   * opened the browser in that delegate's panel, and this takes the
   * person there (Prompt).
   */
  ontaken?: () => void;
  request: PendingPermission;
}

/**
 * The ask a conversation has parked on its composer, the first of those
 * waiting: the composer grows into it until it is answered or withdrawn.
 */
export type ComposerAsk = PermissionAsk | ParkedAsk;

/** An ask's id, one per ask whatever its kind: what its minimize and its place in the run name it by. */
export const askIdOf = (ask: ComposerAsk): string =>
  ask.kind === "parked" ? parkedId(ask.item) : ask.request.requestId;

/** What an ask asks, in one line: its bar's words while it is minimized. */
export const askSummaryOf = (ask: ComposerAsk): string => {
  if (ask.kind === "parked") {
    return ask.item.kind === "directions"
      ? ask.item.ask
      : ask.item.card.question;
  }
  const [first] = questionsOf(ask.request.toolName, ask.request.input) ?? [];
  return first?.question || first?.header || ask.request.presentation.summary;
};

export interface GrownAskParts {
  /** The ask parked on this conversation, which the composer grows into; none with none. */
  ask: () => ComposerAsk | null;
  /** The whole dock: the column the ask stands in. */
  dock: () => HTMLElement | undefined;
  draft: () => ComposerDraft;
  field: () => HTMLDivElement | null;
  /** The height of what stands over the ask (the recap of the person's return): room it leaves free. */
  over: () => number;
  pill: () => HTMLFormElement | undefined;
  /** What else grows out of the pill puts itself away: the ask has it. */
  putAway: () => void;
  shell: () => HTMLElement | undefined;
}

/**
 * The dock's foot on its way with a keyboard's fall (design.css
 * `[data-safe-bottom]`, its inset easing back on the keyboard's curve; a
 * rise is taken at once and runs none): the transition, while it runs.
 */
function footFalling(dock: HTMLElement): CSSTransition | undefined {
  return dock
    .getAnimations()
    .find(
      (one): one is CSSTransition =>
        one instanceof CSSTransition &&
        one.transitionProperty === "--safe-bottom"
    );
}

/** How far the dock's foot still has to fall on `falling`, in the layout's px: the transition's end less where it stands. */
function fallLeft(dock: HTMLElement, falling: CSSTransition): number {
  const { effect } = falling;
  const end =
    effect instanceof KeyframeEffect
      ? effect.getKeyframes().at(-1)?.["--safe-bottom"]
      : undefined;
  const now = getComputedStyle(dock).getPropertyValue("--safe-bottom");
  const left = Number.parseFloat(String(end)) - Number.parseFloat(now);
  return Number.isFinite(left) ? Math.min(0, left) : 0;
}

export class GrownAsk {
  /** The minimized question's bar. */
  askedChip = $state<HTMLButtonElement>();
  /** The ask the shape holds: it trails `ask` while one changes into the next. */
  drawnAsk = $state<ComposerAsk | null>(null);
  /** Grown, or growing, into an ask: what stands over the pill steps aside. */
  askRaised = $state(false);
  /** Whether what stands in the shape is up. */
  askShown = $state(false);
  /**
   * The grown shape's measures: the pill's height (the shape's foot, which
   * the card stands on, following the pill as the draft under the card
   * gains and gives up lines), how far over it the card reaches, the pane's
   * column over the pill, and the room the card has in it.
   */
  askBox = $state<{
    base: number;
    column: number;
    ext: number;
    max: number;
    /**
     * A keyboard was up as the room was taken: the card takes the whole room
     * over the pill (`--pane-share`, Composer), the person answering. At its
     * share of the column it stood about 200px tall over an iPhone's
     * keyboard, its question and options scrolled out under its head. Taken
     * with the room, so it changes as the pill comes to stand on the keys or
     * once it is down, and not on the focus, frames before the keys come.
     */
    whole: boolean;
  } | null>(null);
  askPanel = $state<HTMLElement>();
  readonly #parts: GrownAskParts;
  /** The questions the parked ask puts, if it is a question. */
  readonly askQuestions = $derived.by(() => {
    const ask = this.#parts.ask();
    return ask && ask.kind !== "parked"
      ? questionsOf(ask.request.toolName, ask.request.input)
      : null;
  });
  /** The parked ask can fold to its bar: a question, or a pick parked here. */
  readonly askParks = $derived.by(
    () => !!this.askQuestions || this.#parts.ask()?.kind === "parked"
  );
  /** The parked ask stands as its bar: the reader minimized it here, or the page it waited for is still arriving (`arriving`). */
  readonly minimized = $derived.by(() => {
    const ask = this.#parts.ask();
    return !!(
      ask &&
      this.askParks &&
      (ask.arriving || minimizedAsks.has(askIdOf(ask)))
    );
  });
  /** The ask the composer grows into: the parked one, unless it is minimized. */
  readonly grownAsk = $derived.by(() =>
    this.minimized ? null : this.#parts.ask()
  );
  /** The composer is an ask, from its growth until its fold has landed. */
  readonly askOpen = $derived(!!this.drawnAsk);
  readonly askId = $derived(this.grownAsk ? askIdOf(this.grownAsk) : null);
  readonly askPlace = $derived.by(() => {
    const { grownAsk, drawnAsk } = this;
    return grownAsk && drawnAsk && askIdOf(drawnAsk) === askIdOf(grownAsk)
      ? {
          at: this.#parts.draft().askRun + 1,
          of: this.#parts.draft().askRun + 1 + grownAsk.behind.length,
        }
      : null;
  });
  /** How high the grown ask stands over the composer's foot; 0 with none up. */
  readonly askRise = $derived(
    this.askRaised && this.askBox ? this.askBox.base + this.askBox.ext : 0
  );
  #askShape: GrownShape | null = null;
  /** The newest change of ask; an older one still landing leaves it be. */
  #askTurn = 0;
  /** A growth asked whose card has not stood up yet: the pill's measures it grew from, and its turn ({@link #landGrowth}). */
  #growing: {
    size: ReturnType<typeof measureShape>["size"];
    turn: number;
  } | null = null;
  /**
   * A swipe down on the card minimizes it (grown-swipe.ts): on
   * the card of an ask that folds to its bar (Prompt, ParkedPrompt). A
   * scroller in it not at its top keeps the finger.
   */
  readonly swipe = swipeAway({
    dismiss: () => {
      this.#handFolded = true;
      this.minimizeAsk();
    },
    scrolls: true,
    standing: () => this.#standing(),
  });
  /** The card last minimized was folded down to its bar's place by a hand. */
  #handFolded: boolean;
  /** The field had the keys when the ask came up: it has them back after. */
  #askRefocus: boolean;

  constructor(parts: GrownAskParts) {
    this.#parts = parts;
    this.#askRefocus = false;
    this.#handFolded = false;

    $effect(() => {
      const id = this.askId;
      if (!(parts.shell() && parts.pill() && parts.field())) {
        return;
      }
      untrack(() => {
        const drawn = this.drawnAsk ? askIdOf(this.drawnAsk) : null;
        if (id === drawn && (id === null || this.askRaised)) {
          return;
        }
        this.#askTurn += 1;
        this.#countRun();
        const { grownAsk } = this;
        if (!grownAsk) {
          // Minimized, the question folds away but is still parked: the
          // keys stay where the reader put them, on the bar.
          if (this.minimized) {
            this.#askRefocus = false;
          }
          this.#foldAsk(this.#askTurn);
        } else if (this.drawnAsk) {
          this.#switchAsk(grownAsk, this.#askTurn);
        } else {
          this.#growAsk(grownAsk, this.#askTurn);
        }
      });
    });

    // The card grows (a disclosure opened, a refusal said under its buttons)
    // and the window resizes: the shape follows.
    $effect(() => {
      const node = this.askPanel;
      if (!node) {
        return;
      }
      // A card drawn after the tick its growth waited: it stands up now.
      untrack(() => this.#landGrowth());
      // In the next frame (frameObserver): the fit eases the shape to the
      // card over --duration-base, which resizes it.
      const sizes = frameObserver(() => {
        if (this.askRaised) {
          // Under the person's drag (AskGrips) the shape is the card's
          // edge, one to one: eased, it trailed the grip.
          this.#fitAsk(askSize.dragging ? 0 : dur("--duration-base"));
        }
      });
      sizes.observe(node);
      const remeasure = () => {
        const dockEl = this.#parts.dock();
        if (this.askBox && !(dockEl && footFalling(dockEl))) {
          Object.assign(this.askBox, this.#askRoom(this.askBox.base));
        }
      };
      window.addEventListener("resize", remeasure);
      return () => {
        sizes.disconnect();
        window.removeEventListener("resize", remeasure);
      };
    });

    // A grip the person holds sets the card's height (AskGrips): the shape
    // takes it in the same frame, as the event's effects flush, so its edge
    // is the card's under the pointer. Heard from the card's resize, it
    // stood a frame behind.
    $effect(() => {
      track(askSize.height, askSize.read);
      untrack(() => {
        if (this.askRaised && askSize.dragging) {
          this.#fitAsk(0);
        }
      });
    });

    // What stands over the ask comes, goes or changes height, or a keyboard
    // comes, goes or is typed in by another field (the pill rides it,
    // platform/keyboard.svelte.ts): the ask's room is what they leave.
    let overlap = untrack(() => softKeyboard.overlap);
    $effect(() => {
      parts.over();
      track(softKeyboard.focused);
      const now = softKeyboard.overlap;
      const rose = now !== overlap && untrack(() => softKeyboard.rising);
      overlap = now;
      untrack(() => this.#takeRoom(rose));
    });

    $effect(() => () => {
      this.#askShape?.remove();
      this.#askShape = null;
    });
  }

  /**
   * The run's count goes on by one as the ask taken up last is done: it no
   * longer waits, up front or behind. One that only stepped back for another
   * (a row of what waits pressed, a newer one over a folded one) still does,
   * and is counted when it is answered.
   */
  #countRun(): void {
    const ask = this.#parts.ask();
    const draft = this.#parts.draft();
    const up = ask ? askIdOf(ask) : null;
    const last = draft.askTaken;
    if (ask && last !== null && last !== up && !ask.behind.includes(last)) {
      draft.askRun += 1;
    }
    draft.askTaken = up;
  }

  async minimizeAsk(): Promise<void> {
    const ask = this.#parts.ask();
    if (!ask) {
      return;
    }
    // Keys that were in the card follow it onto its bar; a finger's swipe
    // leaves focus where it was, so no ring is drawn under a touch.
    const keys = !!this.askPanel?.contains(document.activeElement);
    minimizedAsks.set(askIdOf(ask), true);
    await tick();
    if (keys) {
      this.askedChip?.focus();
    }
  }

  /** The shape the card under the hand stands in; its own fold or the next ask takes it from there. */
  #standing(): Standing | null {
    const shape = this.#askShape;
    const shell = this.#parts.shell();
    const panel = this.askPanel;
    if (!(shape && shell && panel && this.askRaised)) {
      return null;
    }
    const style = getComputedStyle(shell);
    return {
      height: () => panel.offsetHeight,
      // The row the bar adds to the pill, with the step under it.
      leaves:
        Number.parseFloat(style.getPropertyValue("--spacing-row-compact")) +
        Number.parseFloat(style.getPropertyValue("--spacing-items")),
      refit: () => this.#fitAsk(dur("--duration-base"), true),
      shape,
      stands: () => this.#askShape === shape && this.askRaised,
    };
  }

  /** How long the card minimized now still covers the bar's place, ms: its whole fold, none once a hand has folded it there. */
  get foldLeft(): number {
    return this.#handFolded ? 0 : dur("--duration-slow");
  }

  restoreAsk(): void {
    const ask = this.#parts.ask();
    if (ask) {
      minimizedAsks.set(askIdOf(ask), false);
    }
  }

  /**
   * The pill grew or shrank under the card on its cut's run (a line the
   * draft gained or gave up as it is typed): the shape and the card it
   * clips take the change on the same frames (GrownShape `glideBase`), the
   * card laid out at the taller of the two heights while it glides, then
   * at the pill's, and its room gives up what the pill took.
   */
  followPill(change: GrowChange): void {
    const shape = this.#askShape;
    const box = this.askBox;
    if (!(shape && box && this.askRaised)) {
      return;
    }
    box.base = Math.max(change.from, change.to);
    Object.assign(box, this.#askRoom(change.to));
    shape.glideBase(change, () => {
      if (this.askBox && this.#askShape === shape) {
        this.askBox.base = change.to;
      }
    });
  }

  /**
   * The pill laid out at a height no cut drew (the window narrowing, less
   * motion, a chip row coming): the card stands on its top at once.
   */
  pillLaid(base: number): void {
    const shape = this.#askShape;
    const box = this.askBox;
    if (!(shape && box && this.askRaised)) {
      return;
    }
    if (Math.abs(base - box.base) > 0.5) {
      box.base = base;
      shape.base = base;
    }
    Object.assign(box, this.#askRoom(base));
  }

  /**
   * The pane's column over a pill `base` tall, and the room in it the ask
   * can stand in, under the pane's top and what stands over the ask, which
   * takes half of it at most: from the pill's foot (the shell's, the pill standing last in it),
   * so it holds while the pill is drawn at another height than it is laid
   * out at. Where the pill stands now, or `left` px (less than 0) from where
   * it is to fall.
   */
  #askRoom(
    base: number,
    left = 0
  ): { column: number; max: number; whole: boolean } {
    const dockEl = this.#parts.dock();
    const shell = this.#parts.shell();
    const whole = softKeyboard.up;
    if (!(dockEl && shell)) {
      return { column: 0, max: 0, whole };
    }
    const gap = Number.parseFloat(
      getComputedStyle(shell).getPropertyValue("--spacing-sections")
    );
    const { top } = dockEl.getBoundingClientRect();
    // In the layout's px: the panel may still be rising out of its scale.
    const foot =
      (shell.getBoundingClientRect().bottom - top) / layoutScale(shell) - left;
    const column = Math.max(0, foot - base);
    const room = Math.max(0, column - gap);
    return {
      column,
      max: room - Math.min(this.#parts.over(), room / 2),
      whole,
    };
  }

  /**
   * What stands over the ask left it another room (the recap put away, a
   * keyboard come or gone): the card is laid out in it and the shape sets
   * out for its height before the frame is drawn, on the clock what stood
   * over it goes on. Heard from the card's own resize instead, a frame
   * later, the card stood a frame past its shape's top, and the rows under
   * it moved twice.
   *
   * A keyboard's rise lifts the pill in one step, and the card takes its new
   * room in that step too: glided from the height it had, its top stood
   * 242px over its rest, over the top bar, until the glide caught up. A
   * keyboard's fall eases the pill down, and the card rides it (`#rideFall`).
   */
  async #takeRoom(rose: boolean): Promise<void> {
    const box = this.askBox;
    const dockEl = this.#parts.dock();
    if (!(box && dockEl)) {
      return;
    }
    const turn = this.#askTurn;
    const ride = Symbol("room");
    this.#ride = ride;
    const falling = footFalling(dockEl);
    // Out of the effect that heard it, where nothing may be flushed, and in
    // its frame still: `tick` waits for the next one.
    await Promise.resolve();
    if (ride !== this.#ride) {
      return;
    }
    if (falling && turn === this.#askTurn && this.askRaised) {
      this.#rideFall(dockEl, falling, ride);
      return;
    }
    Object.assign(box, this.#askRoom(box.base));
    flushSync();
    if (turn === this.#askTurn && this.askRaised) {
      this.#glideAsk(rose ? 0 : dur("--duration-slow"));
    }
  }

  /** The newest take of the room: an older one still riding a fall lets go. */
  #ride: symbol | null = null;

  /**
   * The pill falls with the keyboard on the keyboard's curve (the dock's
   * `--safe-bottom` transition), and the card goes from the height it stood
   * at over the keys to the one it comes to rest at in step with it, frame
   * by frame on the frames the pill is drawn in: its height the pill's share
   * of the way between the two, so its top goes straight from where it stood
   * to where it rests and never past the room the pill leaves it. Laid out
   * at its resting height as the fall began, it stood with the pill still
   * over the keys' place, its title at -18px, 62px over the top bar's foot,
   * for 120ms; ridden down at its height over the keys and grown once the
   * pill was down, it went 111px past its rest and came back up in one
   * frame (27.2 Simulator, 2026-12-18). The share of the column goes with
   * the room it comes to, at the end.
   */
  #rideFall(dockEl: HTMLElement, falling: CSSTransition, ride: symbol): void {
    const box = this.askBox;
    const panel = this.askPanel;
    const shape = this.#askShape;
    const pill = this.#parts.pill();
    if (!(box && panel && shape && pill) || shape.sunk) {
      return;
    }
    // The pill's own top, which goes down by what the fall has left
    // whichever way the dock is laid out (a floating dock's top stays at
    // the shell's top and only its foot moves).
    const scale = layoutScale(dockEl);
    const left = fallLeft(dockEl, falling);
    const from = pill.getBoundingClientRect().top;
    const to = from - left * scale;
    const was = box.ext;
    const rest = this.#askRoom(box.base, left);
    // Its height at rest, laid out once in the room it comes to; then back
    // to the height it stands at, before anything is drawn.
    Object.assign(box, rest);
    flushSync();
    const lands = panel.offsetHeight;
    Object.assign(box, { max: was, whole: true });
    flushSync();
    const stand = (ext: number) => {
      box.ext = ext;
      shape.glideExt(
        { easing: ease("--ease-keyboard"), from: shape.ext, ms: 0, to: ext },
        panel
      );
    };
    const step = () => {
      if (ride !== this.#ride || !this.askRaised || shape.sunk) {
        return;
      }
      const over = falling.playState !== "running" || Math.abs(to - from) < 0.5;
      if (over) {
        Object.assign(box, rest);
        flushSync();
        stand(panel.offsetHeight);
        return;
      }
      const at = pill.getBoundingClientRect().top;
      const k = Math.min(1, Math.max(0, (at - from) / (to - from)));
      box.max = was + (lands - was) * k;
      flushSync();
      stand(panel.offsetHeight);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** The shape goes to the height the card was just laid out at, its words with its top edge (GrownShape `glideExt`). */
  #glideAsk(ms: number): void {
    const panel = this.askPanel;
    const shape = this.#askShape;
    // In a hand, the card's new height is taken as the hand lets it go.
    if (!(panel && shape && this.askBox) || shape.sunk) {
      return;
    }
    const to = panel.offsetHeight;
    if (Math.abs(to - this.askBox.ext) < 0.5) {
      return;
    }
    this.askBox.ext = to;
    shape.glideExt(
      { easing: ease("--ease-drawer"), from: shape.ext, ms, to },
      panel
    );
  }

  /** The shape takes the card's height, from wherever it is drawn. */
  #fitAsk(ms: number, force = false): void {
    if (!(this.#askShape && this.askPanel && this.askBox)) {
      return;
    }
    const ext = this.askPanel.offsetHeight;
    if (
      !force &&
      (this.#askShape.sunk || Math.abs(ext - this.askBox.ext) < 0.5)
    ) {
      return;
    }
    this.askBox.ext = ext;
    this.#askShape.morphTo(1, ext, ms);
  }

  async #growAsk(next: ComposerAsk, turn: number): Promise<void> {
    const { field, pill, shell } = this.#parts;
    const shellEl = shell();
    const pillEl = pill();
    const fieldEl = field();
    if (!(shellEl && pillEl && fieldEl)) {
      return;
    }
    // Every size first, before anything is written: one layout per growth.
    const { size } = measureShape(shellEl, pillEl, fieldEl);
    const room = this.#askRoom(size.base);
    // What else grows out of the pill puts itself away: the ask has it.
    this.#parts.putAway();
    if (document.activeElement === fieldEl) {
      this.#askRefocus = true;
      fieldEl.blur();
    }
    // A run goes on through a minimize and a composer drawn again: the
    // card stood up again is the same question, at the same place in the
    // same run ("2 of 3", never "1 of 2" on its way back up), its count
    // kept by its conversation's draft.
    this.askBox = { base: size.base, ext: 0, ...room };
    this.drawnAsk = next;
    this.askRaised = true;
    this.#handFolded = false;
    this.#growing = { size, turn };
    await tick();
    this.#landGrowth();
  }

  /**
   * The growth under way stands up once its card is drawn: in the tick
   * after it was asked, or, where the card's parts load first (the fleet's
   * module, a parked pick's directions), as its panel comes
   * (`askPanel`'s effect). Landed only after the tick, a card drawn later
   * left the composer stepped aside for a card never shown: the composer
   * gone, and the pick with it.
   */
  #landGrowth(): void {
    const growing = this.#growing;
    const shellEl = this.#parts.shell();
    if (!(growing && this.askPanel && this.askBox && shellEl)) {
      return;
    }
    this.#growing = null;
    const { size, turn } = growing;
    if (turn !== this.#askTurn) {
      return;
    }
    // The card stands on the pill: the shape rises by its whole height.
    const ext = this.askPanel.offsetHeight;
    this.askBox.ext = ext;
    const shape = new GrownShape(shellEl, size, ext, {
      taper: false,
      fade: false,
    });
    this.#askShape = shape;
    // The card comes up from inside the shape, never above its edge.
    shape.clip(this.askPanel, () => ({
      left: 0,
      bottom: this.askBox?.base ?? 0,
      height: this.askBox?.ext ?? 0,
    }));
    shape.morphTo(1, ext, dur("--duration-slow"));
    // Partway up, once there is room for it.
    setTimeout(
      () => {
        if (turn === this.#askTurn) {
          this.askShown = true;
        }
      },
      motionOk.current ? dur("--duration-fast") : 0
    );
  }

  /** The next ask waiting takes the shape's place, grown: no fold between. */
  async #switchAsk(next: ComposerAsk, turn: number): Promise<void> {
    const same = !!this.drawnAsk && askIdOf(this.drawnAsk) === askIdOf(next);
    this.askRaised = true;
    this.#handFolded = false;
    if (!same) {
      this.askShown = false;
      if (motionOk.current) {
        await new Promise((done) => setTimeout(done, dur("--duration-base")));
      }
      if (turn !== this.#askTurn) {
        return;
      }
      this.drawnAsk = next;
      await tick();
      if (turn !== this.#askTurn) {
        return;
      }
    }
    if (this.askBox) {
      Object.assign(this.askBox, this.#askRoom(this.askBox.base));
    }
    this.#fitAsk(dur("--duration-base"), true);
    this.askShown = true;
  }

  /** Answered, dismissed or withdrawn: back into the pill. */
  async #foldAsk(turn: number): Promise<void> {
    this.#growing = null;
    this.askShown = false;
    this.askRaised = false;
    const shape = this.#askShape;
    if (shape) {
      // It folds into the pill as it stands now (a long draft folded to its
      // first line as the field let the keys go): the foot takes the pill's
      // height and the reach the rest, so the outline holds still meanwhile.
      const pill = this.#parts.pill();
      if (pill) {
        const base = pill.offsetHeight;
        shape.ext += shape.base - base;
        shape.base = base;
      }
      await shape.morphTo(0, shape.ext, dur("--duration-slow"));
    }
    if (turn !== this.#askTurn) {
      return;
    }
    shape?.remove();
    this.#askShape = null;
    this.drawnAsk = null;
    this.askBox = null;
    // Minimized, the run is put down, not ended: its asks still wait.
    if (!this.minimized) {
      this.#parts.draft().askRun = 0;
    }
    if (this.#askRefocus) {
      this.#askRefocus = false;
      // Once the field's label is no longer inert: focus does not land in
      // an inert subtree, and the draft would stay folded to its first line.
      await tick();
      if (turn !== this.#askTurn) {
        // Another ask came up meanwhile: its fold gives the keys back.
        this.#askRefocus = true;
        return;
      }
      this.#parts.field()?.focus();
    }
  }
}
