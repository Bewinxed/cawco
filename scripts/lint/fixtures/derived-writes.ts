// What house/derived-writes-nothing must refuse (expected.txt), and what it lets stand.
declare const $derived: { <T>(value: T): T; by: <T>(work: () => T) => T };
declare const $effect: (run: () => void) => void;
declare function untrack<T>(work: () => T): T;

export function counted(rows: () => string[]) {
  let asked = 0;
  const seen = new Set<string>();
  const note = (row: string) => seen.add(row);
  const count = $derived.by(() => {
    asked += 1;
    return untrack(() => {
      for (const row of rows()) {
        note(row);
      }
      return rows().length;
    });
  });
  const press = $derived({ onclick: () => seen.clear() });
  $effect(() => {
    asked = count;
  });
  return { count, press, was: () => asked };
}

export class Rows {
  drawn: string[] = [];
  #last: { from: string[]; text: string } | null = null;
  readonly #read: () => string[];
  readonly #sizes = new WeakMap<string[], number>();
  readonly built = $derived.by(() => this.#build());
  readonly words = $derived.by(() => {
    const from = this.#read();
    if (this.#last?.from !== from) {
      this.#last = { from, text: from.join(" ") };
    }
    return this.#last.text;
  });
  // @kept said to nobody, the answer never reads it
  readonly told = $derived.by(() => {
    this.drawn = [];
    return this.#read().length;
  });
  // @kept yes
  readonly short = $derived.by(() => {
    this.drawn = [];
    return this.#read().length;
  });
  readonly longest = $derived.by(() => {
    const from = this.#read();
    const known = this.#sizes.get(from);
    if (known !== undefined) {
      return known;
    }
    const size = Math.max(...from.map((row) => row.length));
    this.#sizes.set(from, size);
    return size;
  });
  readonly sorted = $derived.by(() => {
    const mine = [...this.#read()];
    let most = 0;
    mine.push("end");
    for (const row of mine) {
      most = Math.max(most, row.length);
    }
    return { mine, most };
  });

  constructor(read: () => string[]) {
    this.#read = read;
  }

  #build() {
    [this.drawn] = [this.#read()];
    return this.#read();
  }
}
