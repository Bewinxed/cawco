/**
 * An artifact's doc replaced by one that holds its live content alone, and
 * how a device holding the old one takes the new one.
 *
 * Yjs never drops a deleted item from a doc: its garbage collection
 * (`doc.gc`, on by default) empties a deleted item's content, but the item
 * stays, because the items after it name it as their origin, and
 * `encodeStateAsUpdate` encodes every one. A map key written a thousand
 * times is a thousand items for ever. The one way to shed that history is
 * a new doc built from the live values: Yjs's own forum names it
 * (discuss.yjs.dev/t/945, "Clear document history and reject old updates":
 * a doc made again from its JSON under a new identity, the clients told to
 * move to it, and edits to the old one refused; the maintainers hold that
 * this is the application's to do, not Yjs's). The hub does so
 * ({@link rebuilt}) and keeps a record of what it let go ({@link Retired}).
 *
 * The new doc's identity is the record: a device's copy that holds any
 * client the old doc held is the old doc. The hub reads that off the
 * device's sync step 1 or any update it sends ({@link namesRetired},
 * {@link updateNamesRetired}), keeps none of it, and tells it with
 * {@link MESSAGE_REPLACED}, the record's bytes as its body, then closes its
 * socket with {@link DOC_REPLACED}. The device lets its copy go, takes the
 * hub's doc in a fresh one, and writes onto it, by value, every write of
 * its own the hub never took ({@link carryOver}): offline edits survive a
 * replacement the device slept through. It goes on in the doc it holds
 * until the hub's is whole ({@link docSwap}).
 */

import {
  createDecoder,
  type Decoder,
  readVarUint,
  readVarUint8Array,
} from "lib0/decoding";
import {
  createEncoder,
  toUint8Array,
  writeVarUint,
  writeVarUint8Array,
} from "lib0/encoding";
import { uint32 } from "lib0/random";
import {
  AbstractType,
  ContentAny,
  ContentType,
  Doc,
  decodeStateVector,
  decodeUpdate,
  encodeStateAsUpdate,
  encodeStateVector,
  findIndexSS,
  getItem,
  type ID,
  Item,
  isDeleted,
  mergeUpdates,
  Array as YArray,
  Map as YMap,
} from "yjs";
import type { CanvasEntry } from "./canvas";

/**
 * y-websocket's message type for the hub's word that the doc a socket
 * holds was replaced: its body the hub's {@link Retired} record as one
 * byte array. y-websocket's own types are 0 to 3 (sync, awareness, auth,
 * query awareness); the hub reads none of 4 and up.
 */
export const MESSAGE_REPLACED = 4;

/**
 * The hub's close code for a socket whose doc was replaced, after
 * {@link MESSAGE_REPLACED}: in 4400–4499, so y-websocket opens no new socket
 * with the old doc (its `shouldReconnect`), and a page from before the
 * message was known says its link refused.
 */
export const DOC_REPLACED = 4409;

/** Where a canvas element stands in its list value (y-excalidraw's), its id with it. */
const LIST_ID_KEY = "el";

/** Where a canvas element's list value says who made it, set once (core canvas.ts `CanvasEntry.made`). */
const MADE_KEY = "made" satisfies keyof CanvasEntry;

/** The deletions a doc holds, as Yjs decodes them. */
type DeleteSet = ReturnType<typeof decodeUpdate>["ds"];

/** What the hub let go each time it replaced an artifact's doc. */
export interface Retired {
  /** Readers that carried what they held onto the current doc already: what they wrote there stands as this device's own. */
  carriers?: readonly number[];
  /** Every deletion the replaced docs held, to the last clock each held. */
  deletes: DeleteSet;
  /** The client that wrote the current doc's live content (the newest replacement's). */
  founder: number;
  /** Every client the replaced docs held, each to the furthest clock any of them held. */
  vector: Map<number, number>;
}

/** All one reader held of a replaced doc, which it carried onto the new one, told to another reader that wrote on the old one too: its record ({@link retire}), and `by`, the client that carried it. */
export interface Taken {
  by: number;
  record: Uint8Array;
}

