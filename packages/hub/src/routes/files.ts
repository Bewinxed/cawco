/**
 * The hub's media and file stores.
 */

import { fileViewerFile } from "@cawco/core/file-viewer";
import {
  asksCalculated,
  CALCULATED_VARY,
  calculatedFile,
} from "@cawco/core/office-calculated";
import { Elysia, problem, t } from "elysia";
import {
  mediaContentType,
  mediaFilePath,
  mediaWriting,
  storedFilePath,
  storeFile,
} from "../media";

export const fileRoutes = () =>
  new Elysia()
    // The one file view's readers, PDF.js and Silurus, as published, at
    // their versions, and `libraries.json` naming their folders (core
    // file-viewer.ts): the dashboard loads them from here, a preview's
    // origin from `/__cawco/file/`. Static files a browser loads by
    // address, no client's API: left out of the OpenAPI document.
    .get(
      "/api/file-viewer/*",
      { detail: { hide: true } },
      async ({ params, set }) => {
        const file = await fileViewerFile(params["*"]);
        if (!file) {
          return problem(404, {
            code: "no-such-viewer-file",
            detail: `The file view has no file ${params["*"]}.`,
          });
        }
        Object.assign(set.headers, file.headers);
        return file.body;
      }
    )
    // An image a transcript referenced, by the hash of its bytes: the same
    // name can only ever mean the same picture, so the browser keeps it.
    .get("/api/media/:name", async ({ params, set }) => {
      const path = mediaFilePath(params.name);
      // Its write may still be under way (media.ts `writing`).
      const writing = path ? mediaWriting(params.name) : undefined;
      const file = path && !writing ? Bun.file(path) : undefined;
      if (!(writing || (file && (await file.exists())))) {
        return problem(404, { code: "no-such-media", detail: "no such media" });
      }
      set.headers["Content-Type"] = mediaContentType(params.name);
      set.headers["Cache-Control"] = "public, max-age=31536000, immutable";
      return writing ? new Blob([new Uint8Array(writing)]) : file;
    })
    // A file the reader attached, raw: its bytes are the body, its type the
    // Content-Type, its name `X-File-Name` (URI-encoded). Kept by the hash
    // of its bytes; a send carries the reference, and the session's machine
    // fetches it from here.
    .post(
      "/api/files",
      {
        parse: "none",
        headers: t.Object({ "x-file-name": t.String({ minLength: 1 }) }),
        detail: {
          requestBody: {
            required: true,
            content: {
              "application/octet-stream": {
                schema: { type: "string", format: "binary" },
              },
            },
          },
        },
      },
      async ({ request, headers }) => {
        // Held to FILE_LIMIT_BYTES before this reads it (body-limits.ts).
        const bytes = new Uint8Array(await request.arrayBuffer());
        const hash = await storeFile(bytes);
        return {
          ref: `/api/files/${hash}`,
          size: bytes.byteLength,
          mediaType:
            request.headers.get("content-type") || "application/octet-stream",
          name: decodeURIComponent(headers["x-file-name"]),
        };
      }
    )
    // An attached file's bytes, by the hash a send's reference names; a
    // workbook's view asks for its calculated copy (core
    // office-calculated.ts).
    .get("/api/files/:hash", async ({ params, request, set }) => {
      const path = storedFilePath(params.hash);
      const file = path ? Bun.file(path) : undefined;
      if (!(file && (await file.exists()))) {
        return problem(404, { code: "no-such-file", detail: "no such file" });
      }
      if (asksCalculated(request)) {
        const copy = await calculatedFile(
          await file.bytes(),
          "application/octet-stream"
        );
        Object.assign(set.headers, copy.headers);
        return copy.body;
      }
      set.headers["Content-Type"] = "application/octet-stream";
      set.headers["Cache-Control"] = "public, max-age=31536000, immutable";
      set.headers.Vary = CALCULATED_VARY;
      return file;
    });
