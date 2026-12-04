/**
 * The project page's pane inset (ProjectPage `viewPane`): its views stand
 * --spacing-space-6 from the start edge and --spacing-space-6 from the end at a desk's
 * width, --spacing-space-4 on both sides under it. The states files that draw a
 * view's own states mount them in the same inset (ProjectPaneFrame).
 */
export const PANE_INSET = "pe-space-6 ps-space-6 max-desk:px-space-4";

/**
 * On the board's view the pane draws no inset (`view-board`): the board's
 * scroller pads itself to it (TaskBoard), so a lane's edge draws inside its
 * clip, and whatever else the view shows there stands in this.
 */
export const PANE_INSET_OFF = "view-board:px-0 max-desk:view-board:px-0";
export const ON_BOARD_INSET =
  "group-view-board:pe-space-6 group-view-board:ps-space-6 max-desk:group-view-board:px-space-4";
/**
 * A wrapper round what the board's view shows that is not the board: no
 * box of its own on any other view (`contents`), and on the board's a
 * column filling the pane in its inset.
 */
export const ON_BOARD_ROOM = `contents group-view-board:flex group-view-board:min-h-0 group-view-board:flex-auto group-view-board:flex-col ${ON_BOARD_INSET}`;
