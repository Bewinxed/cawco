/**
 * The composer stack's geometry as plain functions of what the layout
 * measures: where each card of a pile stands, the room over the pill, the
 * tray row's lift and what the composer stands over the transcript's foot.
 * The stack (composer-stack.svelte.ts), its dock's foot (dock-foot.svelte.ts)
 * and the first paint's measure (first-measure.ts, run before the page is
 * drawn) each work them out here, so the numbers the first paint draws are
 * the ones the page takes up as it hydrates. No runes and no imports: the
 * first paint's script is built from this file.
 */

/**
 * A box's height as laid out, px, to the layout's own fraction and under no
 * transform: what the page's flow stood a card at (StackCard's slot) and
 * what its `translate` then takes, to the same fraction. Rounded
 * (`offsetHeight`), a card laid out at 302.4px moved 0.4px as its pile was
 * placed.
 */
export const heightOf = (node: HTMLElement): number =>
  Number.parseFloat(getComputedStyle(node).height) || node.offsetHeight;

type StackForm = "whole" | "small" | "edge" | "hidden";

export interface StackPlace {
  /** How many cards stand in front of it, as far as its look tells. */
  depth: 0 | 1 | 2;
  form: StackForm;
  /** How high its top edge stands over the pill's top, px. */
  top: number;
  z: number;
}

/** How much of a card's head shows over the small form in front of it, px (`space-2`). */
const EDGE = 8;
/** A card's depth by its place in the order, as far as its look tells. */
const DEPTHS = [0, 1, 2] as const;

/**
 * Where each card of a pile stands, `order` front first: the front whole,
 * standing its height over the pill; the next its small form, a row over
 * it; one more an edge over that; the rest hidden at the top of the last one
 * shown, so one ahead leaving uncovers them. Where the front and the rows
 * behind it do not fit the room (a phone's keyboard up), the edge goes
 * first and the small form counts it. Ducked, every card waits in the pill;
 * with what the person opened from the tray row in front (`opened`), every
 * card behind it does, hidden, and comes back as it stood once it goes.
 */
export function place(at: {
  ducked: boolean;
  heights: Readonly<Record<string, number>>;
  opened: boolean;
  order: readonly string[];
  room: number;
  strip: number;
}): Record<string, StackPlace> {
  const places: Record<string, StackPlace> = {};
  const [front] = at.order;
  const tight =
    at.order.length > 2 && (at.heights[front] ?? 0) + at.strip + EDGE > at.room;
  let top = 0;
  at.order.forEach((id, n) => {
    let form: StackForm = "hidden";
    if (n === 0) {
      form = "whole";
      top += at.heights[id] ?? 0;
    } else if (at.opened) {
      places[id] = { depth: 0, form, top: 0, z: at.order.length - n };
      return;
    } else if (n === 1) {
      form = "small";
      top += at.strip;
    } else if (n === 2 && !tight) {
      form = "edge";
      top += EDGE;
    }
    places[id] = {
      depth: DEPTHS[Math.min(n, 2)],
      form,
      top: at.ducked ? 0 : top,
      z: at.order.length - n,
    };
  });
  return places;
}

/** The rows the cards behind the front one take of its room: none, the small form's, or that and the edge over it. */
export function behindRows(
  behind: number,
  strip: number,
  room: number
): 0 | 1 | 2 {
  if (behind < 1) {
    return 0;
  }
  return behind > 1 && room > strip + EDGE ? 2 : 1;
}

/** What the cards behind the front one take of its room, px. */
export const behindRoom = (
  behind: number,
  strip: number,
  room: number
): number => [0, strip, strip + EDGE][behindRows(behind, strip, room)];

/** The same, as a length the layout resolves (`--spacing-row`, the edge's `space-2`). */
export const BEHIND_LENGTHS = [
  "0px",
  "var(--spacing-row)",
  "calc(var(--spacing-row) + var(--spacing) * 2)",
] as const;

/**
 * The room the stack has over the pill, px: the column less what it leaves
 * clear under its top (`gap`, plan 4.6), and less the tray row where it rides on the
 * pile's top (the Deck), so the row stands inside the column with the
 * cards.
 */
export const stackRoomOf = (column: number, gap: number, tray: number) =>
  Math.max(0, column - gap - tray);

/** The room over the pill as one read takes it. */
export interface RoomRead {
  /** How tall a minimized question's bar stands on the pill, the step under it with it, there or not, px. */
  bar: number;
  /** The pill's height, px. */
  base: number;
  /** The pane's column over the pill, where the pill comes to rest, px. */
  column: number;
  /** The pill's width, px. */
  width: number;
}

/**
 * How far what stands between `node` and `top` (`node` itself, not `top`)
 * is moved down by a translate or a transform at this moment, px: the
 * composer's entry rise (Composer `rise`, 8px over --duration-fast) moves
 * the shell while the first room is read, and the room is its layout's,
 * never a frame of a move. Read as the first paint and every later read
 * stand it: a column read mid-rise stood the first card 8px taller than
 * at every later rest.
 */
