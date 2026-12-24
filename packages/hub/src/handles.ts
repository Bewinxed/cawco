/**
 * The one way a tool reads an id it is given (presenters/words.ts `handle`):
 * the full id, its short handle (six or more of its first characters), or
 * the thing's name, among what the caller may name; each also as a
 * reference names it (`[label](cawco:<kind>/<id>)` or its destination bare,
 * core references.ts), the way a message or a tool result writes it. Ambiguity is refused
 * with what it matched, never guessed. A session's, an item's, an
 * artifact's and every other id a tool takes is read here; a tool keeps
 * only its own scope (which candidates the caller may name).
 */

import {
  decisionReference,
  pinReference,
  referenceHandle,
  referenceIn,
} from "@cawco/core/references";
import { namedAndMore } from "@cawco/providers/names";

/** The fewest characters of an id that name it. */
export const HANDLE_MIN = 6;

/** A handle: hex and dashes, at least {@link HANDLE_MIN} of them. */
const HANDLE = /^[0-9a-f-]+$/u;

/**
 * A mention chip as a composer wrote it before mentions were references:
 * `Fix the tray <cockpit#5a167bde>`, its handle in angle brackets. Read
 * for the messages written then.
 */
const CHIP = /<([^<>]+)>\s*$/u;

/** An `@` a mention begins with. */
const AT = /^@/u;

/**
 * What `asked` says, trimmed: a reference's handle when it is one
 * (core references.ts `referenceHandle`: a pin's artifact, a commit's
 * place), an old mention chip's handle when it is one, else the words.
 */
const said = (asked: string): string => {
  const linked = referenceIn(asked);
  if (linked) {
    return referenceHandle(linked.kind, linked.id);
  }
  return CHIP.exec(asked.trim())?.[1]?.trim() ?? asked.trim();
};

/**
 * What a mention names, lowercased: a reference's handle
 * (`[@Fix the tray](cawco:session/cockpit#5a167bde)` names
 * `cockpit#5a167bde`), an old chip's, else the words, an `@` before them
 * aside. What a tool matches a name or a title against.
 */
export const mentioned = (asked: string): string =>
  said(asked).toLowerCase().replace(AT, "");

/**
 * The id `asked` names a thing by, lowercased: what follows a `name#` as
 * tools write a session's (`cockpit#5a167bde`), else the id given bare,
 * each as a mention may carry it ({@link mentioned}). What a caller looks a
 * whole id up by, or a prefix in its store; matched among candidates by
 * {@link byId}.
 */
export const handleId = (asked: string): string => {
  const lower = mentioned(asked);
  return lower.slice(lower.lastIndexOf("#") + 1);
};

/**
 * The decision card `asked` names, its page as written: by its link
 * (`cawco:decision/<page>/<card>`), or as `<page>#<card>`; null when it
 * names none.
 */
export const cardNamed = (
  asked: string
): { artifact: string; card: string } | null => {
  const linked = referenceIn(asked);
  if (linked) {
    return linked.kind === "decision" ? decisionReference(linked.id) : null;
  }
  const trimmed = asked.trim();
  const hash = trimmed.lastIndexOf("#");
  return hash > 0 && hash < trimmed.length - 1
    ? { artifact: trimmed.slice(0, hash), card: trimmed.slice(hash + 1) }
    : null;
};

/**
 * The pin `asked` names by where it stands, its artifact as written: by its
 * link (`cawco:pin/<artifact>/<number>`), or as `<artifact>/<number>`; null
 * for one named by its own id or handle.
 */
const pinPlace = (
  asked: string
): { artifact: string; number: number } | null => {
  const linked = referenceIn(asked);
  if (linked && linked.kind !== "pin") {
    return null;
  }
  return pinReference(linked?.id ?? asked.trim());
};

/**
 * The pin of artifact `artifact`'s `pins` that `asked` names: by where it
 * stands ({@link pinPlace}, on this artifact alone), else by its id or
 * handle ({@link byId}). Undefined when it names none, or several.
 */