/** A replacement's record as bytes: what the hub keeps and what {@link MESSAGE_REPLACED} carries. */
const encodeRetired = (
  vector: Map<number, number>,
  deletes: Uint8Array,
  founder: number
): Uint8Array => {
  const encoder = createEncoder();
  writeVarUint8Array(encoder, encodeStateVector(vector));
  writeVarUint8Array(encoder, deletes);
  writeVarUint(encoder, founder);
  return toUint8Array(encoder);
};

/** The parts of a record's bytes, as {@link encodeRetired} wrote them. */
const partsOf = (bytes: Uint8Array) => {
  const decoder = createDecoder(bytes);
  const vector = decodeStateVector(readVarUint8Array(decoder));
  const deletes = readVarUint8Array(decoder);
  const founder = readVarUint(decoder);
  return { vector, deletes, founder };
};

/** A record's bytes read. */
export const readRetired = (bytes: Uint8Array): Retired => {
  const { vector, deletes, founder } = partsOf(bytes);
  return { vector, deletes: decodeUpdate(deletes).ds, founder };
};

/**
 * The record after `old` is replaced by a doc `founder` wrote, kept beside
 * `before`, the record of the replacements before it: every client and
 * deletion `old` held is let go with them.
 */
export const retire = (
  old: Doc,
  founder: number,
  before: Uint8Array | null
): Uint8Array => {
  // An update of no structs past the doc's own state: its delete set alone.
  const deletes = encodeStateAsUpdate(old, encodeStateVector(old));
  const vector = decodeStateVector(encodeStateVector(old));
  if (!before) {
    return encodeRetired(vector, deletes, founder);
  }
  const was = partsOf(before);
  for (const [client, clock] of was.vector) {
    vector.set(client, Math.max(clock, vector.get(client) ?? 0));
  }
  return encodeRetired(vector, mergeUpdates([was.deletes, deletes]), founder);
};

/** Whether `item` is a value of a root list. */
const isListValue = (item: Item): boolean =>
  item.parentSub === null &&
  item.parent instanceof AbstractType &&
  item.parent._item === null;

/**
 * A doc for a reader to hold. Yjs empties a deleted item, and with it which
 * element an erased list value was; this one empties it to its id
 * ({@link listIdOf}), so an erase the hub never took can be carried
 * ({@link carryOver}), a reload of the device's copy between or not. The id
 * is some 60 bytes; the element whole, a long stroke's points in it, was 4 KB.
 */
export const heldDoc = (): Doc =>
  new Doc({
    gcFilter: (item) => {
      if (item.content instanceof ContentType && isListValue(item)) {
        return false;
      }
      const { parent, parentSub } = item;
      const id =
        parentSub === LIST_ID_KEY &&
        parent instanceof AbstractType &&
        parent._item?.deleted &&
        isListValue(parent._item) &&
        parent._map.get(LIST_ID_KEY) === item
          ? listIdOf(parent)
          : undefined;
      if (id === undefined) {
        return true;
      }
      // Yjs's own emptying (Item.gc), to the id rather than to nothing.
      item.content = new ContentAny([{ id }]);
      return false;
    },
  });

/** A record of nothing let go: a doc the hub never replaced. */
export const neverRetired = (): Retired => ({
  vector: new Map(),
  deletes: decodeUpdate(encodeStateAsUpdate(new Doc())).ds,
  founder: 0,
});

/** Whether `stale` and `fresh` are copies of one doc, neither the other's replacement: what the hub wrote in `stale`'s meta stands in `fresh` too. */
export const oneDoc = (stale: Doc, fresh: Doc): boolean => {
  const vector = decodeStateVector(encodeStateVector(fresh));
  return [...(stale.share.get("meta")?._map.values() ?? [])].some(({ id }) =>
    reaches(vector, id)
  );
};

/** The record a {@link MESSAGE_REPLACED} carries, read off its decoder past its type (a y-websocket message handler's). */
export const retiredFrom = (decoder: Decoder): Retired =>
  readRetired(readVarUint8Array(decoder));

/**
 * `doc` given a client of its own that none of the replaced docs held, so
 * nothing it writes reads as the old doc's, nor the founder's, whose
 * clock a held next version rebased on the new doc carries on
 * (hub artifacts/shed.ts `shedForked`); call it before it writes.
 */
