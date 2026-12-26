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

/** A blob's SHA-256, read a piece at a time so a large file never holds the hub. */
const sha256Of = async (bytes: Blob): Promise<string> => {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const piece of bytes.stream()) {
    hasher.update(piece);
  }
  return hasher.digest("hex");
};

/** What a served file's headers hold. */
interface Headers {
  [name: string]: string | number | string[] | undefined;
}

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
  const type = Bun.file(name).type || "application/octet-stream";
  headers["content-type"] = type;
  headers["content-disposition"] = "inline";
  headers["x-content-type-options"] = "nosniff";
  headers["cache-control"] = "no-cache";
  if (type !== "application/pdf") {
    headers["content-security-policy"] = "sandbox; default-src 'none'";
  }
  let body = bytes;
  const kind = fileKind(name);
  if (view && !drawnFromBytes(kind)) {
    body = bytes.slice(0, TEXT_MOST + 1);
  } else if (view && (kind === "document" || kind === "deck")) {
    headers[FILE_READ_HEADER] = await sha256Of(bytes);
  } else if (view && kind === "sheet") {
    const sha256 = await sha256Of(bytes);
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
