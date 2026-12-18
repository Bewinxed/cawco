/**
 * The offers standing on the tray row, one conversation's at a time. A
 * composer keeps the row of every conversation it can be handed (`trayRows`)
 * and draws the one it writes to (`showing`): handed the next, it shows that
 * one's, already built and laid out, where building it in the switch put its
 * card into the page inside the click. A conversation's delegates fold under
 * it in the sidebar, never on this row.
 */

import type { AwayNote } from "@cawco/core/away-note";
import { type Snippet, untrack } from "svelte";
import { frameSize } from "#lib/platform/frame-observer.js";
import { handOver } from "#lib/platform/motion/rows.svelte.js";
import type { ComposerAsk } from "./grown-ask.svelte";

/** The away note standing on a conversation's pile (AwayNoteCard). */
export interface TrayNote {
  /** Put away: it stands, out of reach, until the transcript has drawn what it uncovers (SessionPane `standingNote`), and then goes. */
  goes: boolean;
  note: AwayNote;
}

export interface TrayRow {
  /** The ask parked on the conversation, built on its pile of the composer's stack (composer-stack.svelte.ts); none with none. */
  ask?: ComposerAsk | null;
  /** The note its session left the person while they were away, a card of the conversation's pile on the composer's stack (composer-stack.svelte.ts); none with none. */
  awayNote?: TrayNote;
  /** The conversation's id: what `showing` names. */
  id: string;
  /** What stands on the tray row: an offer, never an ask. */
  prompts?: Snippet;
  /** Something stands in the tray row, which the transcript then keeps clear; taken so where it is not said. */
  trayStands?: boolean;
}

export interface OfferStackParts {
  /** What of a conversation's row this stack stands: none, the row has no card here. */
  card: (row: TrayRow) => Snippet | undefined;
  /** Which of `trayRows` is drawn: the conversation being written to. */
  showing: () => string;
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
  readonly stack = $derived.by(
    () => this.offerHeights[this.#parts.showing()] ?? 0
  );
  /** The rows with a card to stand on the tray row. */
  readonly offered = $derived.by(() =>
    this.#parts.trayRows().flatMap((row) => {
      const card = this.#parts.card(row);
      return card ? [{ id: row.id, card }] : [];
    })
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