function movedBetween(node: HTMLElement, top: HTMLElement): number {
  let moved = 0;
  for (
    let at: HTMLElement | null = node;
    at && at !== top;
    at = at.parentElement
  ) {
    const style = getComputedStyle(at);
    if (style.translate !== "none") {
      moved += Number.parseFloat(style.translate.split(" ")[1] ?? "0") || 0;
    }
    if (style.transform !== "none") {
      moved += new DOMMatrixReadOnly(style.transform).m42;
    }
  }
  return moved;
}

/**
 * The room as laid out now: the column from the shell's top, where the
 * cards hang from (ComposerStack.svelte's window), up to the dock's top, to
 * the layout's own fraction, less `left`, how far a falling keyboard still
 * takes the dock's foot down.
 */
export function readRoom(parts: {
  dock: HTMLElement;
  left: number;
  pill: HTMLElement;
  shell: HTMLElement;
}): RoomRead {
  const column =
    parts.shell.getBoundingClientRect().top -
    parts.dock.getBoundingClientRect().top -
    parts.left -
    movedBetween(parts.shell, parts.dock);
  const style = getComputedStyle(parts.shell);
  const step = (name: string): number =>
    Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    bar: step("--spacing-row-compact") + step("--spacing-items"),
    base: parts.pill.offsetHeight,
    column: Math.max(0, column),
    width: parts.pill.offsetWidth,
  };
}

/** What the stack leaves clear under the column's top (design.css `stack-clear`), px. */
export const gapOf = (shell: HTMLElement): number =>
  Number.parseFloat(
    getComputedStyle(shell).getPropertyValue("--stack-clear")
  ) || 0;

/**
 * How far the tray row is lifted to ride on the pile's top, px: the pile's
 * top less how far the row's foot already stands over the pill's (`lead`:
 * the lines between them), never under its rest.
 */
export const trayLift = (top: number, lead: number): number =>
  Math.max(0, top - lead);

/** How far the tray row's foot stands over the pill's top at rest, px: its panel's track less the pill. */
export const trayLead = (track: number, base: number): number =>
  Math.max(0, track - base);

/**
 * The composer's panel as laid out (DockFoot `measurePanel`): its own
 * height, and its track, from the tray row's foot to the dock's, at least
 * the panel at rest.
 */
export function panelOf(node: HTMLElement): { panel: number; track: number } {
  const row = node.previousElementSibling;
  const track =
    row instanceof HTMLElement
      ? node.offsetTop + node.offsetHeight - (row.offsetTop + row.offsetHeight)
      : node.clientHeight;
  return {
    panel: node.clientHeight,
    track: Math.max(node.clientHeight, track),
  };
}

/** What makes up what the composer stands over the transcript's foot (DockFoot). */
export interface FootParts {
  /** The pill's row of bars, while it steps aside for what the person opened, which shows its question itself: its height, still kept clear; 0 with none aside. */
  aside: number;
  /** How high the stack is drawn over the composer's foot, where it lands, whatever is in front on it; 0 with none up. */
  drawnRise: number;
  /** Find's places' height over the pill; 0 with none standing. Its line is in `panel`. */
  find: number;
  /** The tray row's height. */
  lift: number;
  /** The panel's own height. */
  panel: number;
  /** How high what waits stands over the composer's foot, where it lands, whatever the person opened in front of it; 0 with none. */
  rise: number;
  /** The panel's track (`panelOf`). */
  track: number;
  /** The tray row rides on the stack's top. */
  trayRides: boolean;
  /** Something stands in the tray row, so the transcript keeps it clear. */
  trayStands: boolean;
}

/**
 * What the composer stands over the transcript's foot, px (DockFoot,
 * dock-foot.svelte.ts `ComposerFoot`): `standing`, all told; `drawn`, how
 * high the highest thing it draws stands over its dock's foot; `rows`, the
 * panel as drawn; `rises`, the room past those rows and the tray row for what
 * parks there: what waits, the row that stepped aside and find's places;
 * `over`, what is drawn past them that nothing riding with the tray row is
 * lifted over. A row that steps aside is out of `rows`: what rides on the
 * pill is carried off its new top as it leaves (ComposerStack `turnRow`), so
 * a panel told as tall as before would stand all of it a row too high.
 */
export function footOf(parts: FootParts) {
  const { aside, find, lift, panel, trayRides } = parts;
  /** A pile's top, with the tray row riding on it. */
  const ridden = (rise: number): number =>
    rise > 0 && trayRides ? rise + lift : rise;
  const waits = ridden(parts.rise);
  const drawn = ridden(parts.drawnRise);
  const tray = parts.trayStands ? lift : 0;
  const past = (top: number): number => Math.max(0, top - panel - tray);
  return {
    drawn: Math.max(parts.track + tray, drawn),
    over: (trayRides ? 0 : past(drawn)) + find,
    rises: past(waits) + aside + find,
    rows: panel,
    standing: Math.max(panel + lift, waits) + aside,
  };
}
