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
  /** Where it stood as the slot that held it let it go. */
  #left: DOMRect | null = null;

  /** A slot that holds the switch while `active`: moved in as it holds, parked as it lets go unless another slot took it first. */
  holds(active: boolean): Attachment<HTMLElement> {
    return (slot) => {
      const { box } = this;
      if (!(active && box)) {
        return;
      }
      const parked = box.parentElement === this.parking;
      const from = parked ? this.#left : box.getBoundingClientRect();
      moveInto(slot, box);
      this.#glide(box, from);
      return () => {
        if (box.parentElement === slot && this.parking) {
          this.#left = box.getBoundingClientRect();
          moveInto(this.parking, box);
        }
      };
    };
  }

  #glide(box: HTMLElement, from: DOMRect | null): void {
    if (!(from && from.width > 0 && motionOk.current)) {
      return;
    }
    const to = box.getBoundingClientRect();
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