export const clearOfRetired = (doc: Doc, retired: Retired | null): void => {
  while (
    retired &&
    (retired.vector.has(doc.clientID) || doc.clientID === retired.founder)
  ) {
    doc.clientID = uint32();
  }
};

/** {@link MESSAGE_REPLACED} with record `retired` as its body, as the hub sends it. */
export const replacedMessage = (retired: Uint8Array): Uint8Array => {
  const encoder = createEncoder();
  writeVarUint(encoder, MESSAGE_REPLACED);
  writeVarUint8Array(encoder, retired);
  return toUint8Array(encoder);
};

/** Whether state vector `vector` (a sync step 1's) names a client a replaced doc held: the device holds the old doc. */
export const namesRetired = (
  retired: Retired,
  vector: Map<number, number>
): boolean =>
  [...vector].some(
    ([client, clock]) => clock > 0 && retired.vector.has(client)
  );

/** What a socket that joined with a new doc sends to be told of the replacements `held` slept through: a sync step 1 that names `held` ({@link namesRetired}), which the hub answers with {@link MESSAGE_REPLACED}. y-websocket's sync message is type 0, and y-protocols' step 1 is 0 in it. */
const naming = (held: Doc): Uint8Array => {
  const encoder = createEncoder();
  writeVarUint(encoder, 0);
  writeVarUint(encoder, 0);
  writeVarUint8Array(encoder, encodeStateVector(held));
  return toUint8Array(encoder);
};

/**
 * One reader's swap of the doc it holds for the one the hub replaced it
 * with, for the page's worker (preview overlay/doc-worker.ts) and the
 * dashboard's pane (preview/artifact-doc.ts) alike. The new doc is filled
 * from the hub on a socket of its own, apart. Until it is whole the reader
 * goes on in the one it holds: it shows that, writes there, and keeps that
 * on the device. Then it carries what the hub never took across
 * ({@link carryOver}) and stands on the new one.
 */
export const docSwap = () => {
  let next: { doc: Doc; retired: Retired } | null = null;
  /** The founder of the record the hub was asked to bring up to date. */
  let asked: number | null = null;
  /** The hub answered that ask with the same record: it has no newer. */
  let newest = false;
  const drop = () => {
    next?.doc.destroy();
    next = null;
  };
  return {
    /** The doc on its way, which the socket joins; null while the one held is the hub's own. */
    coming: (): Doc | null => next?.doc ?? null,
    /** The hub replaced the doc: an empty one to fill from it. Replaced again before that one came, the reader waits for this newer one. */
    begin: (retired: Retired): Doc => {
      drop();
      newest = asked === retired.founder;
      asked = null;
      const doc = heldDoc();
      clearOfRetired(doc, retired);
      next = { doc, retired };
      return doc;
    },
    /** The doc on its way let go: the reader starts again from an empty one. */
    drop,
    /**
     * The doc on its way holds the hub's: it, and the record to carry what
     * `held` holds onto it by. Null when none was coming, and when the hub
     * replaced its doc once more before this one's socket joined: this one
     * holds nothing of the founder its record names, and that record tells
     * no deletion of the person's from another's. The hub is asked for the
     * newer one through `send`, and answers with a replacement.
     */
    whole: (
      held: Doc,
      send: (message: Uint8Array) => void
    ): { doc: Doc; retired: Retired } | null => {
      if (!next) {
        return null;
      }
      const { doc, retired } = next;
      const vectorOf = (of: Doc) => decodeStateVector(encodeStateVector(of));
      if (
        !(newest || vectorOf(doc).has(retired.founder)) &&
        namesRetired(retired, vectorOf(held))
      ) {
        asked = retired.founder;
        send(naming(held));
        return null;
      }
      next = null;
      return { doc, retired };
    },
  };
};

/** Whether `update` holds a struct or a deletion of a client a replaced doc held. */
export const updateNamesRetired = (
  retired: Retired,
  update: Uint8Array
): boolean => {
  const { structs, ds } = decodeUpdate(update);
  return (
    structs.some((struct) => retired.vector.has(struct.id.client)) ||
    [...ds.clients.keys()].some((client) => retired.vector.has(client))
  );
};

/**
 * Each root of `doc` typed as what it holds: one no code on this side read
 * stands as Yjs's untyped `AbstractType`, and is read here as a map when
 * it holds no list, else a list. Whether every root is a map or a list.
 */