export const pinAmong = <T extends { id: string; number: number }>(
  asked: string,
  artifact: { id: string; name: string },
  pins: readonly T[]
): T | undefined => {
  const place = pinPlace(asked);
  if (place) {
    const here =
      byId(place.artifact, [artifact], (one) => one.id).length > 0 ||
      mentioned(place.artifact) === artifact.name.toLowerCase();
    return here ? pins.find((pin) => pin.number === place.number) : undefined;
  }
  const found = byId(asked, pins, (pin) => pin.id);
  return found.length === 1 ? found[0] : undefined;
};

/** The artifact a pin's link stands on, as written; undefined for a pin named by its id or handle. */
export const pinArtifact = (asked: string): string | undefined =>
  pinPlace(asked)?.artifact;

/** Whether `asked` can name a thing by a prefix of its id: {@link HANDLE_MIN} or more hex characters. */
export const isHandle = (asked: string): boolean => {
  const id = handleId(asked);
  return id.length >= HANDLE_MIN && HANDLE.test(id);
};

/**
 * The candidates `asked` names by id: the one whose whole id it is, else
 * every one whose id its handle ({@link handleId}, {@link HANDLE_MIN} or
 * more characters) begins. None when it names none by id (it may be a
 * name); several when it is ambiguous, for the caller to refuse.
 */
export function byId<T>(
  asked: string,
  candidates: readonly T[],
  id: (thing: T) => string
): T[] {
  const whole = said(asked);
  const exact = candidates.find((thing) => id(thing) === whole);
  if (exact) {
    return [exact];
  }
  const wanted = handleId(asked);
  const same = candidates.find((thing) => id(thing) === wanted);
  if (same) {
    return [same];
  }
  return isHandle(asked)
    ? candidates.filter((thing) => id(thing).startsWith(wanted))
    : [];
}

export interface Handled<T> {
  /** The thing's id. */
  id: (thing: T) => string;
  /** The names it answers to besides its id. */
  names?: (thing: T) => readonly (string | null | undefined)[];
  /** How a refusal names it: its handle and name. */
  said: (thing: T) => string;
}

/** `things` as a refusal lists them. */
const listed = <T>(things: readonly T[], keys: Handled<T>): string =>
  namedAndMore(things.map(keys.said));

/** The refusal of `asked` naming several of `what`: each listed, and to give more of its id. */
const ambiguousHandle = <T>(
  asked: string,
  things: readonly T[],
  keys: Handled<T>,
  what: string
): Error =>
  new Error(
    `"${said(asked)}" names ${things.length} ${what}s: ${listed(things, keys)}. Give more of its id.`
  );

/** The candidates `asked` names: by id ({@link byId}), else by a name (exact, any case); none, one or several. */
const matches = <T>(
  asked: string,
  candidates: readonly T[],
  keys: Handled<T>
): T[] => {
  const ided = byId(asked, candidates, keys.id);
  if (ided.length > 0) {
    return ided;
  }
  const lower = said(asked).toLowerCase();
  return candidates.filter((thing) =>
    (keys.names?.(thing) ?? []).some((name) => name?.toLowerCase() === lower)
  );
};

/** Whether `asked` names any of `candidates` as {@link byHandle} reads it: one or several. */
export const namesAny = <T>(
  asked: string,
  candidates: readonly T[],
  keys: Handled<T>
): boolean => matches(asked, candidates, keys).length > 0;

/**
 * The one candidate `asked` names: by id ({@link byId}: its full id, or a
 * handle of {@link HANDLE_MIN} or more characters, bare, after a `name#`,
 * after an `@`, in a reference, or in an old mention chip's angle brackets), else by a name
 * (exact, any case). Refused, saying why and what there is, when none or
 * several do. `what` names the kind for the refusal: "artifact", "pin".
 */
export function byHandle<T>(
  asked: string,
  candidates: readonly T[],
  keys: Handled<T>,
  what: string
): T {
  const wanted = said(asked);
  const found = matches(asked, candidates, keys);
  if (found.length === 1 && found[0] !== undefined) {
    return found[0];
  }
  if (found.length > 1) {
    throw ambiguousHandle(asked, found, keys, what);
  }
  throw new Error(
    candidates.length === 0
      ? `No ${what} is "${wanted}": there are none you can name.`
      : `No ${what} is "${wanted}". Yours: ${listed(candidates, keys)}.`
  );
}
