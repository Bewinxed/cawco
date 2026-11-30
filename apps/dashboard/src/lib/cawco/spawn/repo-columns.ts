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
  "calc((var(--spacing-row-compact) + var(--spacing-space-3)) * var(--lead-share)) minmax(0, 1fr) calc(var(--spacing-icon-md) + var(--spacing-space-3)) max-content";
/** A row's lead cell: its mark on the lead's own width, clipped as the lead folds, fading with it. */
export const LEAD =
  "col-start-1 mark-cell min-w-0 justify-start overflow-clip opacity-(--lead-share) motion-safe:transition-opacity motion-safe:duration-(--duration-slow) motion-safe:ease-in-out";
/**
 * Where a row's trailing ink ends: the path field's edge and Browse's
 * (1px each), the field's inset and Browse's own, less the scrollbar's
 * gutter the row already stands inside (`--gutter`).
 */
export const REPO_END =
  "calc(var(--spacing-space-2) + var(--spacing-space-3) + 2px - var(--gutter))";
/** A row: its lead, name and description, lock and time on the list's columns (a subgrid). */
export const ROW =
  "group mark-line col-span-full grid grid-cols-subgrid items-center gap-y-space-1 rounded-sm border-none bg-transparent py-space-2 pe-(--repo-end) ps-0 text-start select-none";
