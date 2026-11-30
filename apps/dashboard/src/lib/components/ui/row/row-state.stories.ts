/**
 * A row's state (Component Story Format 3, live components), said two ways
 * side by side for the owner to pick (his thought on the live state: "a
 * badge with the live indicator inside it… where the badges widths we try
 * to make them align"): today's live glyph alone, its word kept for a
 * screen reader, and a badge holding the glyph and its word, every badge
 * of a list one width (RowList `evenTrail`). Drawn on the machine list and
 * the session card the kit's skeletons stand for (skeleton-pieces), at a
 * list's measure (RowStateFrame).
 */
import RowStateFrame from "./row-state-frame.svelte";

/** Four machines, one in each state a row says. */
const FLEET = [
  {
    name: "build-box",
    meta: "Linux · 3 sessions running",
    badge: "Live",
    icon: "server",
    state: "live",
  },
  {
    name: "studio-mac",
    meta: "macOS · nothing running",
    badge: "Idle",
    icon: "server",
    state: "idle",
  },
  {
    name: "cloud-runner",
    meta: "Linux · last seen 2 hours ago",
    badge: "Away",
    icon: "server",
    state: "away",
  },
  {
    name: "nimbus-build-02",
    meta: "Linux · a session asks for you",
    badge: "Needs you",
    icon: "server",
    state: "needs",
  },
];

export default {
  title: "Kit/Row state",
  component: RowStateFrame,
  args: { piece: "rows", machines: FLEET, stateLook: "glyph" },
};

/** Today's: each machine's state as its live glyph alone. */
export const MachinesByGlyph = {};

/** Each machine's state as a badge holding its glyph and word, every badge one width. */
export const MachinesByBadge = { args: { stateLook: "badge" } };

/** Today's: the session's state as its live glyph alone. */
export const SessionByGlyph = { args: { piece: "card" } };

/** The session's state as a badge holding its glyph and word. */
export const SessionByBadge = { args: { piece: "card", stateLook: "badge" } };