const typeRoots = (doc: Doc): boolean => {
  for (const [name, type] of [...doc.share]) {
    // Yjs keeps a root no one typed as the base class itself.
    if (Object.getPrototypeOf(type) === AbstractType.prototype) {
      if (type._start === null) {
        doc.getMap(name);
      } else if (type._map.size === 0) {
        doc.getArray(name);
      } else {
        return false;
      }
    } else if (!(type instanceof YMap || type instanceof YArray)) {
      return false;
    }
  }
  return true;
};

/** A doc's value read for another doc, a shared type made again as a new one; null for a type an artifact's doc holds none of (text, XML, a subdoc). */
export const copyOf = (value: unknown): { value: unknown } | null => {
  if (value instanceof YMap) {
    const map = new YMap<unknown>();
    for (const [key, inner] of value.entries()) {
      const copied = copyOf(inner);
      if (!copied) {
        return null;
      }
      map.set(key, copied.value);
    }
    return { value: map };
  }
  if (value instanceof YArray) {
    const values: unknown[] = [];
    for (const inner of value.toArray()) {
      const copied = copyOf(inner);
      if (!copied) {
        return null;
      }
      values.push(copied.value);
    }
    const list = new YArray<unknown>();
    list.push(values);
    return { value: list };
  }
  if (value instanceof AbstractType || value instanceof Doc) {
    return null;
  }
  return { value };
};

/**
 * A new doc holding `doc`'s live content alone, each root map's entries and
 * each root list's values made again in it as one transaction of its own
 * client; null when `doc` holds a type an artifact's doc never does, so it
 * keeps its history rather than lose what can't be copied.
 */
export const rebuilt = (doc: Doc): Doc | null => {
  if (!typeRoots(doc)) {
    return null;
  }
  const fresh = new Doc();
  let whole = true;
  fresh.transact(() => {
    for (const [name, type] of doc.share) {
      const into =
        type instanceof YMap ? fresh.getMap(name) : fresh.getArray(name);
      if (type instanceof YMap && into instanceof YMap) {
        for (const [key, value] of type.entries()) {
          const copied = copyOf(value);
          whole &&= copied !== null;
          into.set(key, copied?.value);
        }
      } else if (type instanceof YArray && into instanceof YArray) {
        const values = type.toArray().map(copyOf);
        whole &&= values.every((one) => one !== null);
        into.push(values.map((one) => one?.value));
      }
    }
  });
  if (!whole) {
    fresh.destroy();
    return null;
  }
  return fresh;
};

/** The id a root list's value is kept by: a canvas element's (y-excalidraw's `Y.Map` of `el`), none for any other. Read off the item, so an erased value in a {@link heldDoc} still has it. */
const listIdOf = (value: unknown): string | undefined => {
  const el: unknown =
    value instanceof YMap
      ? value._map.get(LIST_ID_KEY)?.content.getContent().at(-1)
      : undefined;
  return typeof el === "object" &&
    el !== null &&
    "id" in el &&
    typeof el.id === "string"
    ? el.id
    : undefined;
};

/** Whether `vector` reaches past `id`: the doc it was read off holds it. */
const reaches = (vector: Map<number, number>, id: ID) =>
  id.clock < (vector.get(id.client) ?? 0);

/** The item `doc` holds at `id`, when it holds one there. */
const itemAt = (doc: Doc, vector: Map<number, number>, id: ID) => {
  if (!reaches(vector, id)) {
    return null;
  }
  const struct = getItem(doc.store, id);
  return struct instanceof Item ? struct : null;
};

/** The root entries a device's writes touched: each root map's keys, each root list's values (their root-level items), by root name. */
interface Touched {
  /** The ids of root list values erased, by root name. */
  erased: Map<string, Set<string>>;
  keys: Map<string, Set<string>>;
  values: Map<string, Set<Item>>;
}

