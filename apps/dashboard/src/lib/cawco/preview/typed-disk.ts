/**
 * The dashboard's worker that writes what is typed on a page to this
 * device's disk (typed-words.ts): it holds the port each load's own worker
 * says it on, so a key pressed costs the thread that draws nothing.
 */
import { detach } from "@cawco/core/detach";
import {
  draftOf,
  type FromKeeper,
  recordIds,
  type ToKeeper,
  wordsOf,
} from "@cawco/core/typed-words";
import { draftTyped, putTyped, type TypedKept } from "./unsent-store";

/** What the page of the dashboard says to its worker. */
export type ToDisk =
  /** A load asked for its words to be kept, with the port it is answered on; `own` is what only its worker can say there. */
  | { artifact: string; load: string; own: string }
  /** What loads gone since left on `load`'s page: its to put back. */
  | { left: { key: string; typed: TypedKept }[]; load: string };

/** What the worker says back. */
export type FromDisk =
  /** `load`'s own worker answered on its port. */
  | { believed: string }
  /** Words of artifact `drafted` couldn't go back: a comment waits. */
  | { drafted: string };

const page = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ToDisk>) => void) | null;
  postMessage: (message: FromDisk) => void;
};

/** One load's records, each written as it comes. */
class Keeper {
  readonly #artifact: string;
  readonly #load: string;
  readonly #port: MessagePort;
  /** What each field's record holds, by its key: this load's, and those handed to it. */
  readonly #held = new Map<string, TypedKept>();

  constructor(artifact: string, load: string, port: MessagePort) {
    this.#artifact = artifact;
    this.#load = load;
    this.#port = port;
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
      detach(
        putTyped(this.#artifact, key, typed),
        "what was typed on a page kept"
      );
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
        draftTyped(key, draft).then(() =>
          page.postMessage({ drafted: this.#artifact })
        ),
        "words that can't go back kept"
      );
    } else {
      detach(
        putTyped(this.#artifact, key, null),
        "what was typed on a page let go"
      );
    }
  }
}

const keepers = new Map<string, Keeper>();

page.onmessage = ({ data, ports: [port] }) => {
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
      keepers.set(load, new Keeper(artifact, load, port));
      page.postMessage({ believed: load });
    } else {
      port.close();
    }
  };
};
