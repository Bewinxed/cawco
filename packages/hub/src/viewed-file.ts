/**
 * A file's bytes as the hub answers whoever draws it: the dashboard's file
 * viewer, an element (a picture, a clip) or a download, wherever the file is
 * kept: a project's folder (project-folder.ts), a conversation's attachments
 * (routes/files.ts), a session's workspace (routes/workspaces.ts).
 *
 * Served on the dashboard's own origin, a file is shown and never run: its
 * type is never guessed at from its bytes, and a page or a drawing opened by
 * its address runs no script, opens no frame and sends no form. A PDF runs
 * nothing there, and Chrome's viewer draws none in a sandbox.
 *
 * Read for the viewer (`view`), a workbook comes calculated (office-copy.ts),
 * so a result left over from before an edit is never shown as current; an
 * Office file's answer names the file's own bytes ({@link FILE_READ_HEADER});
 * and a file read as words comes to its first {@link TEXT_MOST} and one byte
 * more, which says there is more. A download is the file itself, byte for
 * byte.
 */

import { blobSha256 } from "@cawco/core/file-hash";
import {
  drawnFromBytes,
  FILE_READ_HEADER,
  fileKind,
  WORKBOOK_VALUES_HEADER,
} from "@cawco/core/file-kinds";
import { TEXT_MOST } from "@cawco/core/file-text";
import { Effect } from "effect";
import type { HubLifetimeShape } from "./lifetime";
import { calculatedCopy } from "./office-copy";

/** What a served file's headers hold. */
interface Headers {
  [name: string]: string | number | string[] | undefined;
}

/**
 * Whether the hub answers the file named `name` with its bytes as they are,
 * for the viewer (`view`) or a download: all but what the viewer reads as
 * words (its first {@link TEXT_MOST}) and an Office file (its fingerprint
 * named, a workbook calculated). Such a file is served a range at a time,
 * from wherever it is kept, at any size.
 */
export const servedAsIs = (name: string, view: boolean): boolean => {
  const kind = fileKind(name);
  return !(
    view &&
    (!drawnFromBytes(kind) ||
      kind === "document" ||
      kind === "deck" ||
      kind === "sheet")
  );
};

/** The headers every file named `name` is served with, put in `headers`: its type, by its name alone, shown and never run. */
export const viewedHeaders = (name: string, headers: Headers): void => {
  const type = Bun.file(name).type || "application/octet-stream";
  headers["content-type"] = type;
  headers["content-disposition"] = "inline";
  headers["x-content-type-options"] = "nosniff";
  headers["cache-control"] = "no-cache";
  if (type !== "application/pdf") {
    headers["content-security-policy"] = "sandbox; default-src 'none'";
  }
};

/**
 * The file named `name` as it is answered, its headers put in `headers`:
 * `bytes` as they are, or, for the viewer (`view`), a workbook's calculated
 * copy, worked out on the hub's `lifetime`.
 */
export const viewedFile = async (
  lifetime: Pick<HubLifetimeShape, "run">,
  name: string,
  bytes: Blob,
  headers: Headers,
  view: boolean
): Promise<Blob> => {
  viewedHeaders(name, headers);
  let body = bytes;
  const kind = fileKind(name);
  if (servedAsIs(name, view)) {
    // As it is: Elysia answers its `Range` itself.
    headers["content-length"] = String(bytes.size);
    return bytes;
  }
  if (!drawnFromBytes(kind)) {
    body = bytes.slice(0, TEXT_MOST + 1);
  } else if (kind === "document" || kind === "deck") {
    headers[FILE_READ_HEADER] = await blobSha256(bytes);
  } else if (kind === "sheet") {
    const sha256 = await blobSha256(bytes);
    headers[FILE_READ_HEADER] = sha256;
    const copy = await lifetime.run(
      calculatedCopy(bytes, sha256).pipe(
        Effect.map(({ path }) => path),
        Effect.orElseSucceed(() => undefined)
      )
    );
    headers[WORKBOOK_VALUES_HEADER] = copy ? "calculated" : "stored";
    body = copy ? Bun.file(copy) : bytes;
  }
  headers["content-length"] = String(body.size);
  return body;
};
