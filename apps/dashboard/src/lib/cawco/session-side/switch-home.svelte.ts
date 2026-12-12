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
import type { Attachment } from "svelte/attachments";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import { moveInto } from "#lib/platform/move-node.js";

export class SwitchHome {
  /** The switch itself. */
  box = $state<HTMLElement>();
  /** Where it waits, unseen, while no slot holds it. */
  parking = $state<HTMLElement>();
  /** The slot that holds it now, by its place, and where it stood as the last one let it go. */
  #at: string | null = null;
  #left: { at: string; rect: DOMRect } | null = null;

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
      const parked = box.parentElement === this.parking;
      const was = parked
        ? this.#left
        : { at: this.#at ?? "", rect: box.getBoundingClientRect() };
      this.#left = null;
      moveInto(slot, box);
      this.#at = at;
      const across =
        was !== null && (was.at === "corner") !== (at === "corner");
      if (across) {
        this.#glide(box, was.rect);
      }
      return () => {
        if (box.parentElement === slot && this.parking) {
          const rect = box.getBoundingClientRect();
          this.#left = rect.width > 0 ? { at, rect } : null;
          this.#at = null;
          moveInto(this.parking, box);
        }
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
    box.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], {
      duration: dur("--duration-slow"),
      easing: ease("--ease-drawer"),
    });
  }
}
