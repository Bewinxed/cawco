/** What a folder on a machine holds that has not landed, by file: a live one's as it is asked (session/controls.ts `CONTROL_FOLDER_WORK`), a held clone's as its boundary closed (workspace/controls.ts `WorkspaceHolding`). */

/**
 * What a repository's folder holds that its base branch does not, by file:
 * each commit of its own (one whose change the base already carries, landed
 * from here by another commit, left out) and what is uncommitted, untracked
 * files included. Paths are from the repository's root.
 */
export interface FolderWork {
  /** Newest first, each with when it was committed and the files it changed. */
  commits: { at: string; files: string[] }[];
  /** `at`: when the newest of them was last written; null with none, or none left to read it from. */
  dirty: { at: string | null; files: string[] };
  /** The repository's `origin` url; null for one with none. */
  origin: string | null;
}

/** One folder as `CONTROL_FOLDER_WORK` answers it: `work` null where git could not say. */
export interface FolderWorkRead {
  dir: string;
  work: FolderWork | null;
}
