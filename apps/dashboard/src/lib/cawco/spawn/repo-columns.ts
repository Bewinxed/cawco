/**
 * The repository list's grid, shared by the picker and the rows it draws
 * (RepoRow, RepoFields) and by the row fixture the skeleton is captured from.
 */

/**
 * The list's columns: the lead, the name and its description, the lock,
 * the time. The space between them is the tracks' own (the lead's after
 * its mark, the lock's before it, the time's start padding), so the lead
 * folds to nothing whole, its space with it.
 */
export const REPO_COLS =
  "calc(var(--spacing-row-text) * var(--lead-share)) minmax(0, 1fr) var(--spacing-icon-text) max-content";
/** A row's lead cell: its mark on the lead's own width, clipped as the lead folds, fading with it. */
export const LEAD =
  "col-start-1 mark-cell min-w-0 justify-start overflow-clip fold-flat opacity-(--lead-share) motion-safe:transition-opacity motion-safe:duration-(--duration-slow) motion-safe:ease-in-out";
/** A row: its lead, name and description, lock and time on the list's columns (a subgrid). */
export const ROW =
  "group mark-line col-span-full row-fill row-corners grid grid-cols-subgrid items-center gap-y-inside py-items pe-repo-end ps-items text-start select-none";
