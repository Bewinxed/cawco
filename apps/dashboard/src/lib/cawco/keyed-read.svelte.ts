/**
 * A read of whatever its key names, asked again as the key changes: the
 * read before is let go (its signal aborted), an answer is kept only for
 * the key it was read for, and a read whose machine is away waits for it
 * (MachineWait) and says so (`away`). Made while a component starts.
 *
 * The key is JSON: a key that reads the same after a change (a board publish
 * handing over new rows of the same machine) asks nothing again.
 */

import { LET_GO } from "@cawco/core/let-go";
import { untrack } from "svelte";
import { failureWords } from "#lib/platform/hub-read.js";
import { MachineWait } from "./machine-wait.svelte";

/** How long a pick rests before the hub is asked about it (a folder typed), ms. */
export const ASK_SETTLE_MS = 250;

const numbers = new WeakMap<object, number>();
let numbered = 0;
/** An object's number, for a key that is asked again as the object is replaced. */
export const identity = (value: object): number => {
  if (!numbers.has(value)) {
    numbered += 1;
    numbers.set(value, numbered);
  }
  return numbers.get(value) ?? numbered;
};

type Answer<T> =
  { key: string; value: T } | { key: string; error: string; cause: unknown };

export class KeyedRead<K, T> {
  readonly #wait = new MachineWait();
  #answer = $state.raw<Answer<T> | null>(null);
  readonly #key: () => K | null;
  readonly #asked = $derived.by(() => {
    const named = this.#key();
    return named === null ? null : JSON.stringify(named);
  });

  constructor(
    key: () => K | null,
    read: (key: K, signal: AbortSignal) => Promise<T>,
    /** How long a changed key rests before it is read, ms. */
    settleMs = 0
  ) {
    this.#key = key;
    $effect(() => {
      const id = this.#asked;
      const named = untrack(key);
      if (id === null || named === null || this.#answer?.key === id) {
        return;
      }
      const controller = new AbortController();
      const land = (answer: Answer<T>) => {
        if (!controller.signal.aborted) {
          this.#answer = answer;
        }
      };
      const timer = setTimeout(() => {
        this.#wait
          .run("read", () => read(named, controller.signal))
          .then(
            (value) => land({ key: id, value }),
            (cause: unknown) =>
              land({ key: id, error: failureWords(cause), cause })
          );
      }, settleMs);
      return () => {
        clearTimeout(timer);
        controller.abort(LET_GO);
      };
    });
  }

  /** The answer for the key as it is now; null while it is read. */
  get #current(): Answer<T> | null {
    const id = this.#asked;
    return id !== null && this.#answer?.key === id ? this.#answer : null;
  }
  get value(): T | undefined {
    const now = this.#current;
    return now && "value" in now ? now.value : undefined;
  }
  /** Why the read for the key as it is now failed, in the failure's words. */
  get error(): string | undefined {
    const now = this.#current;
    return now && "error" in now ? now.error : undefined;
  }
  get cause(): unknown {
    const now = this.#current;
    return now && "cause" in now ? now.cause : undefined;
  }
  /** A key is named and its answer has not come. */
  get pending(): boolean {
    return this.#asked !== null && this.#current === null;
  }
  /** The last answer, for whatever key: kept on screen while the next is read. */
  get last(): T | undefined {
    const last = this.#answer;
    return last && "value" in last ? last.value : undefined;
  }
  /** The machine the read waits for, while it does. */
  get away() {
    return this.#wait.away("read");
  }
  /** Reads the key as it is now again: what it answered changed since. */
  again(): void {
    this.#answer = null;
  }
}
