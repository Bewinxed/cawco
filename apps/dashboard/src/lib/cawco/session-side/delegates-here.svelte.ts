/**
 * Where a conversation's delegates show (shaping, session-side): in the
 * session's own pane, and no longer on the tray over its composer (the
 * owner's pick, 2026-12-10, "The pane only"). Set by the pane's frame.
 */
export const delegatesHere = $state({ inPane: false });
