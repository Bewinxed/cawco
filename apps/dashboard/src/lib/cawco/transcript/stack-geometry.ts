/**
 * The composer stack's geometry as plain functions: which card of a pile
 * stands in which form, the tray row's lift and what the composer stands
 * over the transcript's foot. The stack (composer-stack.svelte.ts), its
 * dock's foot (dock-foot.svelte.ts) and the first paint's measure
 * (first-measure.ts, run before the page is drawn) each work them out here,
 * so the numbers the first paint draws are the ones the page takes up as it
 * hydrates. No runes and no imports: the first paint's script is built from
 * this file.
 */

/** A box's height as laid out, px, to the layout's own fraction and under no transform. */
export const heightOf = (node: HTMLElement): number =>
  Number.parseFloat(getComputedStyle(node).height) || node.offsetHeight;

type StackForm = "whole" | "small" | "edge" | "hidden";

export interface StackPlace {
  /** How many cards stand in front of it, as far as its look tells. */
  depth: 0 | 1 | 2;
  form: StackForm;
  z: number;
}

/** A card's depth by its place in the order, as far as its look tells. */
const DEPTHS = [0, 1, 2] as const;
/** A card's form by its place in the order: the front whole, then its small form, then an edge; the rest hidden. */
const FORMS: readonly StackForm[] = ["whole", "small", "edge"];

/**
 * Where each card of a pile stands, `order` front first: the front whole;
 * the next its small form, a row over it; one more an edge over that; the
 * rest hidden in the pill, so one ahead leaving uncovers them. Where the
 * front and the rows behind it do not fit the room (a phone's keyboard up),
 * the layout gives the edge up first (design.css `stack-slot`). With what
 * the person opened from the tray row in front (`opened`), every card
 * behind it waits in the pill, hidden, and comes back as it stood once it
 * goes.
 */
export function place(at: {
  opened: boolean;
  order: readonly string[];
}): Record<string, StackPlace> {
  const places: Record<string, StackPlace> = {};
  at.order.forEach((id, n) => {
    const z = at.order.length - n;
    if (at.opened && n > 0) {
      places[id] = { depth: 0, form: "hidden", z };
      return;
    }
    places[id] = {
      depth: DEPTHS[Math.min(n, 2)],
      form: FORMS[n] ?? "hidden",
      z,
    };
  });
  return places;
}

/** The rows the cards behind the front one take of its room: none, the small form's, or that and the edge over it. */
export const behindRows = (behind: number): 0 | 1 | 2 =>
  DEPTHS[Math.max(0, Math.min(behind, 2))];

/** The same, as a length the layout resolves (`--spacing-row`, the edge's `space-2`). */
export const BEHIND_LENGTHS = [
  "0px",
  "var(--spacing-row)",
  "calc(var(--spacing-row) + var(--spacing) * 2)",
] as const;

/** What the stack leaves clear under the column's top (design.css `stack-clear`), px, as `node`'s style resolves it. */
export const gapOf = (node: HTMLElement): number =>
  Number.parseFloat(getComputedStyle(node).getPropertyValue("--stack-clear")) ||
  0;

/** How tall a minimized question's bar stands on the pill, the step under it with it, px: its tokens, as `node`'s style resolves them. */
export function barOf(node: HTMLElement): number {
  const style = getComputedStyle(node);
  const step = (name: string): number =>
    Number.parseFloat(style.getPropertyValue(name)) || 0;
  return step("--spacing-row-compact") + step("--spacing-items");
}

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
