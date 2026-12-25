/**
 * The doc worker's half of keeping what the person types and picks from the
 * moment they do (core typed-words.ts, which says how and why): each field
 * whose words or pick the hub isn't known to hold is told to the dashboard
 * as it stands, at every change, and let go once the hub holds it. What an
 * earlier load left is put back here, once the doc holds the hub's and the
 * page has said which fields it has.
 *
 * A field's words are heard before they are written: in a decision page's
 * card from the witness, at each key and before any script of the page's
 * (witness.ts `typedOf`); in any other field from the page, let by the same
 * press a write of them would be (credit.ts). Only a write goes to the hub:
 * a key pressed costs a message to the dashboard, which writes it to the
 * disk of the device.
 */
import {
  type ChoiceChange,
  type ChoiceEntry,
  changedEntry,
  choiceEntryProblem,
} from "@cawco/core/choices";
import {
  type FromKeeper,
  type LeftRecord,
  putBack,
  sameSaid,
  type ToKeeper,
  wordsOf,
} from "@cawco/core/typed-words";

/** How long after a page first says its fields one of them may still come, ms: a page's own framework draws after it loads. Our call. */
const DRAWS_MS = 5000;

/** What was typed in a field and not written yet. */
type Patch = { note: string } | { value: unknown } | { words: string };

export interface KeepingDeps {
  /** The page's hash, which an entry says it was written on. */
  pageHash: () => string | null;
  /** When the person last sent the page; null where they haven't, or the hub sent it since, once every question was answered. */
  sentAt: () => string | null;
  state: () => {
    get: (key: string) => ChoiceEntry | undefined;
  };
  /** The doc holds the hub's. */
  synced: () => boolean;
  /** Writes `entry` under `field`, as the device's copy gives one back. */
  write: (field: string, entry: ChoiceEntry) => void;
}

