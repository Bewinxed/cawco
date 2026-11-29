/**
 * Project Kestrel's folder as the hub answers it, for its states files: the
 * page's own `fetch` answers the folder's routes for Kestrel alone (its
 * listing, a file's text, an added file), at the paths the hub's client
 * asks them, as a hub on a tailnet would after a beat, and hands every
 * other request on as it was. The rail's files and the file beside Home
 * read it through the hub's client as the app does.
 */

import { hub } from "#lib/platform/hub.js";
import {
  KESTREL_FOLDER,
  KESTREL_ID,
  MEMO,
  MEMO_TEXT,
} from "./kestrel.fixtures";
import type { FolderEntry } from "./project-folder.svelte";

/** How long the stand-in takes to answer, as a hub on a tailnet does. */
const ANSWER_MS = 600;

const { folder } = hub.api.projects({ id: KESTREL_ID });
const LIST = folder["~path"];
const FILE = folder.file["~path"];

/** What the stand-in holds: the folder as listed, a file added since included. */
const held: { entries: FolderEntry[] } = { entries: [...KESTREL_FOLDER] };

const refused = (status: number, code: string, detail: string) =>
  Response.json(
    { type: "about:blank", title: code, status, code, detail },
    { status, headers: { "content-type": "application/problem+json" } }
  );

/** The path a write names, read off its body. */
function writtenPath(body: unknown): string | null {
  if (typeof body !== "string") {
    return null;
  }
  const read: unknown = JSON.parse(body);
  return read && typeof read === "object" && "path" in read
    ? String(read.path)
    : null;
}

/** The stand-in's answer at `url`; null for what is no read of Kestrel's folder. */
function answerOf(url: URL, init?: RequestInit): Response | null {
  if (url.pathname === LIST) {
    return Response.json({ entries: held.entries, path: "", truncated: false });
  }
  if (url.pathname !== FILE) {
    return null;
  }
  if (init?.method === "PUT") {
    const path = writtenPath(init.body);
    if (!path) {
      return refused(422, "folder-write-unread", "The write named no file.");
    }
    held.entries = [
      ...held.entries.filter((entry) => entry.path !== path),
      { kind: "file", path, size: 192_512 },
    ];
    return Response.json({ changed: true, path, sha: "e91f02a" });
  }
  const path = url.searchParams.get("path") ?? "";
  return path === MEMO
    ? Response.json({
        content: MEMO_TEXT,
        path,
        sha256: "0".repeat(64),
        size: MEMO_TEXT.length,
      })
    : refused(
        415,
        "folder-file-binary",
        `${path} is a binary file, so it cannot be read as text.`
      );
}

let stood = false;

/** The page's `fetch` answers Kestrel's folder from here on; once per page. */
export function standKestrelHub(): void {
  if (stood) {
    return;
  }
  stood = true;
  const passOn = globalThis.fetch;
  globalThis.fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const href = input instanceof Request ? input.url : String(input);
      const answered = answerOf(new URL(href, location.href), init);
      return answered
        ? new Promise<Response>((done) =>
            setTimeout(() => done(answered), ANSWER_MS)
          )
        : passOn(input, init);
    },
    { preconnect: passOn.preconnect }
  );
}
