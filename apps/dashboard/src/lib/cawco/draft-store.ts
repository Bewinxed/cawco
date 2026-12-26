/**
 * The composer's unsent words across a reload and across tabs
 * (kept-drafts.ts): a conversation's, New Session's prompt, a parked start's.
 * A record holds everything the composer holds, the text, the images (as
 * Blobs), the file attachments and the canvas. A comment's unsaid words
 * and chips wait here too (preview/comment-drafts.svelte.ts), so it stands
 * outside the transcript: an artifact's own tab, which loads none of the
 * transcript's modules, keeps its comments' drafts through it.
 */

import { isImageMediaType } from "@cawco/core/attachments";
import { transcriptWords } from "@cawco/core/words/transcript";
import { quote } from "@cawco/providers/quote";
import { z } from "zod";
import {
  DraftPlaceSchema,
  DraftRecordSchema,
} from "#lib/cawco/stored-shapes.js";
import { IconPen } from "#lib/icons.js";
import { newId } from "#lib/platform/id.js";
import { toast } from "#lib/platform/toasts.js";
import { DRAFTS, database } from "./idb";
import { KeptDrafts, type KeptRecord } from "./kept-drafts";
import type { ComposeTarget } from "./preview/wire";
import type {
  DraftCanvas,
  DraftContent,
  PendingFile,
  PendingText,
} from "./transcript/composer-draft.svelte";

/** Where a comment being written stands on its page: its target as the page named it, the point on it, and whether its composer is open or parked on its pill. */
export interface DraftPlace {
  inkId?: string;
  parked: boolean;
  point?: { x: number; y: number };
  target: ComposeTarget;
}

/** A draft as a store opens it: `from` and `mine` are kept-drafts.ts `openAtOnce`'s. */
export interface OpenedDraft<C> {
  content: C;
  from?: string;
  mine: Promise<boolean>;
  /** This tab's own, never another's. */
  own: boolean;
  place?: DraftPlace | null;
}

/** Where one kind of draft is kept, a box at a time. */
export interface DraftStore<C> {
  /** A draft of nothing: saved, it ends the box's. */
  empty: C;
  /** The draft the box was opened on goes back to its tab, open after all. */
  giveBack: (box: string) => Promise<void>;
  /** The draft the box opens on, or null; `wanted` says until when a gone tab's is taken, `was` the key this tab kept its own under before. */
  open: (
    box: string,
    wanted: () => boolean,
    was?: string | null
  ) => Promise<OpenedDraft<C> | null>;
  save: (box: string, content: C, place?: DraftPlace | null) => Promise<void>;
}

/** A file as a stored draft keeps it: the hub's reference, or its bytes to upload again; neither where the browser wouldn't keep them. */
export type StoredFile = Pick<
  PendingFile,
  "as" | "height" | "name" | "mediaType" | "size" | "ref" | "width"
> & {
  blob?: Blob;
};

/**
 * A picture as a stored draft keeps it: base64, as the draft and a send hold
 * it, because WebKit keeps no Blob in a private window and refused the whole
 * record with it, words and all. Drafts stored before hold a Blob.
 */
export type StoredImage = { mediaType: string; name: string } & (
  { data: string } | { blob: Blob }
);

export interface DraftRecord extends KeptRecord {
  /** The canvas the message carries; absent on a record stored before canvases. */
  canvas?: DraftCanvas | null;
  /** Absent on a record stored before files could be attached. */
  files?: StoredFile[];
  images: StoredImage[];
  /** A comment's, where it stands, null for nowhere yet; absent on one from before a comment's words and its place were kept together, and on every other draft. */
  place?: DraftPlace | null;
  /** The record's key (kept-drafts.ts): the store was made for conversations' alone. */
  sessionId: string;
  /** What the record weighs: its pictures' and files' bytes as kept, plus two per character. */
  size: number;
  text: string;
  texts: PendingText[];
}

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const isEmpty = (draft: {
  canvas?: DraftCanvas | null;
  files?: readonly unknown[];
  images: readonly unknown[];
  text: string;
  texts: readonly unknown[];
}) =>
  !(
    draft.canvas ||
    draft.text ||
    draft.images.length ||
    draft.texts.length ||
    draft.files?.length
  );

/** Which attachments a record holds, each by what tells it from the rest: its bytes are no part of a note. */
const attached = (
  record: Pick<DraftRecord, "canvas" | "files" | "images" | "texts">
) => ({
  canvas: record.canvas?.id ?? null,
  files: (record.files ?? []).map(fileMark),
  images: record.images.map(imageMark),
  texts: record.texts.map(textMark),
});
const fileMark = ({ name, size }: StoredFile): string => `${size} ${name}`;
const weightOf = (image: StoredImage): number =>
  "data" in image ? image.data.length : image.blob.size;
const imageMark = (image: StoredImage): string =>
  `${weightOf(image)} ${image.name}`;
const textMark = ({ content, name }: PendingText): string =>
  `${content.length} ${name}`;

/** What of a record is noted until it is stored (kept-drafts.ts): its text, where it stands, and the attachments it stood with. */
const WordsSchema = z.object({
  canvas: z.string().nullable(),
  files: z.array(z.string()),
  images: z.array(z.string()),
  place: DraftPlaceSchema.nullable().optional(),
  text: z.string(),
  texts: z.array(z.string()),
});