export const createKeeping = (deps: KeepingDeps) => {
  let port: MessagePort | null = null;
  const say = (message: ToKeeper) => port?.postMessage(message);
  /** What the hub is known to hold under each field. */
  const hub = new Map<string, ChoiceEntry>();
  /** Each field's entries written here that the hub isn't known to hold, oldest first. */
  const mine = new Map<string, ChoiceEntry[]>();
  /** Each field typed in and not written yet. */
  const typing = new Map<string, { at: string; patch: Patch }>();
  /** The fields the dashboard keeps a record of. */
  const told = new Set<string>();
  /** The page's fields, by key: what each is called there; null until it says. */
  let fields: Record<string, string> | null = null;
  let fieldsSince = 0;
  /** What earlier loads left, not settled yet. */
  let left: LeftRecord[] = [];
  let again: ReturnType<typeof setTimeout> | undefined;
  /** The page's hash as the doc last said it: a doc taken anew (one the hub refused a write of, or replaced) holds none until the hub's is in, and what is typed before that is kept all the same. */
  let lastHash: string | null = null;

  /** Field `field` as it stands with what is being typed in it; undefined for one never answered. */
  const standing = (field: string): ChoiceEntry | undefined => {
    const now = deps.state().get(field);
    const typed = typing.get(field);
    lastHash = deps.pageHash() ?? lastHash;
    const pageHash = lastHash ?? now?.pageHash;
    if (!(typed && pageHash)) {
      return now;
    }
    const { at, patch } = typed;
    // Other's line emptied is no answer: what the page writes for it (decisions host Decision.svelte).
    const change =
      "words" in patch && patch.words.trim() === "" ? { note: "" } : patch;
    return changedEntry(
      now,
      { choice: field, pageHash, ...change } as ChoiceChange,
      at
    );
  };

  const tell = (field: string) => {
    const now = deps.state().get(field);
    const entry = standing(field);
    if (typing.has(field) && sameSaid(entry ?? null, now ?? null)) {
      typing.delete(field);
    }
    const wrote = mine.get(field);
    if (entry && (typing.has(field) || wrote)) {
      told.add(field);
      say({
        keep: {
          entry,
          field,
          label: fields?.[field] ?? field,
          since: (wrote ?? []).map((one) => one.at),
          was: hub.get(field) ?? null,
        },
      });
    } else if (told.delete(field)) {
      say({ settled: field });
    }
  };

  /** `patch`, typed in `field` now. */
  const typed = (field: string, patch: Patch) => {
    typing.set(field, { at: new Date().toISOString(), patch });
    tell(field);
  };

  /** One an earlier load left, put back or said to be over; false while it is too soon to say. */
  const settle = ({ id, record }: LeftRecord): boolean => {
    const gone = !(fields && record.field in fields);
    if (gone && performance.now() - fieldsSince < DRAWS_MS) {
      return false;
    }
    const back = putBack(record, standing(record.field) ?? null, {
      gone,
      sentAt: deps.sentAt(),
    });
    const { entry } = back;
    let { words } = back;
    if (entry && choiceEntryProblem(record.field, entry) !== null) {
      words = wordsOf(record);
    } else if (entry) {
      // Said again now: a Send since it was typed went without it.
      deps.write(record.field, { ...entry, at: new Date().toISOString() });
    }
    say(words === "" ? { over: id } : { id, words });
    return true;
  };
  const settleLeft = () => {
    clearTimeout(again);
    if (!(port && fields && deps.synced()) || left.length === 0) {
      return;
    }
    left = left.filter((one) => !settle(one));
    if (left.length > 0) {
      again = setTimeout(settleLeft, DRAWS_MS);
    }
  };

  return {
    /** The dashboard's port, answered with the witness's word for it. */
    keeper: (to: MessagePort, own: string) => {
      port = to;
      say({ own });
      port.addEventListener("message", ({ data }: MessageEvent<FromKeeper>) => {
        left.push(...data.left);
        settleLeft();
      });
      port.start();
      for (const field of new Set([...typing.keys(), ...mine.keys()])) {
        tell(field);
      }
    },
    typed,
    /** Field `field` holds `entry` now: the hub's word (`byHub`), or written here. */
    stands: (field: string, entry: ChoiceEntry, byHub: boolean) => {
      if (byHub) {
        hub.set(field, entry);
      } else {
        mine.set(field, [...(mine.get(field) ?? []), entry]);
      }
      const now = typing.get(field);
      // A pick ends the words he was writing in its place.
      if (now && "words" in now.patch && entry.options.length > 0) {
        typing.delete(field);
      }
      tell(field);
    },
    /** Everything written here by now: what the hub's next answer settles, once it is asked after it. */
    unsettled: () => new Map(mine),
    /** The hub holds all `asked` named. */
    settled: (asked: ReadonlyMap<string, readonly ChoiceEntry[]>) => {
      for (const [field, entries] of asked) {
        const rest = (mine.get(field) ?? []).filter(
          (one) => !entries.includes(one)
        );
        const last = entries.at(-1);
        // One the hub said since stands over ours.
        if (last && deps.state().get(field)?.at !== hub.get(field)?.at) {
          hub.set(field, last);
        }
        if (rest.length > 0) {
          mine.set(field, rest);
        } else {
          mine.delete(field);
        }
        tell(field);
      }
    },
    /** What is typed and not written yet, each as it would be. */
    waiting: (): [field: string, entry: ChoiceEntry][] =>
      [...typing.keys()].flatMap((field) => {
        const entry = standing(field);
        return entry ? [[field, entry] as [string, ChoiceEntry]] : [];
      }),
    /** The page's fields now. */
    fields: (now: Record<string, string>) => {
      if (fields === null) {
        fieldsSince = performance.now();
      }
      fields = now;
      settleLeft();
    },
    /** The doc holds the hub's now. */
    synced: settleLeft,
    /** The hub would not keep what was written here: his words among it are his to say again. */
    refused: () => {
      for (const field of mine.keys()) {
        say({ refused: field });
      }
      mine.clear();
      typing.clear();
      told.clear();
      hub.clear();
    },
    /** The doc was replaced: what the hub holds is read again. */
    replaced: () => {
      hub.clear();
      mine.clear();
    },
  };
};
