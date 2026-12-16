/**
 * The cards standing on the tray row, one conversation's at a time: its
 * offer, or the recap of the person's return (a stack each, Composer). A
 * row above the composer holds both and the conversation's delegate tray. A composer keeps
 * the row of every conversation it can be handed (`trayRows`) and draws the
 * one it writes to (`showing`): handed the next, it shows that one's,
 * already built and laid out, where building it in the switch put its offer,
 * its tray and their chips into the page inside the click.
 */
import { type Snippet, untrack } from "svelte";
import { frameSize } from "#lib/platform/frame-observer.js";
import { handOver } from "#lib/platform/motion/rows.svelte.js";

export interface TrayRow {
  /** The session whose delegates its tray shows; empty for none. */
  delegatesOf: string;
  /** The conversation's id: what `showing` names. */
  id: string;
  /** What stands on the tray row: an offer, never an ask. */
  prompts?: Snippet;
  /** The recap of the person's return, over the offer, or over the ask the composer has grown into. */
  recap?: Snippet;
  /** The height of what the transcript stands over that card, as CSS says it: room the card leaves; none where it is not said. */
  recapOver?: string;
  /** That card stands; taken so where it is not said. One leaving keeps no room while it goes. */
  recapStands?: boolean;
  /** Something stands in the tray row, which the transcript then keeps clear; taken so where it is not said. */
  trayStands?: boolean;
}

export interface OfferStackParts {
  /** What of a conversation's row this stack stands: none, the row has no card here. */
  card: (row: TrayRow) => Snippet | undefined;
  /** Which of `trayRows` is drawn: the conversation being written to. */
  showing: () => string;
  /** Whether a conversation's card stands: one that says it does not keeps no room, from the update that says so. */
  stands?: (row: TrayRow) => boolean;
  trayRows: () => TrayRow[];
}

export class OfferStack {
  readonly #parts: OfferStackParts;
  /**
   * Each conversation's offer as it is laid out, by id, kept as it stands
   * whether shown or not: handed the next conversation, the stack is the
   * height its offer already has, and no offer moves in or out of the
   * column to say so.
   */
  readonly offerHeights: Record<string, number> = $state({});
  readonly stack = $derived.by(() => {
    const showing = this.#parts.showing();
    const row = this.#parts.trayRows().find((one) => one.id === showing);
    return row && this.#parts.stands?.(row) === false
      ? 0
      : (this.offerHeights[showing] ?? 0);
  });
  /** The rows with a card to stand on the tray row, and those with a tray. */
  readonly offered = $derived.by(() =>
    this.#parts.trayRows().flatMap((row) => {
      const card = this.#parts.card(row);
      return card ? [{ id: row.id, card }] : [];
    })
  );
  readonly trayed = $derived.by(() =>
    this.#parts.trayRows().filter((row) => row.delegatesOf)
  );
  /** The box the offers stand in: a `reflow` container. */
  offers = $state<HTMLElement>();

  constructor(parts: OfferStackParts) {
    this.#parts = parts;
    /*
     * Handed another conversation, the offer drawn changes between two built
     * already: nothing arrived or left, so nothing to animate, and nothing for
     * the offers' reflow to read inside the switch (`handOver`). Before the
     * update writes it, so the change it hears is already its own.
     */
    $effect.pre(() => {
      const box = this.offers;
      if (box && parts.showing()) {
        untrack(() => handOver(box));
      }
    });
  }

  measureOffer = (id: string) =>
    frameSize(
      (node: HTMLElement) => node.clientHeight,
      (value) => {
        this.offerHeights[id] = value;
      }
    );
}
