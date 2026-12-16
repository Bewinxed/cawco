/**
 * What one conversation has half-written: the text and the attachments.
 *
 * It belongs to the conversation, not to whichever composer is drawing it.
 * A desk draws one composer per pane, each over its own draft; a phone
 * draws ONE composer for the whole deck and points it at the draft of
 * whichever conversation is in front, so a swipe between chats changes the
 * words in the box without the box moving. `SessionPane` holds one of these
 * per conversation for as long as the conversation is open, and keeps it
 * across a reload through `draft-store.ts`.
 */

import { type ImageMediaType, isImageMediaType } from "@cawco/core/attachments";
import { eachFileOnce } from "@cawco/core/comments/model";
import { detach } from "@cawco/core/detach";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { harnessName } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import type { SuggestionPlace } from "@cawco/core/project-suggestions";
import { pictureWords } from "@cawco/core/words/pictures";
import { SvelteSet } from "svelte/reactivity";
import { failureWords } from "#lib/platform/hub-read.js";
import { newId } from "#lib/platform/id.js";
import type { SendExtras } from "../send-store";
import { uploadFile } from "./file-upload";

/** A paste longer than this rides as a named attachment, not inline text. */
const LARGE_PASTE = 1200;

/** The largest file that rides as text, folded into the turn. */
// @limit measured: the person's longest send is 216 KiB of 9,512 (sent_message_bodies, 2026-09-28 to 2026-11-26)
const TEXT_LIMIT = 1024 * 1024;

/** base64 without the `data:` prefix — the wire shape images travel in. */
function readImage(
  file: File,
  mediaType: ImageMediaType
): Promise<PendingImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve({
        mediaType,
        data: result.slice(result.indexOf(",") + 1),
        name: file.name,
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** A file's words, when it is small and reads as UTF-8 text; else undefined. */
async function textOf(file: File): Promise<string | undefined> {
  if (file.size > TEXT_LIMIT) {
    return;
  }
  let text: string | undefined;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer()
    );
  } catch {
    // Not UTF-8: a file, not a text.
  }
  return text?.includes("\u0000") ? undefined : text;
}

export interface PendingImage {
  data: string;
  mediaType: ImageMediaType;
  name: string;
}

export interface PendingText {
  content: string;
  kind: "text";
  name: string;
}

/**
 * A file that is neither a picture nor text: uploading to the hub as soon as
 * it is attached, then ready (`ref`), or failed (`error`) and kept with its
 * bytes so a tap tries it again. A draft that keeps everything by reference
 * (a comment's) holds its pictures and its long pastes this way too, each
 * saying which it is (`as`).
 */
export interface PendingFile {
  /** What it is beside a file, in a draft that keeps everything by reference: a picture, or a long paste. */
  as?: "image" | "text";
  /** Its bytes, while this tab may have to upload them (again). */
  blob?: Blob;
  error?: string;
  /** A picture's pixels, read as it was attached. */
  height?: number;
  id: string;
  mediaType: string;
  name: string;
  /** A picture's thumb (a data URL), drawn while it uploads and after. */
  preview?: string;
  /** How far its upload has gone, 0 to 1. */
  progress: number;
  /** The hub's reference, once it has the file. */
  ref?: string;
  size: number;
  width?: number;
}

/** A picture's pixels, from its own bytes; none when it doesn't decode. */
function pixelsOf(
  src: string
): Promise<{ height: number; width: number } | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/**
 * The canvas the message carries (Projects spec §5.10): a draft canvas
 * artifact, standing over the field or folded to its chip. Send carries
 * its file, its outline and its picture.
 */
export interface DraftCanvas {
  /** Folded to its chip; otherwise it stands in the composer. */
  folded: boolean;
  id: string;
  name: string;
  /** Its picture as the chip shows it, base64 PNG; null until drawn. */
  thumb: string | null;
}

/** What a stored draft is made of: the composer's own pieces. */
export interface DraftContent {
  canvas: DraftCanvas | null;
  files: PendingFile[];
  images: PendingImage[];
  text: string;
  texts: PendingText[];
}

/**
 * The queued messages whose words are in a composer, by uuid, whichever
 * conversation's: their bubbles fold to their tag while the words are away.
 */
export const liftedIds = new SvelteSet<string>();

/**
 * A queued message whose words are in the composer for editing (lift.svelte.ts).
 * What the composer held before steps aside until they go back.
 */
export interface Lift {
  /** What the composer held, kept whole until the words go back. */
  aside: DraftContent;
  /** The queued message, by its uuid. */
  id: string;
  instanceId: string;
  /** Its words as they are queued: what goes back when the edit is kept. */
  words: string;
}

