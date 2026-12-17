/**
 * The cards the shell's controls open over the page: Caw's panel on a phone,
 * the machines and Jump, one at a time (ShellCards). Each opens from the
 * control it was asked for from, in the kit's popover, and with no control
 * to stand on, as a dialog in the screen's middle; a phone's Jump is always
 * that dialog's sheet (OpenedCard).
 */

export type ShellCard = "caw" | "machines" | "jump";

/** The control drawn now that opens `card` (`data-glass-opens`): the top bar's search, Caw's head. Null where none is drawn. */
const controlOf = (card: ShellCard): HTMLElement | null =>
  [
    ...document.querySelectorAll<HTMLElement>(`[data-glass-opens="${card}"]`),
  ].find((one) => one.checkVisibility()) ?? null;

/**
 * What Jump opens from when a key asks for it: the composer he is typing in,
 * or the search control the focus is on; null with neither, and it opens in
 * the screen's middle.
 */
export const focusedOpener = (): HTMLElement | null =>
  document.activeElement?.closest<HTMLElement>(
    '[data-slot="composer"], [data-glass-opens="jump"]'
  ) ?? null;

class BarGlass {
  #open = $state<ShellCard | null>(null);
  /** What each card was last opened from, kept while it closes; null for the screen's middle. */
  #openers = $state.raw<Record<ShellCard, HTMLElement | null>>({
    caw: null,
    jump: null,
    machines: null,
  });
  /**
   * What a card gives the focus back to when it closes, handed over by what
   * opened it when the opener itself goes away: the phone's sheet, whose
   * search field opens Jump as the sheet closes, hands over what invoked the
   * sheet, the burger. "When a dialog closes, focus returns to the element
   * that invoked the dialog unless … The invoking element no longer exists.
   * Then, focus is set on another element that provides logical work flow"
   * (WAI-ARIA APG, Dialog (Modal) Pattern,
   * w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Cleared as the card closes.
   */
  invoker: HTMLElement | null = null;
  /**
   * The last thing that could open something was a pointer press, not a key
   * (FilesHere). Set from the dashboard's own window (ShellCards), and by a
   * shell shortcut forwarded from an artifact's page, whose keys never reach
   * that window.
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
  /** The card standing open, or null. */
  get open(): ShellCard | null {
    return this.#open;
  }
  /** What `card` stands on, or last stood on; null for the screen's middle. */
  openerOf(card: ShellCard): HTMLElement | null {
    return this.#openers[card];
  }
  /** Opens `card` from `opener`, or in the screen's middle where that is none or is not drawn. */
  show(card: ShellCard, opener: HTMLElement | null = controlOf(card)): void {
    this.#openers = {
      ...this.#openers,
      [card]: opener?.checkVisibility() ? opener : null,
    };
    this.#open = card;
  }
  /** Shuts whichever card stands. */
  shut(): void {
    this.#open = null;
  }
  /** Opens `card`, or shuts it when it is the one standing. */
  toggle(card: ShellCard, opener?: HTMLElement | null): void {
    if (this.#open === card) {
      this.shut();
    } else {
      this.show(card, opener);
    }
  }
  /** Opens Jump on `words`, found in every session. */
  jumpWith(words: string, opener: HTMLElement | null): void {
    this.jumpWords = words;
    this.show("jump", opener);
  }
  /** Opens the machines onto one machine, where the dashboard keeps them. */
  showMachine(machineId: string, opener: HTMLElement | null): void {
    this.machine = machineId;
    this.show("machines", opener);
  }
}

export const barGlass = new BarGlass();
