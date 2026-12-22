/**
 * Planted teardowns for house/teardown-own-state (expected.txt), each of
 * which writes a `$state` from its own old value, beside the shapes it must
 * let stand.
 */
import { onDestroy, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";

export class Holders {
  all = $state<string[]>([]);
  #count = $state(0);
  at = $state.raw<string | null>(null);
  readonly set = new SvelteSet<string>();
  plain = 0;

  add(one: string): () => void {
    this.all = [...this.all, one];
    return () => {
      this.all = this.all.filter((other) => other !== one);
    };
  }

  hold(): () => void {
    this.#count += 1;
    return () => {
      untrack(() => {
        this.#count -= 1;
      });
    };
  }

  // Let stand: taken out by key, written with no old value, a field that is
  // no state, and what runs once the teardown is over.
  keep(one: string): () => void {
    this.set.add(one);
    this.plain += 1;
    return () => {
      this.set.delete(one);
      this.at = null;
      this.plain -= 1;
      queueMicrotask(() => {
        this.#count -= 1;
      });
    };
  }

  get count(): number {
    return this.#count;
  }
}

let open = $state(0);
let marks = $state<Record<string, number>>({});
let seen = $state(0);

export function counted(where: string): void {
  onDestroy(() => {
    open -= 1;
    marks[where] = (marks[where] ?? 0) - 1;
  });
  $effect(() => () => {
    seen = $state.eager(seen) - 1;
  });
}

// Let stand: a handler, which reads the state as it is.
export const onpress = (): void => {
  open += 1;
  marks = { ...marks, pressed: open };
};
