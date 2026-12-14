/**
 * The attributes whose turning can move a box's size or a row's place
 * anywhere: a class, `hidden`, `open`, and bits-ui's `data-state`. What
 * morph (a container's size) and reflow (a list's rows) hear by default.
 *
 * A state its site keeps on an attribute of its own (a class is a style, a
 * state is an attribute: `data-wide`, `data-two`, `data-bare`) is named by
 * that site (`on`), never heard by observing every attribute: one that turns
 * on every pointer move (a highlighted row) would measure the page on each.
 */
const SIZING = ["class", "hidden", "open", "data-state"] as const;

/** The mutations that can move a size or a place inside a box, its site's own state attributes (`on`) with them. */
export const sizingChanges = (
  on: readonly string[] = []
): MutationObserverInit => ({
  childList: true,
  characterData: true,
  subtree: true,
  attributes: true,
  attributeFilter: [...SIZING, ...on],
});

/**
 * A turning that moves nothing however it is heard: a tooltip trigger's
 * `data-state` (bits-ui marks the trigger `data-tooltip-trigger`) is the
 * tooltip's, which stands in a portal of its own; the trigger's box stays
 * as it was. Heard as a size, a row focused in a popover's list opened its
 * tooltip and the popover's box was measured for it, a forced style read
 * in the frame the list opened in (the accounts tray, main thread slowed 4×).
 */
export const movesNothing = (record: MutationRecord): boolean =>
  record.type === "attributes" &&
  record.attributeName === "data-state" &&
  record.target instanceof Element &&
  record.target.hasAttribute("data-tooltip-trigger");

/**
 * Whether `node`, or what holds it up to `box`, is marked by its site as
 * standing out of the flow wherever it is drawn (`data-out-of-flow`): put
 * in, taken out or changed, it moves no row and sizes no box. A site whose
 * own classes place it (a row's Archive, absolute at a desk and hidden under
 * a finger, mounted as the pointer first reaches its row) says so, since
 * reading its computed position as it is heard would style the page there.
 * Heard as a change, each row the pointer reached had the rail read every
 * row's place again.
 */
export const outOfFlowIn = (node: Node | null, box: Node): boolean => {
  for (let at = node; at && at !== box; at = at.parentNode) {
    if (at instanceof Element && at.hasAttribute("data-out-of-flow")) {
      return true;
    }
  }
  return false;
};
