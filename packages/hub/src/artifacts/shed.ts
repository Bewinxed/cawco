/**
 * An artifact's doc shed of its deleted history: a new doc built from its
 * live values (core doc-swap.ts `rebuilt`) in place of its log, with the
 * record of what it let go (`retire`), which tells a device holding the old
 * doc to take the new one (artifacts/sync.ts).
 *
 * The hub sheds a doc when its history outweighs its content: when the
 * whole doc, encoded, is at least {@link SHED_WHEN} times what its live
 * content alone encodes to. A shed costs every device that holds the doc
 * one download of the live content (each takes the new doc whole), and
 * history costs every open of the doc its whole size, so it pays once the
 * history is as large as the content. The design-system board held 4.2 MB
 * for some 350 KB of live JSON (2026-11-26): 396,996 of its 397,460 items
 * were deleted overwrites of its pins' places.
 *
 * A doc with a held next version (artifacts/versions.ts `holdNext`) is shed
 * with it ({@link shedForked}): the held doc is made again on the parent's
 * new doc, its own writes since the fork written onto it by value (core
 * doc-swap.ts `carryOver`), so merging it into the parent still brings what
 * its maker changed and nothing else. The cawco.dev landing page's doc held
 * 14.1 MB for 400 KB of live content (2026-12-05), kept whole for two
 * weeks behind its held version.
 */
import {
  carryOver,
  copyOf,
  readRetired,
  rebuilt,
  retire,
} from "@cawco/core/doc-swap";
import {
  applyUpdate,
  Doc,
  decodeStateVector,
  encodeStateAsUpdate,
  encodeStateVector,
} from "yjs";

/** How many times its live content's size a doc's whole is when its history is shed: history at least as large as the content. */
const SHED_WHEN = 2;

/** A shed's outcome: the new doc's whole state, the record to keep, and the sizes it went between. */
export interface Shed {
  /** The new doc, encoded: the log's one snapshot. */
  live: Uint8Array;
  /** The record of what was let go, every earlier shed's within it (core doc-swap.ts `retire`). */
  retired: Uint8Array;
  /** What the old doc encoded to, bytes. */
  was: number;
}

/**
 * `doc` shed, when its history outweighs its content ({@link SHED_WHEN});
 * `whole` is `encodeStateAsUpdate(doc)`, and `before` the artifact's record
 * of the sheds before. Null when it is kept as it is: its history is
 * smaller, or it holds a type a new doc can't be built from.
 */
export const shedOf = (
  doc: Doc,
  whole: Uint8Array,
  before: Uint8Array | null
): Shed | null => {
  const fresh = rebuilt(doc);
  if (!fresh) {
    return null;
  }
  const live = encodeStateAsUpdate(fresh);
  const founder = fresh.clientID;
  fresh.destroy();
  if (whole.length < SHED_WHEN * live.length) {
    return null;
  }
  return { live, retired: retire(doc, founder, before), was: whole.length };
};

/** A shed said in the hub's log: whose doc, from what size to what. */
export const shedLine = (id: string, shed: Shed): string =>
  `[artifacts] ${id}: its doc shed its deleted history, ${shed.was.toLocaleString("en")} bytes to ${shed.live.length.toLocaleString("en")}`;

/**
 * The keys of `parent`'s root maps whose value it wrote since `held` was
 * forked from it: their item is one `held` never held.
 */
const writtenSinceFork = (parent: Doc, held: Doc): [string, string][] => {
  const heldVector = decodeStateVector(encodeStateVector(held));
  const written: [string, string][] = [];
  for (const [name, type] of parent.share) {
    for (const [key, item] of type._map) {
      if (
        !item.deleted &&
        item.id.clock >= (heldVector.get(item.id.client) ?? 0)
      ) {
        written.push([name, key]);
      }
    }
  }
  return written;
};

/**
 * Each of `written`, a key `parent` wrote since the fork, written again
 * onto `rebased` as `parent` holds it where carrying the held doc's writes
 * deleted it: the held doc deleted the value it was forked with, and a
 * merge of it would have left the parent's later one standing.
 */
const keepWrittenSince = (
  parent: Doc,
  rebased: Doc,
  written: [string, string][]
) => {
  rebased.transact(() => {
    for (const [name, key] of written) {
      const into = rebased.getMap(name);
      const copied = into.has(key)
        ? null
        : copyOf(parent.getMap(name).get(key));
      if (copied) {
        into.set(key, copied.value);
      }
    }
  });
};

/** A doc as a shed reads it: the doc, its whole state encoded, and its record of the sheds before (null for none). */
export interface ShedInput {
  before: Uint8Array | null;
  doc: Doc;
  whole: Uint8Array;
}

/**
 * Artifact doc `parent` and its held next version `held` shed together,
 * when either's history outweighs its content ({@link SHED_WHEN}): the
 * parent a new doc of its live values, the held version that same new doc
 * with every write it made since the fork carried onto it by value (core
 * doc-swap.ts `carryOver`, its writes being the structs past the parent's
 * record), written as the parent's founder past the founder's own clock.
 * A merge of the held version into the parent (artifacts/docs.ts `merge`)
 * reads the structs the parent lacks, which are those writes alone, as it
 * read them before. Both records name the one founder, and no doc loaded
 * from either writes as it (core doc-swap.ts `clearOfRetired`). Null when
 * the pair is kept as it is: neither's history is larger, or either holds a
 * type a new doc can't be built from.
 */
export const shedForked = (
  parent: ShedInput,
  held: ShedInput
): { held: Shed; parent: Shed } | null => {
  const heldCopy = rebuilt(held.doc);
  if (!heldCopy) {
    return null;
  }
  heldCopy.destroy();
  const fresh = rebuilt(parent.doc);
  if (!fresh) {
    return null;
  }
  const live = encodeStateAsUpdate(fresh);
  const founder = fresh.clientID;
  fresh.destroy();
  const parentRetired = retire(parent.doc, founder, parent.before);
  const rebased = new Doc();
  applyUpdate(rebased, live);
  // Taken after the founder's structs are in: Yjs gives a doc a new client
  // when an update it applies writes as its own.
  rebased.clientID = founder;
  const since = writtenSinceFork(parent.doc, held.doc);
  carryOver(held.doc, rebased, readRetired(parentRetired), null);
  keepWrittenSince(parent.doc, rebased, since);
  const heldLive = encodeStateAsUpdate(rebased);
  rebased.destroy();
  if (
    parent.whole.length < SHED_WHEN * live.length &&
    held.whole.length < SHED_WHEN * heldLive.length
  ) {
    return null;
  }
  return {
    parent: { live, retired: parentRetired, was: parent.whole.length },
    held: {
      live: heldLive,
      retired: retire(held.doc, founder, held.before),
      was: held.whole.length,
    },
  };
};
