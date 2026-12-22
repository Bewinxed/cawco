/**
 * The pane's one switch (Preview, Changes, Session, and Task while one
 * stands beside), mounted once and moved, never made again, between the
 * slots that hold it in turn (the owner, 2026-12-12: "having it persistent
 * and portaling between the two"): the conversation's top trailing corner
 * while the pane is away, and the head of the tab on show while it is open.
 * The DOM's atomic move (platform/move-node.ts) keeps its focus, its
 * tooltip and its wash; it glides from where it stood to where it lands as
 * one object (DESIGN.md, Motion: "What exists on both sides of a change
 * travels between them"), on transforms alone, and with less motion it
 * simply stands there.
 */
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import { moveInto } from "#lib/platform/move-node.js";

export class SwitchHome {
  /** The switch itself. */
  box = $state<HTMLElement>();
  /** Where it waits, unseen, while no slot holds it. */
  parking = $state<HTMLElement>();
  /** The slot that holds it now, by its place; null while it is parked. */
  #at = $state<string | null>(null);
  /** Where it stood as the last slot let it go. */
  #left: { at: string; rect: DOMRect } | null = null;
  /** The place it stands in now, once moved there: null while no slot holds it. */
  get at(): string | null {
    return this.#at;
  }
  /** Where it stands before the update in hand moves it (`leaves`). */
  #stood: DOMRect | null = null;
  /**
   * Its box is read, for the glide across the corner: called before the
   * update that moves it writes anything (`$effect.pre`), while the page is
   * laid out as it is drawn. Read as it moved, in the middle of that update,
   * the reading laid the conversation out for itself.
   */
  leaves(): void {
    const { box } = this;
    this.#stood =
      box && untrack(() => this.#at) ? box.getBoundingClientRect() : null;
  }
  /** Counts the slots that took it, so a slot letting go parks it only while no slot took it since. */
  #claims = 0;

  /**
   * A slot that holds the switch while `active`: moved in as it holds,
   * parked as it lets go unless another slot took it first. `at` names the
   * place: a tab's head (each the same spot, at its head's trailing end) or
   * the conversation's corner. Only a move between the corner and a head
   * glides; from one tab's head to another's the switch stays where it is,
   * as one object that does not move (the owner's pin, 2026-12-12: "when
   * switching to the middle option the whole thing jumps to the middle of
   * the screen then back up": a head's move glided from where the switch
   * stood when the corner last let it go, half a screen away).
   */
  holds(active: boolean, at: string): Attachment<HTMLElement> {
    return (slot) => {
      const { box } = this;
      if (!(active && box)) {
        return;
      }
      // Where it came from: the slot it still stands in (a slot letting go
      // parks it only once the flush is over, so the next slot finds it
      // there), or the parking with where the last slot left it. Its box is
      // read only for a glide, across the corner: a move from one head to
      // another reads no layout in the switch's flush (the owner's pin 30,
      // 2026-12-13: every tab switch forced a layout here).
      const parked = box.parentElement === this.parking;
      const from = parked ? this.#left?.at : untrack(() => this.#at);
      const across =
        typeof from === "string" && (from === "corner") !== (at === "corner");
      let rect: DOMRect | undefined;
      if (across) {
        rect = parked
          ? this.#left?.rect
          : (this.#stood ?? box.getBoundingClientRect());
      }
      this.#left = null;
      this.#stood = null;
      this.#claims += 1;
      moveInto(slot, box);
      this.#at = at;
      if (rect) {
        this.#glide(box, rect);
      }
      return () => {
        const claims = this.#claims;
        queueMicrotask(() => {
          if (
            claims === this.#claims &&
            box.parentElement === slot &&
            this.parking
          ) {
            const left = box.getBoundingClientRect();
            this.#left = left.width > 0 ? { at, rect: left } : null;
            this.#at = null;
            moveInto(this.parking, box);
          }
        });
      };
    };
  }

  /** Glides from `from` to where the switch lands, read once its new place has laid out. */
  #glide(box: HTMLElement, from: DOMRect): void {
    if (!(from.width > 0 && motionOk.current)) {
      return;
    }
    requestAnimationFrame(() => this.#play(box, from));
  }

  #play(box: HTMLElement, from: DOMRect): void {
    const to = box.getBoundingClientRect();
    if (to.width === 0) {
      return;
    }
    const dx = from.right - to.right;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      return;
    }
    // CSS can't: it moves from one parent to another, between two boxes read off the page.
    const glide = box.animate(
      [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }],
      { duration: dur("--duration-slow"), easing: ease("--ease-drawer") }
    );
    glide.onfinish = () => glide.cancel();
  }
}
