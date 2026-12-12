/**
 * The cards that hang from the top bar's glass (Shell `[data-bar-group]`):
 * Caw's panel, the machines, the Jump palette and Files, shown one at a time in the
 * glass's one card (GlassCard). Opening one while another hangs swaps what
 * the card shows in place: the card stays hung, its contents cross-fade and
 * its box tweens to the new size (motion/morph). While the card stands drawn
 * out of the glass, the glass draws its join into it (Shell `.join`) and
 * Caw's lower arcs give way to the seam (NeedsCaw). A card a key opens,
 * shuts or changes lands at once, its join and Caw's arcs with it
 * (motion/keyed; DESIGN.md, The Frequency Rule).
 */

export type GlassCard = "caw" | "machines" | "jump" | "files";

class BarGlass {
  /** The card asked for: what the glass's card shows, or null for shut. */
  open = $state<GlassCard | null>(null);
  /** The glass's card stands drawn out of the glass: the glass draws its join. */
  joined = $state(false);
  /**
   * What the card gives the focus back to when it closes, handed over by
   * what opened it when the opener itself goes away: the phone's sheet,
   * whose search field opens Jump as the sheet closes, hands over what
   * invoked the sheet, the burger. "When a dialog closes, focus returns to
   * the element that invoked the dialog unless … The invoking element no
   * longer exists. Then, focus is set on another element that provides
   * logical work flow" (WAI-ARIA APG, Dialog (Modal) Pattern,
   * w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Taken, and cleared, as the
   * card opens; without it, what had the focus then.
   */
  invoker: HTMLElement | null = null;
  /**
   * The last thing that could open a card was a pointer press, not a key
   * (GlassCard reads it for the focus: a press leaves no ring on the card's
   * first row, a key's opening shows it; the motion is motion/keyed's). Set from the
   * dashboard's own window, and by a shell shortcut forwarded from an
   * artifact's page, whose keys never reach that window.
   */
  byPointer = false;
  /**
   * The machine the machines were opened onto (Jump's machine result): the
   * list that shows them (MachinesList, in this card or the phone's sidebar)
   * brings its row into view, focused, and clears it.
   */
  machine = $state<string | null>(null);
  /**
   * Words Jump is asked to find in every session (find in a conversation
   * that found nothing hands its words over): Jump's finder takes them as it
   * stands, and clears them (FinderCard).
   */
  jumpWords = $state<string | null>(null);
  /** Opens Jump on `words`, found in every session. */
  jumpWith(words: string): void {
    this.jumpWords = words;
    this.open = "jump";
  }
  /** Opens `card`, or shuts it when it is the one standing. */
  toggle(card: GlassCard): void {
    this.open = this.open === card ? null : card;
  }
  /** Opens the machines onto one machine, where the dashboard keeps them. */
  showMachine(machineId: string): void {
    this.machine = machineId;
    this.open = "machines";
  }
}

export const barGlass = new BarGlass();

/** The bar's glass, once the bar has drawn it. */
export const glassElement = (): HTMLElement | null =>
  document.querySelector<HTMLElement>("[data-bar-group]");

/**
 * On a desk the bar's glass stands hidden (the reference layout: the top
 * bar's Files word, the rail's search), so a card hangs from the control
 * that opens it there (`data-glass-opens`), the one of them drawn. Null
 * where none is drawn: the card hangs from the glass.
 */
export const deskOpener = (card: string): HTMLElement | null =>
  [
    ...document.querySelectorAll<HTMLElement>(`[data-glass-opens="${card}"]`),
  ].find((one) => !one.closest("[data-bar-group]") && one.checkVisibility()) ??
  null;

/**
 * Where a card on the glass stands. On a phone the glass is Caw's own,
 * standing the phone's 12px margin in from the screen's trailing edge, and
 * the card hangs from the tab row's floor through his neck (Shell
 * `--caw-neck`), its top edge on the floor's own line (the bar's seam, the
 * strip's shelf) so the two are one line, its trailing side straight on
 * down from the glass's and its leading side the same 12px margin; on the
 * wide bar it hangs from the glass's foot, 8px clear of the screen.
 */
/** The floor's line, px: the bar's bottom row. */
const FLOOR_LINE = 1;

export function glassPlacement(
  glass: HTMLElement | null,
  phone: boolean
): {
  collisionPadding: number;
  sideOffset: number;
} {
  if (!(phone && glass)) {
    return { collisionPadding: 8, sideOffset: 0 };
  }
  return {
    collisionPadding: 12,
    sideOffset:
      (Number.parseFloat(
        getComputedStyle(glass).getPropertyValue("--caw-neck")
      ) || 0) - FLOOR_LINE,
  };
}
