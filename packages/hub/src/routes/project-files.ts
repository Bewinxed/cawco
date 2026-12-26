/**
 * A project file's older copies and who made each, and bringing one back
 * (file-history.ts), and its bytes, as the dashboard's file viewer reads a
 * file of the project's repository (RepositoryFile).
 */

import { Result } from "effect";
import { Elysia, problem, t } from "elysia";
import type { createFileHistory } from "../file-history";
import type { HubLifetimeShape } from "../lifetime";
import { viewedFile } from "../viewed-file";

export const projectFileRoutes = (
  fileHistory: ReturnType<typeof createFileHistory>,
  lifetime: Pick<HubLifetimeShape, "run">
) =>
  new Elysia()
    // The file's copies on the project's landed branch, newest first: the
    // first is who touched it last.
    .get(
      "/api/projects/:id/file-history",
      {
        query: t.Object({
          path: t.String({ minLength: 1 }),
          limit: t.Optional(t.Numeric({ minimum: 1 })),
        }),
      },
      async ({ params, query }) => {
        const read = await fileHistory.history(
          params.id,
          query.path,
          query.limit
        );
        if (Result.isSuccess(read)) {
          return read.success;
        }
        const { status, code, detail } = read.failure;
        return problem(status, { code, detail });
      }
    )
    // A copy's bytes, as it landed or as commit `sha` left it: with `view`,
    // as the file viewer reads it (viewed-file.ts).
    .get(
      "/api/projects/:id/repository-file",
      {
        query: t.Object({
          path: t.String({ minLength: 1 }),
          sha: t.Optional(t.String({ minLength: 4 })),
          view: t.Optional(t.Boolean()),
        }),
      },
      async ({ params, query, set }) => {
        const read = await fileHistory.bytes(params.id, query.path, query.sha);
        if (Result.isSuccess(read)) {
          const { bytes, path } = read.success;
          return await viewedFile(
            lifetime,
            path,
            new Blob([new Uint8Array(bytes)]),
            set.headers,
            query.view ?? false
          );
        }
        const { status, code, detail } = read.failure;
        return problem(status, { code, detail });
      }
    )
    // The other of two kept copies put in the file's place, as a new commit
    // on the landed branch: both stay there.
    .post(
      "/api/projects/:id/file-replace",
      {
        body: t.Object({
          path: t.String({ minLength: 1 }),
          from: t.String({ minLength: 1 }),
        }),
      },
      async ({ params, body }) => {
        const done = await fileHistory.restore(params.id, body.path, {
          from: body.from,
        });
        if (Result.isSuccess(done)) {
          return done.success;
        }
        const { status, code, detail } = done.failure;
        return problem(status, { code, detail });
      }
    )
    // One copy brought back as a new commit on the landed branch; the copy
    // it replaces stays among the file's copies.
    .post(
      "/api/projects/:id/file-restore",
      {
        body: t.Object({
          path: t.String({ minLength: 1 }),
          sha: t.String({ minLength: 4 }),
        }),
      },
      async ({ params, body }) => {
        const done = await fileHistory.restore(params.id, body.path, {
          sha: body.sha,
        });
        if (Result.isSuccess(done)) {
          return done.success;
        }
        const { status, code, detail } = done.failure;
        return problem(status, { code, detail });
      }
    );
