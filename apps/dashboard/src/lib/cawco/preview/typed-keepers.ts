/**
 * What writes the words typed on a page to this device's disk
 * (typed-words.ts), wherever it runs: it holds the port each load's own
 * worker says them on. A worker of the dashboard's runs it (typed-disk.ts),
 * so a key pressed costs the thread that draws nothing, and the page of the
 * dashboard itself where that worker doesn't start.
 */
import { Backoff, type BackoffPolicy } from "@cawco/core/backoff";
import { detach } from "@cawco/core/detach";
import {
  draftOf,
  type FromKeeper,
  recordIds,
  type ToKeeper,
  wordsOf,
} from "@cawco/core/typed-words";
import { draftTyped, putTyped, type TypedKept } from "./unsent-store";

/** What it is told. */
export type ToDisk =
  /** A load asked for its words to be kept, with the port it is answered on; `own` is what only its worker can say there. */
  | { artifact: string; load: string; own: string }
  /** What loads gone since left on `load`'s page: its to put back. */
  | { left: { key: string; typed: TypedKept }[]; load: string };

/** What it says back. */
export type FromDisk =
  /** `load`'s own worker answered on its port. */
  | { believed: string }
  /** Words of artifact `drafted` couldn't go back: a comment waits. */
  | { drafted: string }
  /** Record `waits` is `typed` now, behind a write that hasn't landed. */
  | { typed: TypedKept; waits: string }
  /** The records at these keys stand on disk as they were last said. */
  | { stand: string[] };

/** A write of the disk's that failed, made again: a disk full or a database closed under it is often a moment's. Our calls. */
const WRITES_AGAIN: BackoffPolicy = {
  firstMs: 250,
  mostMs: 8000,
  giveUp: { afterTries: 10 },
};

/** One load's records, each written as it comes. */
class Keeper {
  readonly #artifact: string;
  readonly #load: string;
  readonly #port: MessagePort;
  readonly #say: (said: FromDisk) => void;
  /** What each field's record holds, by its key: this load's, and those handed to it. */
  readonly #held = new Map<string, TypedKept>();
  /** The records held otherwise than on disk, and not being written. */
  readonly #changed = new Set<string>();
  /** The records of the write under way; null between two. */
  #writing: readonly string[] | null = null;
  readonly #failing = new Backoff(WRITES_AGAIN);
  #again: ReturnType<typeof setTimeout> | undefined;

  constructor(
    artifact: string,
    load: string,
    port: MessagePort,
    say: (said: FromDisk) => void
  ) {
    this.#artifact = artifact;
    this.#load = load;
    this.#port = port;
    this.#say = say;
  }

  /** What earlier loads left, handed to the page once each. */
  hand(all: { key: string; typed: TypedKept }[]): void {
    const left = all.filter(({ key }) => !this.#held.has(key));
    for (const { key, typed } of left) {
      this.#held.set(key, typed);
    }
    if (left.length > 0) {
      this.#port.postMessage({
        left: left.map(({ key, typed }) => ({
          id: key,
          record: typed.record,
        })),
      } satisfies FromKeeper);
    }
  }

  /** The worker's word on one field. */
  heard(said: ToKeeper): void {
    if ("keep" in said) {
      const key = this.#keyOf(said.keep.field);
      const typed = {
        ids: this.#held.get(key)?.ids ?? recordIds(),
        load: this.#load,
        record: said.keep,
      };
      this.#held.set(key, typed);
      this.#write(key);
    } else if ("settled" in said) {
      this.#over(this.#keyOf(said.settled));
    } else if ("over" in said) {
      this.#over(said.over);
    } else if ("refused" in said) {
      const key = this.#keyOf(said.refused);
      const record = this.#held.get(key)?.record;
      this.#over(key, record && wordsOf(record));
    } else if ("words" in said) {
      this.#over(said.id, said.words);
    }
  }

  #keyOf(field: string): string {
    return `${this.#artifact}:typed:${this.#load}:${field}`;
  }

  /** Record `key` let go, `words` of it a comment. */
  #over(key: string, words = ""): void {
    const typed = this.#held.get(key);
    this.#held.delete(key);
    if (typed && words !== "") {
      const draft = draftOf(this.#artifact, typed.record, words, typed.ids);
      detach(
        draftTyped(key, draft).then(() => {
          this.#say({ drafted: this.#artifact });
          this.#say({ stand: [key] });
        }),
        "words that can't go back kept"
      );
    } else {
      this.#write(key);
    }
  }

  /**
   * Record `key` on disk as it is held now, or let go: one write at a time,
   * all that came meanwhile in the one after it. A page that goes takes every
   * write still in line with it: 60 put in line at once, one a key pressed,
   * left Chromium holding the 1st to the 38th and WebKit the 1st, and one at
   * a time left Chromium the last (measured). So a slow disk costs the keys
   * of one write, never all since it slowed, and those are noted meanwhile
   * where the browser keeps a word at once ({@link FromDisk} `waits`). Whole,
   * so an earlier load's record goes only with the one that stands for it
   * now; and one that fails is made again, of what is held by then.
   */
  #write(key: string): void {
    this.#changed.add(key);
    if (this.#writing === null) {
      this.#writeAll();
    } else {
      this.#waits(key);
    }
  }

  #waits(key: string): void {
    const typed = this.#held.get(key);
    if (typed) {
      this.#say({ typed, waits: key });
    }
  }

  #writeAll(): void {
    clearTimeout(this.#again);
    const keys = [...this.#changed];
    this.#changed.clear();
    this.#writing = keys;
    putTyped(
      this.#artifact,
      keys.map((key) => [key, this.#held.get(key) ?? null])
    )
      .then(() => {
        this.#writing = null;
        this.#failing.succeeded();
        this.#say({ stand: keys.filter((key) => !this.#changed.has(key)) });
        if (this.#changed.size > 0) {
          this.#writeAll();
        }
      })
      .catch((error: unknown) => {
        this.#writing = null;
        for (const key of keys) {
          this.#changed.add(key);
          this.#waits(key);
        }
        console.warn("[cawco] what was typed on a page isn't kept yet:", error);
        const step = this.#failing.failed();
        if (step.kind === "wait") {
          this.#again = setTimeout(() => this.#writeAll(), step.ms);
        }
      });
  }
}

/** Every load's keeper, by its load: what one is told, with the port that comes with it, and `say`, who hears it. */
export const typedKeepers = (
  say: (said: FromDisk) => void
): ((data: ToDisk, port?: MessagePort) => void) => {
  const keepers = new Map<string, Keeper>();
  return (data, port) => {
    if ("left" in data) {
      keepers.get(data.load)?.hand(data.left);
      return;
    }
    if (!port) {
      return;
    }
    const { artifact, load, own } = data;
    port.onmessage = ({ data: said }: MessageEvent<ToKeeper>) => {
      const keeper = keepers.get(load);
      if (keeper) {
        keeper.heard(said);
      } else if ("own" in said && said.own === own) {
        keepers.set(load, new Keeper(artifact, load, port, say));
        say({ believed: load });
      } else {
        port.close();
      }
    };
  };
};
