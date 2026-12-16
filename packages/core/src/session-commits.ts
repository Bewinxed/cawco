/**
 * What a session's git did in its project's repository, as its machine reads
 * it from git itself (agent session-commits.ts) and says it to the hub in
 * one {@link import("./harness").COMMITS_READ} frame, which the hub records
 * (hub session-commits.ts) and the person's return tells (return-recap.ts).
 *
 * Every time is ms since the epoch, git's own second for it: when the ref
 * moved, as the reflog keeps it.
 */

/** A commit the session's git made, as it now stands: its full name and subject. */
export interface MadeCommit {
  at: number;
  sha: string;
  subject: string;
}

/** A branch a push of the session's updated, by its name on the remote, and the commits it sent there. */
export interface PushedBranch {
  branch: string;
  commits: string[];
}

/**
 * What one read of a session's git found: the commits it made, the commits
 * an amend or a rebase of its replaced (none of them stands as the
 * session's any more), and the branches its pushes updated.
 */
export interface CommitsRead {
  made: MadeCommit[];
  pushed: PushedBranch[];
  replaced: string[];
}
