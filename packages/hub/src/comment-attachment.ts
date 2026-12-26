/**
 * What the person attaches to a comment or a note as a request says it (core
 * comments/model.ts `CommentAttachment`): each file uploaded first (`POST
 * /api/files`) and named by the hub's reference.
 */
import { FILE_REF } from "@cawco/core/comments/model";
import { t } from "elysia";

export const commentAttachment = t.Object({
  height: t.Optional(t.Number()),
  kind: t.UnionEnum(["image", "text", "file"]),
  mediaType: t.String(),
  name: t.String({ minLength: 1 }),
  ref: t.String({ pattern: FILE_REF.source }),
  size: t.Number({ minimum: 0 }),
  width: t.Optional(t.Number()),
});