/** Noted words on the record stored: with the attachments stored that they stood with, never one taken off or sent since. */
function layWords(
  noted: unknown,
  on: DraftRecord | undefined
): DraftRecord | undefined {
  const { data } = WordsSchema.safeParse(noted);
  if (!data) {
    return;
  }
  const { place = on?.place, text } = data;
  return {
    sessionId: "",
    size: 2 * text.length,
    updatedAt: 0,
    ...on,
    canvas: on?.canvas?.id === data.canvas ? on?.canvas : null,
    files: on?.files?.filter((one) => data.files.includes(fileMark(one))) ?? [],
    images:
      on?.images.filter((one) => data.images.includes(imageMark(one))) ?? [],
    place,
    text,
    texts: on?.texts.filter((one) => data.texts.includes(textMark(one))) ?? [],
  };
}

const drafts = new KeptDrafts<DraftRecord>({
  notes: "drafts",
  words: (record) =>
    ({
      ...attached(record),
      place: record.place,
      text: record.text,
    }) satisfies z.output<typeof WordsSchema>,
  lay: layWords,
  bare: isEmpty,
  open: database,
  store: DRAFTS,
  read: (raw) => DraftRecordSchema.optional().catch(undefined).parse(raw),
  keyOf: ({ sessionId }) => sessionId,
  under: (sessionId, record) => ({ ...record, sessionId }),
  // The bytes of a file still on its way to the hub: a Blob, too large to keep as text.
  lighter: (record) => ({
    ...record,
    files: record.files?.map(({ blob: _bytes, ...file }) => file),
  }),
  dropped: ({ text }) => {
    const first = quote(text);
    toast.info(
      transcriptWords.draftDropped(
        first ? `"${first}"` : "a draft with attachments and no words"
      ),
      { icon: IconPen }
    );
  },
});

/** What became of a file a reload cut short: tried again from its bytes, or attached again without them. */
const cutShort = ({ blob }: StoredFile): string =>
  blob
    ? "The page reloaded before it finished."
    : "The page reloaded before it finished. Attach it again.";

/** A record as the composer holds it. */
async function contentOf(record: DraftRecord): Promise<DraftContent> {
  return {
    text: record.text,
    // A kept picture of a type no session takes is one its composer would
    // refuse now: it is not put back.
    images: await Promise.all(
      record.images.flatMap((image) => {
        const { mediaType, name } = image;
        return isImageMediaType(mediaType)
          ? [
              (async () => ({
                name,
                mediaType,
                data: "data" in image ? image.data : await base64Of(image.blob),
              }))(),
            ]
          : [];
      })
    ),
    texts: record.texts,
    // A file whose upload a reload cut short is one to try again.
    files: (record.files ?? []).map((file) => ({
      ...file,
      id: newId(),
      progress: file.ref ? 1 : 0,
      // A picture's thumb is the hub's own copy: its bytes left with the tab.
      ...(file.as === "image" && file.ref ? { preview: file.ref } : {}),
      ...(file.ref ? {} : { error: cutShort(file) }),
    })),
    // Back as its chip: a reload opens nothing over the field by itself.
    canvas: record.canvas ? { ...record.canvas, folded: true } : null,
  };
}

/**
 * The draft `box` opens on, or null: this tab's, else at once the newest a
 * gone tab left there, `from` naming that tab (`giveBack`).
 * `wanted` says until when one is taken. `was` is the key this tab kept its
 * draft under before each tab kept its own in one box.
 */
async function openDraft(
  box: string,
  wanted: () => boolean = () => true,
  was?: string | null
): Promise<OpenedDraft<DraftContent> | null> {
  const [before] = was ? await drafts.all(was) : [];
  if (was && before) {
    await drafts.write([[box, before]]);
    await drafts.end(was);
  }
  const opened = await drafts.openAtOnce(box, wanted);
  if (!opened) {
    return null;
  }
  const { from, mine, own, record } = opened;
  const content = await contentOf(record);
  return { content, from, mine, own, place: record.place };
}

/** The words of {@link openDraft} alone. */
export const loadDraft = async (box: string): Promise<DraftContent | null> =>
  (await openDraft(box))?.content ?? null;

/** Every tab's draft in `box` ends, with what it was for. */
export const endDraft = (box: string): Promise<void> => drafts.end(box);

/** Stores this tab's draft in `box`, and where it stands, or ends it when there is neither. */
export function saveDraft(
  box: string,
  draft: DraftContent,
  place?: DraftPlace | null
): Promise<void> {
  if (isEmpty(draft) && !place) {
    return drafts.write([[box, null]]);
  }
  const images = draft.images.map(({ data, mediaType, name }) => ({
    data,
    mediaType,
    name,
  }));
  // The hub keeps a file it has; only one it does not have keeps its bytes here.
  const files: StoredFile[] = draft.files.map(
    ({ as, blob, height, mediaType, name, ref, size: weighs, width }) => ({
      ...(as ? { as } : {}),
      ...(height && width ? { height, width } : {}),
      mediaType,
      name,
      size: weighs,
      ...(ref ? { ref } : { blob }),
    })
  );
  const size =
    images.reduce((sum, image) => sum + weightOf(image), 0) +
    files.reduce((sum, file) => sum + (file.blob?.size ?? 0), 0) +
    2 *
      (draft.text.length +
        (draft.canvas?.thumb?.length ?? 0) +
        draft.texts.reduce((sum, t) => sum + t.content.length, 0));
  const record: DraftRecord = {
    sessionId: box,
    place,
    text: draft.text,
    images,
    texts: draft.texts,
    files,
    canvas: draft.canvas,
    size,
    updatedAt: Date.now(),
  };
  return drafts.write([[box, record]]);
}

/** Every composer's store, as what keeps its draft reads and writes it. */
export const composerDrafts: DraftStore<DraftContent> = {
  empty: { text: "", images: [], texts: [], files: [], canvas: null },
  giveBack: (box) => drafts.giveBack(box),
  open: openDraft,
  save: saveDraft,
};