/**
 * Each conversation's composer draft while its pane stands, by its id
 * (SessionPane registers its own): what reaches a conversation's composer
 * from outside it.
 */
export const paneDrafts = new Map<string, ComposerDraft>();

export class ComposerDraft {
  /**
   * Everything attached goes up to the hub as it is attached and rides as
   * the hub's reference (a comment's draft: attachments design §1): a
   * picture keeps its thumb, a long paste becomes a text file, and any file
   * is a file, never folded in as text. A conversation's draft keeps
   * pictures and small texts inline.
   */
  readonly byReference: boolean;
  /**
   * The harness of the session it is written to, when it is one session's:
   * a Claude Code session takes Anthropic's four picture types alone, and a
   * picture of another is refused as it is attached.
   */
  harness = $state<HarnessKind | undefined>();
  constructor({ byReference = false }: { byReference?: boolean } = {}) {
    this.byReference = byReference;
  }
  text = $state("");
  images = $state<PendingImage[]>([]);
  texts = $state<PendingText[]>([]);
  files = $state<PendingFile[]>([]);
  canvas = $state<DraftCanvas | null>(null);
  /**
   * Set when something outside the composer put words back — a failed send
   * restored by Edit. The composer drawing this draft focuses its field and
   * clears the flag.
   */
  focusWanted = $state(false);
  /**
   * The asks answered in this conversation's composer since the first of a
   * run came up ("2 of 3"): kept with the draft, so a composer drawn again
   * (a phone's sheet closed and opened) goes on counting where it was.
   */
  askRun = $state(0);
  /** The ask of that run its composer took up last, by its id: counted once it waits no more. */
  askTaken: string | null = null;
  /**
   * The message last emptied into a send, kept whole until the hub takes it
   * (`settle`). A reload in that gap, or after the send failed, brings it
   * back rather than losing it.
   */
  unsent = $state<DraftContent | null>(null);
  /** The queued message being edited here, while its words are in the field. */
  lifted = $state<Lift | null>(null);
  /**
   * What became of this conversation's last queued edit, when it did not go
   * as asked: said over the field until the next keystroke or send.
   */
  notice = $state("");
  /**
   * The suggestion last pressed into this draft, its words as the press put
   * them and the place it stood: the send after it takes it out of the
   * project's set, its words as they stood or changed.
   */
  pressed = $state<{ place: SuggestionPlace; text: string } | null>(null);

  /**
   * Words asked of the session from outside its composer (Files' empty
   * state, The Empty Starts Work Rule) into the field, the caret after them:
   * nothing is sent, and they are the person's to edit. They are no
   * suggestion's, so they take the place of any suggestion pressed before.
   */
  ask(words: string): void {
    this.text = words;
    this.pressed = null;
    this.focusWanted = true;
  }

  /**
   * The composer's own attach picker, asked for from outside it (Files'
   * empty Attachments): the composer drawing this draft opens it and clears
   * the flag.
   */
  pickWanted = $state(false);

  /** Opens this composer's attach picker, as its own Attach does. */
  pickFiles(): void {
    this.pickWanted = true;
  }

  /** A suggestion's words into the field, the caret after them: nothing is sent. */
  press(words: string, place: SuggestionPlace): void {
    this.text = words;
    this.pressed = { text: words, place };
    this.focusWanted = true;
  }

  /**
   * At a send: the suggestion pressed into this draft, once, whether the
   * send kept its words or changed them.
   */
  takePressed(): { place: SuggestionPlace; text: string } | null {
    const { pressed } = this;
    this.pressed = null;
    return pressed;
  }

  /**
   * What should survive a reload right now: the message being written, or,
   * while nothing new is being written, the one sent and not yet taken.
   */
  get keep(): DraftContent {
    // A queued message's words in the field are its, not new writing: what
    // they stepped in front of is what a reload brings back.
    if (this.lifted) {
      return $state.snapshot(this.lifted.aside);
    }
    const writing =
      this.text.length > 0 ||
      this.images.length > 0 ||
      this.texts.length > 0 ||
      this.files.length > 0 ||
      this.canvas !== null;
    // Held in state, the unsent message is a proxy all the way down, and a
    // proxy cannot be stored: its plain copy is what gets kept.
    if (!writing && this.unsent) {
      return $state.snapshot(this.unsent);
    }
    return {
      text: this.text,
      images: this.images,
      texts: $state.snapshot(this.texts),
      files: $state.snapshot(this.files),
      canvas: $state.snapshot(this.canvas),
    };
  }

  /** Takes back a stored message, as it was: names and all. */
  fill(content: DraftContent): void {
    this.text = content.text;
    this.images = content.images;
    this.texts = content.texts;
    this.files = content.files;
    this.canvas = content.canvas;
  }

