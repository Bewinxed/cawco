/**
 * Your queued message, edited in the composer. Its words lift out of their
 * bubble into the field (lift.svelte.ts) while the composer grows one row
 * out of its pill to say so; Enter puts the edit in its place,
 * Esc (or Keep it, on a touch screen) gives the words back as they were.
 * What the field held steps aside meanwhile and comes back after. The
 * edit belongs to its conversation's draft: a switch away leaves it
 * there, and coming back finds it as it was.
 */
import { tick, untrack } from "svelte";
import { felt } from "#lib/platform/feel.svelte.js";
import { failureWords } from "#lib/platform/hub-read.js";
import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
import type MentionField from "../find/MentionField.svelte";
import type { Message, Rows } from "../types";
import type { ComposerDraft } from "./composer-draft.svelte";
import type { ComposerFleet } from "./composer-parts";
import type { ComposerStack, OpenedSurface } from "./composer-stack.svelte";
import { measureShape } from "./grown";
import { opensTurn } from "./rows";

export interface QueuedEditParts {
  /** The agent answering here, by name. */
  agentName: () => string;
  busy: () => boolean;
  draft: () => ComposerDraft;
  field: () => HTMLDivElement | null;
  fleet: () => ComposerFleet | undefined;
  mentionField: () => ReturnType<typeof MentionField> | undefined;
  /** The height the field's whole text takes. */
  natural: () => number;
  onstop: () => void;
  pill: () => HTMLFormElement | undefined;
  /** The session being written to, as the sessions store reads it. */
  recalled: () => { messages: Rows } | null | undefined;
  /** The conversation whose queued message it lifts out of the transcript to edit. */
  recallOf: () => string | undefined;
  /** What stops the send, said over the field. */
  say: (words: string) => void;
  shell: () => HTMLElement | undefined;
  /** The composer's stack, which the edit's row stands on in front of every pile. */
  stack: () => ComposerStack;
}

