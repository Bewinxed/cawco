/**
 * A read of whatever its key names, asked again as the key changes: the
 * read before is let go (its signal aborted), an answer is kept only for
 * the key it was read for, and a read whose machine is away waits for it
 * to come back (MachineWait) and says so (`away`). Made while a component
 * starts: its reads end with it.
 *
 * The key is JSON: a key that reads the same after a change (a board publish
 * handing over new rows of the same machine) asks nothing again.
 */

import { LET_GO } from "@cawco/core/let-go";
import { untrack } from "svelte";
import { failureWords } from "#lib/platform/hub-read.js";
import { MachineWait } from "./machine-wait.svelte";

type Answer<T> =
  { key: string; value: T } | { key: string; error: string; cause: unknown };

export class KeyedRead<K, T> {
  readonly #wait = new MachineWait();
  #answer = $state.raw<Answer<T> | null>(null);
  /** The key as it is now, as JSON; null while there is nothing to read. */
  readonly #now: () => string | null;

  constructor(
    key: () => K | null,
    read: (key: K, signal: AbortSignal) => Promise<T>,
    /** How long a changed key rests before it is read (typing, ms). */
    settleMs = 0
  ) {
    const asked = $derived.by(() => {
      const named = key();
      return named === null ? null : JSON.stringify(named);
    });
    this.#now = () => asked;
    $effect(() => {
      const id = asked;
      if (id === null || this.#answer?.key === id) {
        return;
      }
      // The key as named: its JSON says only whether it changed.
      const named = untrack(key);
      if (named === null) {
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => {
        this.#wait
          .run("read", () => read(named, controller.signal))
          .then(
            (value) => {
              if (!controller.signal.aborted) {
                this.#answer = { key: id, value };
              }
            },
            (cause: unknown) => {
              if (!controller.signal.aborted) {
                this.#answer = { key: id, error: failureWords(cause), cause };
              }
            }
          );
      }, settleMs);
      return () => {
        clearTimeout(timer);
        controller.abort(LET_GO);
      };
    });
  }

  /** The answer for the key as it is now; null while it is read, or there is none. */
  get #current(): Answer<T> | null {
    const id = this.#now();
    return id !== null && this.#answer?.key === id ? this.#answer : null;
  }

  /** What the read answered for the key as it is now. */
  get value(): T | undefined {
    const now = this.#current;
    return now && "value" in now ? now.value : undefined;
  }

  /** Why the read for the key as it is now failed, in the failure's words. */
  get error(): string | undefined {
    const now = this.#current;
    return now && "error" in now ? now.error : undefined;
  }

  /** What the read for the key as it is now threw. */
  get cause(): unknown {
    const now = this.#current;
    return now && "cause" in now ? now.cause : undefined;
  }

  /** A key is named and its answer has not come. */
  get pending(): boolean {
    return this.#now() !== null && this.#current === null;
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
