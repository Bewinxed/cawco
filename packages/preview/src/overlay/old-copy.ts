/**
 * A page's copy of its doc from before the update core unsent-words.ts
 * names, read and let go of: this move's alone, and deleted with it. Two
 * take their part of one: the words, the dashboard's (unsent.ts), and the
 * rest, the page's own worker's (doc-worker.ts). Each marks its part in the
 * copy's own store, and the second lets the whole of it go.
 */
import { OLD_COPY } from "@cawco/core/unsent-words";
import { IndexeddbPersistence } from "y-indexeddb";
import { Doc } from "yjs";

/** What of a copy each takes. */
type Part = "rest" | "words";
const MARK: Record<Part, string> = {
  rest: "cawco-rest-moved",
  words: "cawco-words-moved",
};
const OTHER: Record<Part, Part> = { rest: "words", words: "rest" };

/** The old copies this origin keeps, by their artifacts' ids; none where the browser keeps or lists none. */
export const oldCopies = async (): Promise<string[]> => {
  const listed = await globalThis.indexedDB?.databases?.().catch(() => []);
  return (listed ?? []).flatMap(({ name }) =>
    name?.startsWith(OLD_COPY) ? [name.slice(OLD_COPY.length)] : []
  );
};

/** One old copy, open. */
export interface OldCopy {
  close: () => void;
  doc: Doc;
  /** What `key` holds beside the doc (its seal). */
  get: (key: string) => Promise<unknown>;
  /** `part` is taken: the copy goes with it once both are, or at once when no one comes for the other (`last`). */
  taken: (part: Part, last?: boolean) => Promise<void>;
  /** Whether `part` was taken already. */
  wasTaken: (part: Part) => Promise<boolean>;
}

/** Artifact `id`'s old copy, read whole; it throws where its database won't open. */
export const openOldCopy = async (id: string): Promise<OldCopy> => {
  const doc = new Doc();
  const read = new IndexeddbPersistence(`${OLD_COPY}${id}`, doc);
  await read._db;
  await read.whenSynced;
  return {
    close: () => doc.destroy(),
    doc,
    get: (key) => read.get(key),
    taken: async (part, last = false) => {
      try {
        await read.set(MARK[part], 1);
        if (last || (await read.get(MARK[OTHER[part]]))) {
          await read.clearData();
        }
      } catch (error) {
        // Closed under it: another tab let the whole copy go first.
        if ((error as Error).name !== "InvalidStateError") {
          throw error;
        }
      }
    },
    wasTaken: async (part) => !!(await read.get(MARK[part])),
  };
};
