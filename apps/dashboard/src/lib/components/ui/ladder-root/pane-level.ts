/**
 * The pane's own level on the surface ladder (tokens.css `.level-pane`):
 * the one level a part names, said by the pane's root (LadderRoot) and by
 * the one part of a pane drawn outside its box, its chosen tab on the
 * shell's bar (fluid-tabs strips.ts `chosen`), so it stands on the pane's
 * ground there too while the other tabs stand on the bar's.
 */
export const PANE_LEVEL = "level-pane";

/**
 * The pane's frame on the desk (tokens.css `.level-pane-down`): a step below
 * the pane in both schemes, said by the sidebar and by the bar while it
 * hosts the tabs (Shell), so the conversation is the base the desk counts
 * from: the sidebar and the unchosen tabs a step below it, the bar's own
 * ground a step below those.
 */
export const PANE_FRAME_LEVEL = "level-pane-down";