/** Root entry of `item` in `doc` noted in `touched`: the key or value it stands under at the root, when that stands undeleted. */
const touchEntry = (doc: Doc, touched: Touched, item: Item) => {
  let at = item;
  while (at.parent instanceof AbstractType && at.parent._item !== null) {
    at = at.parent._item;
  }
  const root = at.parent;
  // An entry overwritten or deleted since holds nothing of the write now.
  if (at.deleted || !(root instanceof AbstractType)) {
    return;
  }
  const name = [...doc.share].find(([, type]) => type === root)?.[0];
  if (name === undefined) {
    return;
  }
  if (at.parentSub === null) {
    touched.values.set(name, (touched.values.get(name) ?? new Set()).add(at));
  } else {
    touched.keys.set(
      name,
      (touched.keys.get(name) ?? new Set()).add(at.parentSub)
    );
  }
};

/** The root entries of `doc` that hold an item past `known`, each client's clock the hub took to. */
const writtenPast = (doc: Doc, known: Map<number, number>): Touched => {
  const touched: Touched = {
    erased: new Map(),
    keys: new Map(),
    values: new Map(),
  };
  for (const [client, structs] of doc.store.clients) {
    const from = known.get(client) ?? 0;
    const last = structs.at(-1);
    if (!last || last.id.clock + last.length <= from) {
      continue;
    }
    for (
      let index = from === 0 ? 0 : findIndexSS(structs, from);
      index < structs.length;
      index += 1
    ) {
      const struct = structs[index];
      if (struct instanceof Item) {
        touchEntry(doc, touched, struct);
      }
    }
  }
  return touched;
};

/** The items of a root list, from its `_start`, the deleted ones too, in order. */
const itemsOf = ({ _start }: { _start: Item | null }): Item[] => {
  const items: Item[] = [];
  for (let item = _start; item !== null; item = item.right) {
    items.push(item);
  }
  return items;
};

/** The id of the value list item `item` holds ({@link listIdOf}). */
const idIn = (item: Item): string | undefined =>
  listIdOf(item.content.getContent().at(-1));

/**
 * The root map keys and root list values `stale` deleted that the hub holds
 * undeleted, added to `touched`: the replaced docs' deletions don't name the
 * item, or `fresh` (its state vector `freshVector`) holds it live. A list
 * value erased and put back stands in `stale` again, and is none of them.
 */
const deletedUnsent = (
  stale: Doc,
  fresh: Doc,
  freshVector: Map<number, number>,
  retired: Retired,
  touched: Touched
) => {
  const unsent = (id: ID): boolean => {
    if (id.clock < (retired.vector.get(id.client) ?? 0)) {
      return !isDeleted(retired.deletes, id);
    }
    if (reaches(freshVector, id)) {
      return !(itemAt(fresh, freshVector, id)?.deleted ?? true);
    }
    return true;
  };
  for (const [name, type] of stale.share) {
    const items = itemsOf(type);
    const standing = new Set(
      items.filter((item) => !item.deleted).map((item) => idIn(item))
    );
    for (const item of items) {
      const id = item.deleted && unsent(item.id) ? idIn(item) : undefined;
      if (id !== undefined && !standing.has(id)) {
        touched.erased.set(
          name,
          (touched.erased.get(name) ?? new Set()).add(id)
        );
      }
    }
    for (const [key, item] of type._map) {
      if (item.deleted && unsent(item.id)) {
        touched.keys.set(name, (touched.keys.get(name) ?? new Set()).add(key));
      }
    }
  }
};

/** Whose writes on the new doc a device's deletion may take: those it was made knowing of. */
interface Seen {
  /** The clients that wrote the old doc's content onto the new one: the replacement's, and any reader's that carried. */
  copied: ReadonlySet<number>;
  staleVector: Map<number, number>;
}

/** Whether the live item `now` of the new doc stands as the replacement or a carry wrote it, or as the device saw it: nobody wrote it since. */
const asSeen = ({ copied, staleVector }: Seen, now: Item): boolean =>
  !now.deleted && (copied.has(now.id.client) || reaches(staleVector, now.id));

/**
 * Key `key` of root map `name` written onto `fresh` as `stale` holds it:
 * its value, or its deletion where `fresh`'s value stands {@link asSeen}.
 * Whether it wrote.
 */
const carryKey = (
  stale: Doc,
  fresh: Doc,
  name: string,
  key: string,
  seen: Seen
): boolean => {
  const from = stale.getMap(name);
  const into = fresh.getMap(name);
  if (from.has(key)) {
    const copied = copyOf(from.get(key));
    if (copied) {
      into.set(key, copied.value);
    }
    return copied !== null;
  }
  const now = into._map.get(key);
  if (now && asSeen(seen, now)) {
    into.delete(key);
    return true;
  }
  return false;
};