export class QueuedEdit {
  /** The grown row while a queued message is edited, and where it stands. */
  edit = $state<{
    inset: number;
    base: number;
    row: number;
    shown: boolean;
  } | null>(null);
  editRow = $state<HTMLElement>();
  /** The field's words are flying: it draws them only once they land. */
  wordsLanded = $state(true);
  readonly #parts: QueuedEditParts;
  /**
   * The edit as it stands on the composer's stack: in front of every pile,
   * its row's outline riding the pill's height, put away (its words given
   * back) by the plan or the list of what waits opening, and giving the
   * composer up as its fold starts. An ask arriving leaves it: the person is
   * writing in it.
   */
  readonly #surface: OpenedSurface = {
    kind: "edit",
    putAway: () => {
      if (this.#parts.draft().lifted) {
        this.returnEdit();
      }
    },
    ride: {
      base: () => this.edit?.base ?? 0,
      set: (base) => {
        if (this.edit) {
          this.edit.base = base;
        }
      },
    },
    stays: true,
    yields: true,
  };
  /** The sizes a lift read before it wrote anything, for the row it grows. */
  #liftSizes: ReturnType<typeof measureShape> | null = null;
  /** The flight `wordsLanded` waits for; a newer one owns it. */
  #landingTurn = 0;

  constructor(parts: QueuedEditParts) {
    this.#parts = parts;

    $effect(() => {
      const fleet = parts.fleet();
      const lift = parts.draft().lifted;
      if (!(fleet && lift)) {
        return;
      }
      const message = fleet.sessionsStore
        .session(lift.instanceId)
        ?.messages.find((m) => m.id === lift.id);
      if (!(message && fleet.userTurnActions(message).edit === "queued")) {
        const { readFirst } = fleet.lift;
        untrack(() => this.#settleLift(readFirst(parts.agentName())));
      }
    });

    $effect(() => {
      const fleet = parts.fleet();
      const recallOf = parts.recallOf();
      if (fleet && recallOf) {
        return fleet.lift.writesTo(recallOf);
      }
    });

    // A row asked to lift its message (its Edit, or a tap on touch): the
    // composer writing to that conversation takes it.
    $effect(() => {
      const liftAsk = parts.fleet()?.lift.liftAsk;
      const asked = liftAsk?.message;
      if (!(liftAsk && asked) || asked.instanceId !== parts.recallOf()) {
        return;
      }
      untrack(() => {
        liftAsk.message = null;
        const draft = parts.draft();
        if (draft.lifted?.id !== asked.id) {
          if (draft.lifted) {
            this.returnEdit();
          }
          this.liftQueued(asked);
        }
      });
    });

    $effect(() => {
      const lifting = !!parts.draft().lifted;
      if (!(parts.shell() && parts.pill())) {
        return;
      }
      untrack(() => (lifting ? this.#grow() : this.#fold()));
    });

    $effect(() => {
      const shape = this.#parts.stack().outlineOf(this.#surface);
      if (this.editRow && shape && this.edit) {
        // What it says comes up from inside the shape, never above its edge.
        shape.clip(this.editRow, () => ({
          left: this.edit?.inset ?? 0,
          bottom: this.edit?.base ?? 0,
          height: this.edit?.row ?? 0,
        }));
      }
    });
  }

  /** Your newest message, when it is queued and can still be edited. */
  liftable(): Message | null {
    const messages = this.#parts.recalled()?.messages ?? [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (opensTurn(messages[i])) {
        return this.#parts.fleet()?.userTurnActions(messages[i]).edit ===
          "queued"
          ? messages[i]
          : null;
      }
    }
    return null;
  }

  #landAfter(done: Promise<void> | number): void {
    this.#landingTurn += 1;
    const mine = this.#landingTurn;
    this.wordsLanded = false;
    const land = () => {
      if (this.#landingTurn === mine) {
        this.wordsLanded = true;
      }
    };
    if (typeof done === "number") {
      setTimeout(land, done);
    } else {
      done.then(land);
    }
  }

  async liftQueued(message: Message): Promise<void> {
    const { draft, field, fleet, shell, pill, recallOf } = this.#parts;
    const fieldEl = field();
    const fleetNow = fleet();
    if (
      !(fleetNow && fieldEl && recallOf()) ||
      draft().lifted ||
      this.#parts.stack().refuses
    ) {
      return;
    }
    const { asBubble, asField, bubbleBox, bubbleWords, fieldBox, startFlight } =
      fleetNow.lift;
    // Both ends first, then the change: one layout.
    const shellEl = shell();
    const pillEl = pill();
    if (shellEl && pillEl) {
      this.#liftSizes = measureShape(shellEl, pillEl, fieldEl);
    }
    const words = bubbleWords(message.id);
    const from = words ? bubbleBox(words) : null;
    const trip = from && words ? startFlight(asBubble(words), from) : null;
    draft().lift(message.id, message.instanceId, message.content);
    felt("take");
    fieldEl.focus();
    await tick();
    this.#parts.mentionField()?.select(draft().text.length);
    if (!trip) {
      fieldEl.scrollTop = fieldEl.scrollHeight;
      return;
    }
    // The field fits its new words in the frame after they land in it
    // (motion/autosize): the height it is growing to is read once it has.
    const flown = new Promise<void>((done) => {
      requestAnimationFrame(async () => {
        const nowField = field();
        if (!nowField) {
          trip.cancel();
          done();
          return;
        }
        const height =
          Number.parseFloat(nowField.style.height) || nowField.offsetHeight;
        // A long message opens scrolled to its end, where the caret is.
        const to = fieldBox(nowField, {
          height,
          whole: this.#parts.natural(),
        });
        await trip.fly(asField(nowField, draft().text), to);
        done();
        nowField.scrollTop = nowField.scrollHeight;
      });
    });
    this.#landAfter(flown);
  }

  /**
   * The words go back to their bubble: as they were, or as `replaced` says
   * they now are. What stepped aside comes back into the field.
   */
  async returnEdit(replaced?: string): Promise<void> {
    const { draft, field, fleet } = this.#parts;
    const lift = draft().lifted;
    const fieldEl = field();
    const fleetNow = fleet();
    if (!(fleetNow && lift && fieldEl)) {
      return;
    }
    const {
      asBubble,
      asField,
      bubbleBox,
      bubbleWords,
      fieldBox,
      LEFT_BY,
      landing: landingWords,
      replacing,
      startFlight,
    } = fleetNow.lift;
    const leaving = draft().text;
    const from = fieldBox(fieldEl);
    const trip = startFlight(asField(fieldEl, leaving), from);
    // What the field holds again shows once the words leaving it are gone.
    if (motionOk.current) {
      this.#landAfter(dur("--duration-slow") * LEFT_BY);
    }
    if (replaced !== undefined) {
      replacing.set(lift.id, replaced);
    }
    landingWords.add(lift.id);
    felt("give back");
    draft().putBack();
    fieldEl.focus();
    await tick();
    const words = bubbleWords(lift.id);
    if (!words) {
      trip.cancel();
      landingWords.delete(lift.id);
      return;
    }
    // The bubble opens from its tag; on a transcript held at its foot it
    // opens upward, so its words land that much higher than they stand now.
    const log = words.closest('[role="log"]');
    const fold = words.parentElement;
    const atFoot =
      !!log && log.scrollHeight - log.scrollTop - log.clientHeight < 2;
    const grows = atFoot && fold ? words.offsetHeight - fold.offsetHeight : 0;
    const to = bubbleBox(words, grows);
    if (to) {
      await trip.fly(asBubble(words), to);
    } else {
      trip.cancel();
    }
    landingWords.delete(lift.id);
  }

  /**
   * Enter while editing: the field's words go in the queued message's place.
   * `cuts` (mod+Enter) then stops a busy session's turn, so the message is
   * taken now: the replace goes first, so the turn's end never hands the
   * session the words as they were. Unchanged words keep the queued message
   * and stop the turn all the same; a failed replace stops nothing.
   */
  async replaceLifted(cuts = false): Promise<void> {
    const { draft, fleet } = this.#parts;
    const lift = draft().lifted;
    const message = this.#parts
      .recalled()
      ?.messages.find((m) => m.id === lift?.id);
    const fleetNow = fleet();
    if (!(fleetNow && lift && message)) {
      return;
    }
    const { notEdited, watchReplace } = fleetNow.lift;
    const words = draft().text.trim();
    if (!words) {
      this.#parts.say("Write a message before sending.");
      return;
    }
    if (words === lift.words.trim()) {
      this.returnEdit();
      if (cuts && this.#parts.busy()) {
        this.#parts.onstop();
      }
      return;
    }
    try {
      const sent = await fleetNow.replaceQueued(message, words);
      if (cuts && this.#parts.busy()) {
        this.#parts.onstop();
      }
      // Read while the replace was on its way out: the edit is already
      // back in the field, and the withdraw can only say so again.
      if (draft().lifted !== lift) {
        return;
      }
      this.returnEdit(words);
      watchReplace(draft(), {
        id: lift.id,
        instanceId: lift.instanceId,
        withdraw: sent.withdraw,
        replacement: sent.replacement,
        words,
        agent: this.#parts.agentName(),
      });
    } catch (error) {
      // The words stay in the field, still the queued message's: Enter
      // tries again, Esc keeps it as it was.
      if (draft().lifted === lift) {
        this.#parts.say(notEdited(failureWords(error)));
      }
    }
  }

  /**
   * The queued message was read while its words were in the field: it can
   * no longer be edited, and the edit stays, with why, to send anew.
   */
  #settleLift(read: string): void {
    const draft = this.#parts.draft();
    const edited = draft.putBack();
    draft.keepEdit(edited);
    draft.notice = `${read} Your edit is still in the composer.`;
  }

  /**
   * The editing row grows out of the pill on the composer's stack: an
   * outline one row tall, the row inset past its shoulders' curve, so
   * nothing sits against the slope. Its parts come up partway, once there
   * is room for them: --duration-fast into the outline's own clock, which
   * runs on drawn frames (GrownShape `morphTo`). A lift's focus that brings
   * up an on-screen keyboard has iOS Safari hold its frames until the
   * keyboard has risen, and neither the outline nor its parts spend that
   * wait, so both are seen coming up once frames come.
   */
  #grow(): void {
    const shell = this.#parts.shell();
    const pill = this.#parts.pill();
    const field = this.#parts.field();
    if (!(shell && pill && field)) {
      return;
    }
    // Measured by the lift before it wrote; a draft lifted elsewhere (a
    // conversation switched to) is measured here. Risen again as it folds,
    // it measures nothing.
    const measure = () => {
      const { size } = this.#liftSizes ?? measureShape(shell, pill, field);
      this.#liftSizes = null;
      return size;
    };
    this.#parts.stack().grow(this.#surface, measure, (size) => size.row, {
      cue: {
        ms: motionOk.current ? dur("--duration-fast") : 0,
        run: () => {
          if (this.edit) {
            this.edit.shown = true;
          }
        },
      },
      fit: (shape, size) => {
        this.edit = {
          inset: Math.round(shape.taper() + size.r + size.headroom),
          base: size.base,
          row: size.row,
          shown: false,
        };
      },
      // Its top fades into what is behind it, over the oldest line.
      options: { fade: true },
    });
  }

  /** The row folds back into the pill, and is gone once there unless lifted again meanwhile. */
  async #fold(): Promise<void> {
    const stack = this.#parts.stack();
    if (!stack.outlineOf(this.#surface)) {
      return;
    }
    if (this.edit) {
      this.edit.shown = false;
    }
    if (await stack.fold(this.#surface)) {
      stack.close(this.#surface);
      this.edit = null;
    }
  }
}
