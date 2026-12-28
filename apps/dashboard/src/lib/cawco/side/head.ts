/**
 * A side surface's head controls where the head lacks room for them all
 * (the artifact panel's surface brief, Artifact panel, canvas and ink: the head's priority rule, the
 * web's as the native app's): the name keeps its own width up to
 * {@link NAME_KEEPS}px, Close stands apart (last beside the page, first
 * on a phone's sheet), and the rest stand by priority
 * ({@link HEAD_PRIORITY}) while they fit, each in its narrowest form (the
 * mode as one button, the chosen mode's glyph opening the three; Send
 * by glyph and count), the first with no room and every one after it
 * going in head order into one More menu, the glass's last, so a wider
 * head never stands fewer. The name takes the rest of its own width (on a
 * phone's head, two lines' worth) once the controls up to
 * {@link NAME_AFTER} stand, before any after them, so Reload, Open and
 * Expand go to More before the title an agent wrote is cut; and forms
 * widen only after it, each only where the room left holds it: the mode takes its three segments
 * back, then, on a pane {@link WORDS_FROM}px or wider, Send its words
 * (the artifact panel's surface brief, The title). Comments is its bubble
 * and count at every width (the surface brief, The head), so it has no
 * words to take back.
 *
 * The one prominent action stands before the tab switch does whole: where
 * the segments would send it to More, the switch folds to one button
 * ({@link besideSwitch}), and the room it gives back goes by the same
 * priority.
 */
import type { Component, Snippet } from "svelte";

/** One of the pane's controls: drawn in the head while it fits, else as More's entries. */
export interface HeadItem {
  /** The control as the head draws it. */
  bar: Snippet;
  /** Its one-button form (the mode's chosen glyph opening the three): its narrowest, taken first, `bar` once the room left holds it. */
  compact?: Snippet;
  /** Its count, said on More while this stands in it and only above 0 (Comments' open pins), beside its own `glyph` so More says what it counts, under the name `of` gives it. */
  count?: { glyph: Component; n: number; of: string };
  /** More rules it off from its neighbours: a group of entries (the mode). */
  group?: boolean;
  /** It takes the room the head has left, past the width it stands at (a phone's address field): only what nothing else would take, so it changes no other control's form. */
  grows?: boolean;
  key: string;
  /** The same control as More's entries. */
  menu: Snippet;
  /**
   * Where it stands in the head (HIG, Toolbars, Item groupings): in the
   * trailing glass of bare symbols (none), the centre (the mode, a
   * segmented control), after the name in its leading group (`lead`: a
   * browser's address, as a browser's toolbar holds it with the page's
   * title), or after the glass as the one prominent action (Send, Take
   * over), or in More whatever the room (`more`: an artifact's commands on
   * the whole of it), More standing last in the glass.
   */
  place?: "centre" | "lead" | "prominent" | "more";
  /** Its place in {@link HEAD_PRIORITY}: the lower stands while the higher goes to More. */
  priority: number;
  /** `bar` says words its glyph and count stand without (Send): drawn `compact`, they go, and they come back only on a pane {@link WORDS_FROM}px or wider. */
  words?: boolean;
}

/** The order the controls give up the head, first kept first (a browser's Take over or Hand back, its address, a design's directions and Pick, Send, the mode, Comments, a file's History, Expand, Reload, Undock, Open in new tab, a file's Download). The directions stand before Pick, so where the head holds one of them it is the switch, folded to its menu with Pick at its foot. The panel offers no New canvas: a canvas is made from the composer. */
export const HEAD_PRIORITY = {
  control: 0,
  address: 1,
  directions: 2,
  pick: 3,
  send: 4,
  mode: 5,
  comments: 6,
  history: 7,
  expand: 8,
  reload: 9,
  undock: 10,
  open: 11,
  download: 12,
} as const;

/** The name keeps its own width up to this, in px, before any control stands. */
export const NAME_KEEPS = 120;

/** The controls of this priority or lower stand before the name takes the rest of its width: the prominent action, the mode and Comments. */
const NAME_AFTER = HEAD_PRIORITY.comments;

/** A pane this wide, in px, or wider lets Send say its words where the room holds them. */
export const WORDS_FROM = 640;

/** How a control stands in the head: whole, or in its narrowest form (the mode's one button, a glyph without its words). */
export type Standing = "whole" | "compact";

/** The head's row: its room inside its padding, its gap, and the widths of what always stands in it (Close, the switch, the name). */
export interface Row {
  gap: number;
  kept: readonly number[];
  room: number;
}

/** The head's one glass of symbols: its own inset, both ends together, and the gap between its symbols. */
export interface Glass {
  gap: number;
  inset: number;
}

