/**
 * A one-time move, for the update after which a page's own origin no longer
 * keeps the person's words (core page-writes.ts). Before it, a page kept
 * every comment and reply made on it that had not reached the hub in its
 * own origin's storage: the doc's copy in IndexedDB
 * ({@link OLD_COPY}`<id>`), and those the hub refused in localStorage
 * ({@link refusedKeys}). A script of that page's could have written there
 * too, so none of it is the person's word any more: the dashboard takes it
 * over as drafts, each shown whole as plain text, and only the person's own
 * press on Send makes one a comment.
 *
 * Its parts, all of them this move's alone:
 *
 * - hub unsent-origins.ts: the origins that stood when the hub first ran
 *   this version, and which artifacts each serves;
 * - the page at {@link UNSENT_PATH} (preview overlay/unsent.ts), opened
 *   unseen on each of them by the dashboard, which reads the old stores
 *   there and lets go of them once the dashboard has them on disk;
 * - the dashboard's preview/unsent-words.ts, which opens it once per origin
 *   and keeps the drafts until each is sent or deleted;
 * - a tab found at a page's own address, which goes by {@link UNSENT_PATH} to
 *   the artifact's own tab on the dashboard and brings along what its origin
 *   kept in a tab ({@link UNSENT_ASKED}; hub preview-server/serve.ts
 *   `toOwnTab`);
 * - preview overlay/refused-words.ts, what localStorage kept of them, read;
 * - preview overlay/old-copy.ts, by which a page's own worker takes the rest
 *   of the old copy: ink, a canvas's drawing, and picks its seal proves.
 *
 * All of it can be deleted once no device that last opened CawCo before the
 * update is still expected back: a page's copy of an artifact is let go
 * after 30 days unopened (core doc-link.ts `tendDeviceDocs`), so from
 * 2027-02 on nothing is left to move.
 */

import type { CommentAttachment } from "./comments/attachment";
import {
  attachmentsProblem,
  COMMENT_LIMITS,
  entryBytes,
  goneOf,
  isObject,
  type Pin,
  readPins,
  type ThreadEntry,
  threadBytes,
  writeEntry,
  writePin,
} from "./comments/model";
import { hasPinParts } from "./comments/validate";
import type { MapDoc } from "./doc-maps";
import type { InkGroup } from "./ink";
import { commentsFull } from "./words/comment-lines";

/** The page that reads an origin's old stores for the dashboard that frames it. */
export const UNSENT_PATH = "/__cawco/unsent";
/** Its script (preview overlay/unsent.ts). */
export const UNSENT_SCRIPT_PATH = "/__cawco/unsent.js";
/** It says what it found: `drafts`, an {@link UnsentDraft} each. */
export const UNSENT_FOUND = "cawco:unsent-found";
/** The dashboard has those of `artifacts` on disk: the old stores may let them go. */
export const UNSENT_KEPT = "cawco:unsent-kept";
/** The old stores let them go. */
export const UNSENT_MOVED = "cawco:unsent-moved";

/** On an artifact's own address in the dashboard: a page's own tab hands over what its origin kept, the drafts as JSON after the `#`. */
export const UNSENT_ASKED = "unsent";

/** An old copy's database's name, before its artifact's id. */
export const OLD_COPY = "cawco-artifact:";

/** The localStorage keys a page kept the hub's refusals of artifact `id` under: its comments, and its replies. */
export const refusedKeys = (id: string): { pins: string; replies: string } => ({
  pins: `cawco-refused-pins:${id}`,
  replies: `cawco-refused-page-replies:${id}`,
});

/** What of one pin had not been sent: the pin as it stood, its thread those entries alone, and the ink it stands on. */
export interface UnsentDraft {
  artifact: string;
  ink?: InkGroup;
  pin: Pin;
}

/** The ink `pin` stands on in `doc`; undefined for none. */
export const inkUnder = (doc: MapDoc, pin: Pin): InkGroup | undefined =>
  pin.ink
    ? (doc.getMap<InkGroup>("ink").get(pin.ink) ??
      doc.getMap<InkGroup>("moved").get(pin.ink))
    : undefined;

/** Every pin of `doc`, a page's old copy of artifact `artifact`, with an entry of the person's never sent. */
export const draftsIn = (doc: MapDoc, artifact: string): UnsentDraft[] => {
  const gone = goneOf(doc);
  return [...readPins(doc).values()].flatMap((pin) => {
    const thread = pin.thread.filter(
      (entry) => entry.by === "person" && !entry.sentAt
    );
    if (gone.has(pin.id) || thread.length === 0) {
      return [];
    }
    const ink = inkUnder(doc, pin);
    return [{ artifact, pin: { ...pin, thread }, ...(ink ? { ink } : {}) }];
  });
};

/** `draft`'s entries whose ids are none of `ids`: those its pin's thread holds already, sent meanwhile, are never sent twice. */
export const lacking = (
  draft: UnsentDraft,
  ids: readonly string[]
): ThreadEntry[] => draft.pin.thread.filter((entry) => !ids.includes(entry.id));

