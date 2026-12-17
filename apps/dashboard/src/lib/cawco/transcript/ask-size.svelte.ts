/**
 * How the person sized a question card on a desk (theme.css
 * `ask-columns`): its height, and the share of its width what is read
 * takes beside the answer. Either is none until they drag it, and then the
 * card's default (`--spacing-ask-room-wide`, the 2 to 3 split). Kept on this
 * device, for every card alike, not one question's; the card clamps it to
 * the room it has, so a window grown again gets it back.
 */
import { z } from "zod";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";

const KEY = "cawco-ask-card";
const KEPT = z.object({
  height: z.number().positive().nullable(),
  read: z.number().min(0).max(1).nullable(),
});

type AskSizePart = "height" | "read";

class AskSize {
  /** Its height, px; none for the default. */
  height = $state<number | null>(null);
  /** What is read's share of the width the two columns have; none for the default. */
  read = $state<number | null>(null);
  /** A grip is held: the card's shape follows it with no easing. */
  dragging = $state(false);
  /** This device's kept size has been read, or a story stood one in its place. */
  #loaded: boolean;

  constructor() {
    this.#loaded = false;
  }

  /** What this device kept, read the first time a card stands (never on the server). */
  load(): void {
    if (this.#loaded) {
      return;
    }
    this.#loaded = true;
    const kept = readJson(KEY, KEPT, { height: null, read: null });
    this.height = kept.height;
    this.read = kept.read;
  }

  /** Stands at `size` as though this device had kept it (a states file's story). */
  hold(size: { height?: number; read?: number }): void {
    this.#loaded = true;
    this.height = size.height ?? null;
    this.read = size.read ?? null;
  }

  /** `part` at `value`; `done` once the drag or the key lets go, when it is kept. */
  set(part: AskSizePart, value: number, done: boolean): void {
    this[part] = value;
    this.dragging = !done;
    if (done) {
      this.#keep();
    }
  }

  /** `part` back to the card's default. */
  reset(part: AskSizePart): void {
    this[part] = null;
    this.dragging = false;
    this.#keep();
  }

  #keep(): void {
    if (this.height === null && this.read === null) {
      unstore("local", KEY);
      return;
    }
    writeJson(KEY, { height: this.height, read: this.read });
  }
}

/** Every question card's, on this device. */
export const askSize = new AskSize();
