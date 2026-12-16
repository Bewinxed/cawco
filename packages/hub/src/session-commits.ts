/**
 * The commits a session's git made in its project's repository, and where
 * its pushes sent them, as its machine read them from git (agent
 * session-commits.ts) and said them in a `COMMITS_READ` frame: recorded on
 * the session, each commit once by its full name, an amended or rebased one
 * replaced by what it became. The person's return tells them
 * (return-recap.ts).
 */

import type { CommitsRead } from "@cawco/core/session-commits";
import type { DbShape } from "./db";

export interface SessionCommitsDeps {
  readonly db: Pick<DbShape, "returnRecap">;
}

export const createSessionCommits = ({ db }: SessionCommitsDeps) => ({
  /** What session `instanceId`'s git did, as its machine read it (agent-socket session-signals.ts `commitsRead`). */
  note(instanceId: string, read: CommitsRead): void {
    db.returnRecap.noteCommits(instanceId, read);
  },
});

export type SessionCommits = ReturnType<typeof createSessionCommits>;