/** What of `drafts` `doc`, which holds the hub's, still lacks: none of a comment deleted since, nor what it holds already. */
export const stillUnsent = (
  drafts: readonly UnsentDraft[],
  pins: ReadonlyMap<string, Pick<Pin, "thread">>,
  gone: { has: (id: string) => boolean }
): UnsentDraft[] =>
  drafts.flatMap((draft) => {
    const ids = pins.get(draft.pin.id)?.thread.map((entry) => entry.id) ?? [];
    const thread = lacking(draft, ids);
    return thread.length === 0 || gone.has(draft.pin.id)
      ? []
      : [{ ...draft, pin: { ...draft.pin, thread } }];
  });

/**
 * The person sends `draft`: written into `doc` as said now, its entries
 * under the ids they had, so it stands once however often it is written:
 * a comment of its own, numbered next, with the ink it stands on where the
 * doc lacks it, or its entries in the thread `doc` holds already. The pin,
 * or why it wasn't kept.
 */
export const sendDraft = (doc: MapDoc, draft: UnsentDraft): Pin | string => {
  const pins = readPins(doc);
  const at = new Date().toISOString();
  const thread = draft.pin.thread.map((entry) => ({ ...entry, at }));
  const holds = threadBytes(pins.values());
  const adds = thread.reduce((sum, entry) => sum + entryBytes(entry), 0);
  if (holds + adds > COMMENT_LIMITS.bytes) {
    return commentsFull(holds, COMMENT_LIMITS.bytes, "reply");
  }
  const on = pins.get(draft.pin.id);
  const { ink } = draft;
  const pin = on
    ? { ...on, thread: [...on.thread, ...thread] }
    : {
        ...draft.pin,
        at,
        number: Math.max(0, ...[...pins.values()].map((one) => one.number)) + 1,
        thread,
      };
  doc.transact(() => {
    if (on) {
      for (const entry of thread) {
        writeEntry(doc, pin.id, entry);
      }
      return;
    }
    const inks = doc.getMap<InkGroup>("ink");
    if (ink && !inks.has(ink.id)) {
      inks.set(ink.id, ink);
    }
    writePin(doc, pin);
  });
  return pin;
};

/** Characters a reader never sees that say something to an agent: controls and formats, private and unassigned ones, and the variation selectors past the sixteen a glyph takes. */
const UNSEEN =
  /(?!\n|\t|\u200C|\u200D)[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}]|[\u{E0100}-\u{E01EF}]/gu;
/** More than one joiner or selector in a row, which no writing has. */
const JOINERS =
  /(\u200C|\u200D|[\uFE00-\uFE0F])(?:\u200C|\u200D|[\uFE00-\uFE0F])+/gu;

/** `text` with nothing in it the person can't see. */
const seen = (text: string): string =>
  text
    .replaceAll("\r\n", "\n")
    .replaceAll(UNSEEN, "")
    .replaceAll(JOINERS, "$1");

/** One entry as a draft keeps it, made anew from what is read of it; null for none. */
const entryOf = (value: unknown): ThreadEntry | null => {
  if (!(isObject(value) && typeof value.id === "string" && value.id !== "")) {
    return null;
  }
  if (value.by !== "person" || value.sentAt !== undefined) {
    return null;
  }
  const text = typeof value.text === "string" ? seen(value.text).trim() : "";
  const attachments =
    Array.isArray(value.attachments) &&
    attachmentsProblem(value.attachments) === null
      ? (value.attachments as CommentAttachment[])
      : [];
  if (!(text || attachments.length > 0)) {
    return null;
  }
  return {
    id: value.id,
    by: "person",
    at: typeof value.at === "string" ? value.at : new Date(0).toISOString(),
    text,
    ...(attachments.length > 0
      ? {
          attachments: attachments.map((one) => ({
            ...one,
            name: seen(one.name),
          })),
        }
      : {}),
  };
};

/** A draft as the page's origin said it, read and made anew: only what a comment holds, unheld and unsent; null for anything else. */
export const readDraft = (value: unknown): UnsentDraft | null => {
  if (!(
    isObject(value) &&
    typeof value.artifact === "string" &&
    hasPinParts(value.pin) &&
    Array.isArray(value.pin.elements)
  )) {
    return null;
  }
  const { pin } = value;
  const thread = pin.thread.flatMap((entry: unknown) => entryOf(entry) ?? []);
  if (thread.length === 0) {
    return null;
  }
  // Ink its own alone, and never said to be sent.
  const ink =
    isObject(value.ink) &&
    typeof value.ink.id === "string" &&
    value.ink.id === pin.ink &&
    Array.isArray(value.ink.strokes);
  return {
    artifact: value.artifact,
    ...(ink
      ? {
          ink: {
            ...(value.ink as unknown as InkGroup),
            sentAt: undefined,
          },
        }
      : {}),
    pin: {
      id: pin.id,
      number: pin.number,
      kind: "comment",
      by: "person",
      at: thread[0]?.at ?? "",
      anchor: pin.anchor,
      elements: pin.elements,
      ...(ink ? { ink: pin.ink } : {}),
      ...(isObject(pin.point) &&
      typeof pin.point.x === "number" &&
      typeof pin.point.y === "number"
        ? { point: { x: pin.point.x, y: pin.point.y } }
        : {}),
      ...(typeof pin.title === "string" ? { title: seen(pin.title) } : {}),
      thread,
    },
  };
};
