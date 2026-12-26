/**
 * The hub's media and file stores.
 */

import { pdfjsFile } from "@cawco/core/file-viewer";
import { hubFailureWords } from "@cawco/core/words/hub-failure";
import { Elysia, problem, t } from "elysia";
import type { HubLifetimeShape } from "../lifetime";
import {
  mediaContentType,
  mediaFilePath,
  mediaWriting,
  storedFilePath,
  storeFile,
} from "../media";
import { schemaRefusal } from "../refusal";
import { viewedFile } from "../viewed-file";

export const fileRoutes = (lifetime: Pick<HubLifetimeShape, "run">) =>
  new Elysia()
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
        headers: t.Object({
          "x-file-name": t.String({
            minLength: 1,
            error: schemaRefusal(hubFailureWords.fileUnnamed),
          }),
        }),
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
    // PDF.js's published files at its version (core file-viewer.ts): the
    // character maps, standard fonts, image decoders and colour profiles a
    // PDF asks for as the dashboard's file card draws it, kept for good.
    .get("/api/pdfjs/:dir/:name", async ({ params, set }) => {
      const file = await pdfjsFile(params.dir, params.name);
      if (!file) {
        return problem(404, {
          code: "no-such-pdfjs-file",
          detail: `PDF.js has no ${params.dir}/${params.name}`,
        });
      }
      for (const [name, value] of file.headers) {
        set.headers[name] = value;
      }
      return await file.blob();
    })
    // An attached file's bytes, by the hash a send's reference names.
    .get("/api/files/:hash", async ({ params, set }) => {
      const path = storedFilePath(params.hash);
      const file = path ? Bun.file(path) : undefined;
      if (!(file && (await file.exists()))) {
        return problem(404, { code: "no-such-file", detail: "no such file" });
      }
      set.headers["Content-Type"] = "application/octet-stream";
      set.headers["Cache-Control"] = "public, max-age=31536000, immutable";
      return file;
    })
    // The same bytes as the file of the name they were sent under
    // (viewed-file.ts): with `view`, as the file viewer reads it.
    .get(
      "/api/files/:hash/named",
      {
        query: t.Object({
          name: t.String({ minLength: 1 }),
          view: t.Optional(t.Boolean()),
        }),
      },
      async ({ params, query, set }) => {
        const path = storedFilePath(params.hash);
        const file = path ? Bun.file(path) : undefined;
        if (!(file && (await file.exists()))) {
          return problem(404, { code: "no-such-file", detail: "no such file" });
        }
        return await viewedFile(
          lifetime,
          query.name,
          file,
          set.headers,
          query.view ?? false
        );
      }
    );