/**
 * Root list `name`'s values `item` holds written onto `fresh`: each onto
 * `fresh`'s of the same id, as an edit of it, else at its end. One edited
 * stays whoever made it's (the hub refuses an update that says otherwise),
 * though the device's was erased and put back, a new value there. How many
 * it wrote.
 */
const carryValues = (fresh: Doc, name: string, item: Item): number => {
  const into = fresh.getArray(name);
  let carried = 0;
  for (const value of item.content.getContent()) {
    const copied = copyOf(value);
    if (!copied) {
      continue;
    }
    const id = listIdOf(value);
    const standing =
      id === undefined
        ? undefined
        : into.toArray().find((one) => listIdOf(one) === id);
    if (standing instanceof YMap && value instanceof YMap) {
      for (const [key, inner] of value.entries()) {
        if (!(key === MADE_KEY && standing.has(key))) {
          standing.set(key, copyOf(inner)?.value);
        }
      }
    } else {
      into.push([copied.value]);
    }
    carried += 1;
  }
  return carried;
};

/** Root list `name`'s values of `ids`, erased on the device, erased from `fresh` where they stand {@link asSeen}. How many it erased. */
const carryErased = (
  fresh: Doc,
  name: string,
  ids: ReadonlySet<string>,
  seen: Seen
): number => {
  const into = fresh.getArray(name);
  const gone = itemsOf(into)
    .filter((item) => !item.deleted)
    .flatMap((item) => item.content.getContent().map(() => item))
    .flatMap((item, at) =>
      ids.has(idIn(item) ?? "") && asSeen(seen, item) ? [at] : []
    );
  for (const at of gone.reverse()) {
    into.delete(at, 1);
  }
  return gone.length;
};

/**
 * Every write of `stale`'s that the hub never took, written onto `fresh`
 * by value, as one transaction under `origin`: `stale` is a device's copy
 * of a doc the hub replaced (record `retired`), `fresh` the hub's doc as
 * the device has just synced it. How many entries it wrote.
 *
 * What the hub took is every client's clock to the furthest the replaced
 * docs held or `fresh` holds now; any item of `stale`'s past it is the
 * device's own unsent write. Each such item, nested or not, carries its
 * whole root entry across, when that entry still stands in `stale`: a root
 * map's key, or a root list's value (a canvas element, by its id). A key
 * or a list value `stale` deleted is carried as its deletion when the hub
 * holds that item undeleted, and only onto a value that stands as the
 * replacement wrote it or as the device last saw it, so it never deletes
 * what another wrote since. A list value's needs a {@link heldDoc}.
 *
 * `only`, when given, names the root maps and lists carried.
 */
export const carryOver = (
  stale: Doc,
  fresh: Doc,
  retired: Retired,
  origin: unknown,
  only: (root: string) => boolean = () => true
): number => {
  if (!(typeRoots(stale) && typeRoots(fresh))) {
    return 0;
  }
  const freshVector = decodeStateVector(encodeStateVector(fresh));
  const known = new Map(retired.vector);
  for (const [client, clock] of freshVector) {
    known.set(client, Math.max(clock, known.get(client) ?? 0));
  }
  const touched = writtenPast(stale, known);
  deletedUnsent(stale, fresh, freshVector, retired, touched);
  const seen: Seen = {
    copied: new Set([retired.founder, ...(retired.carriers ?? [])]),
    staleVector: decodeStateVector(encodeStateVector(stale)),
  };
  let carried = 0;
  const wanted = ([name]: [string, unknown]) => only(name);
  fresh.transact(() => {
    for (const [name, keys] of [...touched.keys].filter(wanted)) {
      for (const key of keys) {
        carried += carryKey(stale, fresh, name, key, seen) ? 1 : 0;
      }
    }
    for (const [name, ids] of [...touched.erased].filter(wanted)) {
      carried += carryErased(fresh, name, ids, seen);
    }
    for (const [name, items] of [...touched.values].filter(wanted)) {
      for (const item of items) {
        carried += carryValues(fresh, name, item);
      }
    }
  }, origin);
  return carried;
};
