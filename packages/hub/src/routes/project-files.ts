/**
 * A project file's older copies and who made each, and bringing one back
 * (file-history.ts). The files list and its history view read these.
 */

import { Result } from "effect";
import { Elysia, problem, t } from "elysia";
import type { createFileHistory } from "../file-history";

export const projectFileRoutes = (
  fileHistory: ReturnType<typeof createFileHistory>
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
        const done = await fileHistory.restore(params.id, body.path, body.sha);
        if (Result.isSuccess(done)) {
          return done.success;
        }
        const { status, code, detail } = done.failure;
        return problem(status, { code, detail });
      }
    );
