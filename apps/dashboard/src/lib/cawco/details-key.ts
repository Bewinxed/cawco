/**
 * The keys that open what the pointer opens by resting on a session: its
 * tab's details (workspace/PaneTabs) and its row's card (SessionHover).
 */
export const opensDetails = ({ key }: KeyboardEvent): boolean =>
  key === "ArrowDown" || key === " ";

/** Those keys, as `aria-keyshortcuts` names them. */
export const DETAILS_KEYS = "ArrowDown Space";
