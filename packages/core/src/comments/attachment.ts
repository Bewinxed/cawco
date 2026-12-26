/**
 * A picture, a text or a file a person's entry carries, uploaded to the hub
 * as it was attached (`POST /api/files`) and kept by its reference: the doc
 * holds words, never bytes. A picture reaches the agent as an image block,
 * a text folded into the delivery, a file on the session's machine.
 */
export interface CommentAttachment {
  /** A picture's pixels, when the composer read them. */
  height?: number;
  kind: "image" | "text" | "file";
  mediaType: string;
  name: string;
  /** The hub's reference to its bytes: `/api/files/<sha256>`. */
  ref: string;
  /** Its length in bytes. */
  size: number;
  width?: number;
}