/** More, the glass's last: its width with a count on it and with its glyph alone, and whether it stands whatever the room (`always`: it holds what always goes in it). */
export interface More {
  always: boolean;
  counted: number;
  glyph: number;
}

export interface Sized {
  compact?: number;
  /** More says its count while this stands in it (Comments' open pins, above 0). */
  counted?: boolean;
  /** The forms it stands in the glass in: every one, its one button alone (the mode, a group of its own whole), or none (the prominent action, what stands with the name). */
  glass: "always" | "compact" | "never";
  key: string;
  priority: number;
  width: number;
  words?: boolean;
}

const total = (widths: readonly number[], gap: number) =>
  widths.reduce((sum, width) => sum + width + gap, -gap);

const narrowest = (one: Sized) => Math.min(one.width, one.compact ?? one.width);

/**
 * The room the head takes with `shown` standing and the rest in More: the
 * glass one member of the row, there only while a symbol or More stands in
 * it. Counted from the forms asked about and never from what the head draws
 * now, so one room has one answer whatever stood before.
 */
function takes(
  shown: ReadonlyMap<string, Standing>,
  row: Row,
  glass: Glass,
  more: More,
  items: readonly Sized[]
): number {
  const members = [...row.kept];
  const symbols: number[] = [];
  const away: Sized[] = [];
  for (const one of items) {
    const form = shown.get(one.key);
    if (form === undefined) {
      away.push(one);
    } else {
      const inGlass =
        one.glass === "always" ||
        (one.glass === "compact" && form === "compact");
      (inGlass ? symbols : members).push(
        form === "compact" ? narrowest(one) : one.width
      );
    }
  }
  if (more.always || away.length > 0) {
    symbols.push(away.some((one) => one.counted) ? more.counted : more.glyph);
  }
  if (symbols.length > 0) {
    members.push(glass.inset + total(symbols, glass.gap));
  }
  return total(members, row.gap);
}

/**
 * The controls that stand in the head, and how. Each is taken at its
 * narrowest (`compact` where it has one). All of them stand when they fit
 * beside what always stands (`row.kept`); else, beside More, the priority
 * prefix that fits: walked by priority and stopped at the first that
 * doesn't. Before the first control past {@link NAME_AFTER}, the name takes
 * what it still wants past what it kept (`nameWants`), as much as the room
 * left beside More holds; then forms widen in priority order, each only
 * where the room left holds the difference: a one-button form its whole
 * form first, then, with `words` (a pane {@link WORDS_FROM}px or wider), a
 * control's words.
 */
export function standing(
  row: Row,
  glass: Glass,
  more: More,
  items: readonly Sized[],
  words: boolean,
  nameWants = 0
): Map<string, Standing> {
  const ranked = [...items].sort((a, b) => a.priority - b.priority);
  const least = (one: Sized): Standing =>
    narrowest(one) < one.width ? "compact" : "whole";
  const left = (next: ReadonlyMap<string, Standing>) =>
    row.room - takes(next, row, glass, more, items);
  const every = new Map(ranked.map((one) => [one.key, least(one)]));
  let shown = new Map<string, Standing>();
  /** What the name took past what it keeps; null until it has. */
  let named: number | null = null;
  const name = () => {
    named ??= Math.max(0, Math.min(nameWants, left(shown)));
  };
  const fits = (next: ReadonlyMap<string, Standing>) =>
    left(next) >= (named ?? 0);
  for (const one of ranked) {
    if (one.priority > NAME_AFTER) {
      name();
    }
    const next = new Map(shown).set(one.key, least(one));
    if (!(fits(next) || fits(every))) {
      break;
    }
    shown = next;
  }
  name();
  const widen = (one: Sized) => {
    const next = new Map(shown).set(one.key, "whole");
    if (shown.get(one.key) === "compact" && fits(next)) {
      shown = next;
    }
  };
  for (const one of ranked.filter((each) => !each.words)) {
    widen(one);
  }
  if (words) {
    for (const one of ranked.filter((each) => each.words)) {
      widen(one);
    }
  }
  return shown;
}

/**
 * The tab switch's form, and what stands beside it: its segments, unless
 * they send one of the head's `prominent` actions to More and its one
 * button keeps it. `stand` answers what stands beside the switch in a form;
 * the folded one is asked only where the segments cost an action.
 */
export function besideSwitch(
  stand: (form: Standing) => Map<string, Standing>,
  prominent: readonly string[]
): { form: Standing; shown: Map<string, Standing> } {
  const held = (shown: Map<string, Standing>) =>
    prominent.filter((key) => shown.has(key)).length;
  const whole = stand("whole");
  if (held(whole) < prominent.length) {
    const folded = stand("compact");
    if (held(folded) > held(whole)) {
      return { form: "compact", shown: folded };
    }
  }
  return { form: "whole", shown: whole };
}
