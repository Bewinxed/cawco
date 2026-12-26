/**
 * What the person attached to a comment as one message carries it: a picture
 * as an image block, a text folded in, anything else a file the session's
 * machine keeps, each named in the words by how it rides (core comments/
 * deliver.ts `attachedLines`). A comment on a page or a design
 * (artifacts/marks.ts), one on a task (task-writing.ts, dispatch.ts) and a
 * note on a decision page (decisions.ts) go through here alike.
 */
import { existsSync, readFileSync } from "node:fs";
import {
  fileHash,
  isClaudeImageMediaType,
  type SendAttachment,
  type TurnImage,
} from "@cawco/core/attachments";
import type { CommentAttachment } from "@cawco/core/comments/attachment";
import {
  attachedLines,
  type Carried as Rides,
} from "@cawco/core/comments/deliver";
import { storedFilePath } from "./media";
import type { Carried } from "./trigger-event";

/** A stored file's bytes by its reference (`/api/files/<sha256>`); null when the hub doesn't hold it. */
const storedBytes = (ref: string): Buffer | null => {
  const path = storedFilePath(fileHash(ref));
  return path && existsSync(path) ? readFileSync(path) : null;
};

export class CarriedFiles {
  readonly attachments: SendAttachment[] = [];
  readonly images: TurnImage[] = [];
  readonly #rides = new Map<string, Rides>();

  /** A picture the hub made (a pin's crop of its page), PNG as base64. */
  picture(png: string): void {
    this.images.push({ data: png, mediaType: "image/png" });
  }

  /** What an entry of the person's attaches: each file once, however many entries name it. */
  add(attachments: readonly CommentAttachment[] = []): void {
    for (const one of attachments) {
      const bytes = this.#rides.has(one.ref) ? null : storedBytes(one.ref);
      if (bytes) {
        this.#rides.set(one.ref, this.#carry(one, bytes));
      }
    }
  }

  #carry(one: CommentAttachment, bytes: Buffer): Rides {
    // A picture of a type every session takes (Claude Code's four) rides as
    // a picture; any other as a file, which reaches a session on any harness.
    const { mediaType } = one;
    if (one.kind === "image" && isClaudeImageMediaType(mediaType)) {
      this.images.push({ data: bytes.toString("base64"), mediaType });
      return { picture: this.images.length };
    }
    if (one.kind === "text") {
      this.attachments.push({
        kind: "text",
        name: one.name,
        content: bytes.toString("utf8"),
      });
      return { as: "text" };
    }
    this.attachments.push({
      kind: "file",
      name: one.name,
      mediaType,
      ref: one.ref,
      size: one.size,
    });
    return { as: "file" };
  }

  /** How the message carries `one`; as a file, when the hub no longer holds it. */
  readonly rides = (one: CommentAttachment): Rides =>
    this.#rides.get(one.ref) ?? { as: "file" };

  /** What the person said as the message says it: their words, then a line for each thing they attached, which goes along. */
  said(words: string, attachments: readonly CommentAttachment[] = []): string {
    this.add(attachments);
    return [words, ...attachedLines(attachments, this.rides)]
      .filter(Boolean)
      .join("\n");
  }

  /** What the message carries beside its words; undefined for words alone. */
  get carried(): Carried | undefined {
    const { attachments, images } = this;
    return images.length + attachments.length > 0
      ? {
          ...(images.length > 0 ? { images } : {}),
          ...(attachments.length > 0 ? { attachments } : {}),
        }
      : undefined;
  }
}