  /**
   * A queued message's words come into the field to be edited; what the
   * field held steps aside, attachments with it.
   */
  lift(id: string, instanceId: string, words: string): void {
    this.lifted = {
      id,
      instanceId,
      words,
      aside: {
        text: this.text,
        images: this.images,
        texts: $state.snapshot(this.texts),
        files: $state.snapshot(this.files),
        canvas: $state.snapshot(this.canvas),
      },
    };
    liftedIds.add(id);
    this.text = words;
    this.images = [];
    this.texts = [];
    this.files = [];
    this.canvas = null;
  }

  /**
   * The words leave the field (back to their bubble, or sent in its place)
   * and what stepped aside comes back. Returns what the field held.
   */
  putBack(): string {
    const { lifted } = this;
    const held = this.text;
    if (lifted) {
      this.lifted = null;
      liftedIds.delete(lifted.id);
      this.fill(lifted.aside);
    }
    return held;
  }

  /**
   * An edit that could not replace its message stays to be sent as a new
   * one: after whatever the field holds, never in place of it.
   */
  keepEdit(words: string): void {
    const typed = this.text.trimEnd();
    this.text = typed ? `${typed}\n\n${words}` : words;
  }

  /** The hub took the last send: nothing of it needs keeping. */
  settle(): void {
    this.unsent = null;
  }

  /*
   * What the draft holds is read off its state at each read, never kept in
   * a `$derived`: a draft outlives the composer that first asked for it (a
   * pin's reply, made by the thread card that opened it and kept by the pane
   * for the next; a conversation's, carried across a dock), and a derived
   * belongs to the effect it was made under. Once that card closed, Svelte
   * read the derived as it last stood (its `derived_inert`): the field took
   * new words while `hasContent` stayed false, and Reply said "Write a
   * message before sending." over them.
   */

  /** Words or anything attached: there is something to send. */
  get hasContent(): boolean {
    return (
      this.text.trim().length > 0 ||
      this.images.length > 0 ||
      this.texts.length > 0 ||
      this.files.length > 0 ||
      this.canvas !== null
    );
  }

  /** A file is still on its way to the hub: nothing sends until it lands. */
  get uploading(): boolean {
    return this.files.some((file) => !(file.ref || file.error));
  }

  /** A file the hub does not have: sending now would leave it behind. */
  get unready(): boolean {
    return this.files.some((file) => !file.ref);
  }

  /**
   * What an attached file becomes, as on iOS: a picture; a text (up to
   * 1 MB, UTF-8), folded into the turn; or any other file, which goes up to
   * the hub at once and rides the send as the hub's reference.
   */
  async add(files: Iterable<File>): Promise<void> {
    if (this.byReference) {
      // A picture of a type no session takes rides as a file.
      for (const file of files) {
        await this.attach(
          file,
          isImageMediaType(file.type) ? "image" : undefined
        );
      }
      return;
    }
    for (const file of files) {
      const { type } = file;
      // A picture no provider takes, or one its session's harness does not
      // (Claude Code takes Anthropic's four alone), is refused as it is
      // attached.
      const { harness } = this;
      const takes = traitsOf(harness).pictureTypes;
      if (harness && isImageMediaType(type) && !takes.includes(type)) {
        this.notice = pictureWords.typeRefused(
          type,
          harnessName(harness),
          takes
        );
        continue;
      }
      if (isImageMediaType(type)) {
        this.images = [...this.images, await readImage(file, type)];
        continue;
      }
      if (type.startsWith("image/")) {
        this.notice = pictureWords.noProviderTakes(type);
        continue;
      }
      const text = await textOf(file);
      if (text === undefined) {
        const id = newId();
        this.files = [
          ...this.files,
          {
            id,
            name: file.name,
            mediaType: file.type || "application/octet-stream",
            size: file.size,
            progress: 0,
            blob: file,
          },
        ];
        this.upload(id);
      } else {
        this.texts = [
          ...this.texts,
          { kind: "text", name: file.name, content: text },
        ];
      }
    }
  }

  /**
   * One file attached by reference: its chip at once (a picture with its
   * thumb and pixels), its bytes on their way to the hub.
   */
  private async attach(
    file: Blob & { name?: string },
    as?: "image" | "text",
    name = file.name ?? "file"
  ): Promise<void> {
    const id = newId();
    let preview: string | undefined;
    let pixels: { height: number; width: number } | null = null;
    if (as === "image" && file instanceof File && isImageMediaType(file.type)) {
      const read = await readImage(file, file.type);
      preview = `data:${read.mediaType};base64,${read.data}`;
      pixels = await pixelsOf(preview);
    }
    this.files = [
      ...this.files,
      {
        id,
        name,
        mediaType: file.type || "application/octet-stream",
        size: file.size,
        progress: 0,
        blob: file,
        ...(as ? { as } : {}),
        ...(preview ? { preview } : {}),
        ...(pixels ? pixels : {}),
      },
    ];
    this.upload(id);
  }

