/**
 * How the person split a question card on a desk (theme.css
 * `ask-columns`): the share of its width what is read takes beside the
 * answer. None until they drag the divider (AskDivider), and then the
 * card's default, the 2 to 3 split. Kept on this device, for every card
 * alike, not one question's. Its height is the composer stack's
 * (composer-stack.svelte.ts `stackSizes`).
 */
import { z } from "zod";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";

const KEY = "cawco-ask-card";
const KEPT = z.object({
  read: z.number().min(0).max(1).nullable(),
});

class AskSize {
  /** What is read's share of the width the two columns have; none for the default. */
  read = $state<number | null>(null);
  /** The divider is held: the card's shape follows it with no easing. */
  dragging = $state(false);
  /** This device's kept split has been read, or a story stood one in its place. */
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
    this.read = readJson(KEY, KEPT, { read: null }).read;
  }

  /** Stands at `read` as though this device had kept it (a states file's story). */
  hold(read: number | null): void {
    this.#loaded = true;
    this.read = read;
  }

  /** The split at `value`; `done` once the drag or the key lets go, when it is kept. */
  set(value: number, done: boolean): void {
    this.read = value;
    this.dragging = !done;
    if (done) {
      this.#keep();
    }
  }

  /** The split back to the card's default. */
  reset(): void {
    this.read = null;
    this.dragging = false;
    this.#keep();
  }

  #keep(): void {
    if (this.read === null) {
      unstore("local", KEY);
      return;
    }
    writeJson(KEY, { read: this.read });
  }
}

/** Every question card's, on this device. */
export const askSize = new AskSize();
