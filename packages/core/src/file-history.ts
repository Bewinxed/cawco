/**
 * A project file's older copies (tsk-587 D4, D7, stories 42 to 47): the
 * commits on its path on the project's landed branch, newest first, each
 * with who made it and when, read where the project is checked out (hub
 * file-history.ts). The newest is who touched it last. Bringing one back is
 * a new commit on that branch, so the copy it replaced stays among them.
 */

/**
 * A file of the project's repository, as it landed, in the dashboard: the
 * project page with the file viewer on it. (`?file=` alone is a file of the
 * project's own folder.)
 */
export const repositoryFileHref = (projectId: string, path: string): string =>
  `/project/${encodeURIComponent(projectId)}?${new URLSearchParams({ file: path, in: REPOSITORY }).toString()}`;
/** What `in` says for a file of the repository. */
export const REPOSITORY = "repository";

/** Who made a copy. */
export type FileToucher =
  /** The CawCo session that made it (hub commit-makers.ts). `url` is its link, at the moment it did. */
  | {
      instanceId: string;
      kind: "session";
      /** Its title as the hub has it; null for a session the hub no longer holds. */
      title: string | null;
      url: string;
    }
  /** The person: the commit's author is the git identity of the checkout it was read in. */
  | { kind: "person" }
  /** Anyone else, by name: an agent whose session isn't known, as the commit signs it, or the commit's author. */
  | { kind: "other"; name: string };

/** One older copy: the commit that made it. */
interface FileCopy {
  /** The commit's author date, ISO 8601. */
  at: string;
  by: FileToucher;
  sha: string;
  /** The commit's subject line. */
  subject: string;
}

/** `GET /api/projects/:id/file-history`. */
export interface FileHistory {
  /** The branch read: the project's landed one, as its origin names it. */
  branch: string;
  copies: FileCopy[];
  /**
   * The branch was fetched from origin for this read. False: origin could
   * not be reached, and the copies are those the checkout last fetched.
   */
  fresh: boolean;
  /** The machine whose checkout was read. */
  machineId: string;
  /** Older copies past `copies`. */
  more: boolean;
  path: string;
}

/** `POST /api/projects/:id/file-restore`. */
export type FileRestored =
  /** The copy is back, as `commit` on `branch`. */
  | { branch: string; commit: string; kind: "restored" }
  /** The branch already holds that copy at the path: nothing was committed. */
  | { branch: string; commit: string; kind: "unchanged" };