  /** Sends one pending file's bytes to the hub, its chip following along. */
  upload(id: string): void {
    const file = this.files.find((each) => each.id === id);
    if (!file?.blob) {
      return;
    }
    file.error = undefined;
    file.progress = 0;
    const patch = (change: Partial<PendingFile>) => {
      const kept = this.files.find((each) => each.id === id);
      if (kept) {
        Object.assign(kept, change);
      }
    };
    uploadFile(file.blob, file.name, (progress) => patch({ progress }))
      .then(({ ref, size, mediaType }) => {
        patch({ ref, size, mediaType, progress: 1, blob: undefined });
        // A comment carries each file once (eachFileOnce, as the hub keeps
        // it): one that lands as the same bytes as a file already attached
        // goes, and the first attached keeps its chip and its place.
        if (this.byReference) {
          this.files = eachFileOnce(this.files);
        }
      })
      .catch((error: unknown) =>
        patch({
          error: failureWords(error),
        })
      );
  }

  /**
   * A paste into the field: files in it are attached, and a paste longer
   * than {@link LARGE_PASTE} rides as a named attachment. True when the
   * paste was taken here, and the field must not insert it.
   */
  paste(data: DataTransfer | null): boolean {
    if (!data) {
      return false;
    }
    const files = [...data.items]
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => !!file);
    if (files.length) {
      detach(this.add(files), "add");
      return true;
    }
    const text = data.getData("text/plain");
    if (text.length > LARGE_PASTE && this.byReference) {
      detach(
        this.attach(
          new Blob([text], { type: "text/plain" }),
          "text",
          `Pasted text, ${text.length.toLocaleString()} chars`
        ),
        "attach"
      );
      return true;
    }
    if (text.length > LARGE_PASTE) {
      this.texts = [
        ...this.texts,
        {
          kind: "text",
          name: `Pasted text, ${text.length.toLocaleString()} chars`,
          content: text,
        },
      ];
      return true;
    }
    return false;
  }

  /** Lets every attachment go: the draft keeps its text. */
  dropAttachments(): void {
    this.images = [];
    this.texts = [];
    this.files = [];
  }

  /** Empties the draft into a message: the text and everything riding with it. */
  take(): { text: string; extras: SendExtras } {
    const extras = this.extras();
    const text = this.text.trim();
    this.unsent = {
      text,
      images: this.images,
      texts: $state.snapshot(this.texts),
      files: $state.snapshot(this.files),
      canvas: $state.snapshot(this.canvas),
    };
    this.text = "";
    this.images = [];
    this.texts = [];
    this.files = [];
    this.canvas = null;
    return { text, extras };
  }

  /**
   * What rides a message besides its text, as a send carries it: the texts
   * and the files the hub has, and the images.
   */
  extras(): SendExtras {
    const extras: SendExtras = {};
    if (this.texts.length || this.files.length) {
      extras.attachments = [
        ...this.texts.map((t) => ({ ...t })),
        ...this.files.flatMap(({ name, mediaType, size, ref }) =>
          ref ? [{ kind: "file" as const, name, mediaType, size, ref }] : []
        ),
      ];
    }
    if (this.images.length) {
      extras.images = this.images.map((i) => ({
        mediaType: i.mediaType,
        data: i.data,
      }));
    }
    return extras;
  }

  /**
   * Puts a message that never left back, attachments and all.
   *
   * Image filenames do not survive the wire — `SendPayload.images` carries
   * `mediaType` and `data` only — so restored images are numbered rather
   * than given a name they never had.
   */
  restore(text: string, extras: SendExtras = {}): void {
    // A queued message being edited here goes back as it was: these words
    // take the field.
    this.putBack();
    this.text = text;
    // A canvas that went out rides back as its file, outline and picture.
    this.canvas = null;
    this.texts = (extras.attachments ?? []).flatMap((attachment) =>
      attachment.kind === "text"
        ? [{ kind: "text", name: attachment.name, content: attachment.content }]
        : []
    );
    this.files = (extras.attachments ?? []).flatMap((attachment) =>
      attachment.kind === "file"
        ? [
            {
              id: newId(),
              name: attachment.name,
              mediaType: attachment.mediaType,
              size: attachment.size,
              ref: attachment.ref,
              progress: 1,
            },
          ]
        : []
    );
    this.images = (extras.images ?? []).map((image, at) => ({
      mediaType: image.mediaType,
      data: image.data,
      name: `Image ${at + 1}`,
    }));
    this.focusWanted = true;
  }
}
