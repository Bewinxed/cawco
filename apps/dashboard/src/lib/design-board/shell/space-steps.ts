/**
 * The house spacing ladder's steps by token name (theme.css
 * `--spacing-space-*`, every step it defines), for a dial that picks one:
 * the sidebar's room on the screen's graph (Shell.stories.ts). A dial
 * chooses among these, never a free length.
 */
const SPACE_STEPS = [
  "space-1",
  "space-2",
  "space-3",
  "space-4",
  "space-6",
  "space-8",
] as const;

export type SpaceStep = (typeof SPACE_STEPS)[number];
