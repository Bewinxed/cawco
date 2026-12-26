/**
 * Where the `/` and `@` menus stand on a composer in a card (Composer
 * `flush`: a comment's, a reply's, a note's), which has no transcript over
 * it to grow a stack's card into: in one float on the composer, in the top
 * layer (MenuFloat.svelte, the kit's popover), so no card clips it, it turns
 * to the side that holds it, and it keeps over a phone's keyboard. The menus
 * are the conversation's own, told the same way (ComposerStack `straight`).
 */

import { untrack } from "svelte";
import { frameSize } from "#lib/platform/frame-observer.js";
import { clockAround } from "#lib/platform/motion/morph.svelte.js";
import type {
  MenuStands,
  StraightStand,
  StraightSurface,
} from "./composer-stack.svelte";

/** A menu's box, and what it says of itself. */
interface Held {
  box: HTMLElement;
  /** Its box away: out of the float's flow and unseen. */
  leave: () => void;
  surface: StraightSurface;
}

export class MenuFloat implements MenuStands {
  /** The float's own box, which holds the menus' (MenuFloat.svelte). */
  host = $state.raw<HTMLElement | null>(null);
  /** The menu that stands, or the one the float is closing with. */
  #held = $state.raw<Held | null>(null);
  /** Its box's height, px, for whether a menu has anything to stand at. */
  #tall = 0;
  /** The float is open: a menu stands in it, and has had something to stand at. */
  open = $state(false);
  /** The float is on its way in with a menu that was away: from the update that shows it until the float stands. */
  coming = $state(false);

  /**
   * Its box's height. A menu with nothing in it yet has none (the `@` menu
   * before the hub's first answer), and the float opens once it has, as the
   * composer's card rises then: opened on nothing, it stood as an edge with
   * no inside, then at its whole height before its rows had faded in.
   */
  readonly sized = frameSize(
    (node: HTMLElement) => node.offsetHeight,
    (height) => {
      this.#tall = height;
      this.#opens();
    }
  );

  #opens(): void {
    if (this.#held?.surface.stands() && this.#tall > 0) {
      this.open = true;
    }
  }

  /** The float has come in: what it holds stands. */
  stood(): void {
    this.coming = false;
  }

  /** The float shut by something of its own (a press outside, Esc): its menu is put away. */
  putAway(): void {
    this.#held?.surface.putAway();
  }

  /** The float has closed: its menu goes with it, its rows held until then. */
  closed(): void {
    if (!this.open) {
      this.#held?.leave();
      this.#held = null;
    }
  }

  straight(surface: StraightSurface): StraightStand {
    let shown = $state(false);
    const stands = $derived(surface.stands());
    const turn = (box: HTMLElement, on: boolean) => {
      box.toggleAttribute("data-away", !on);
      box.toggleAttribute("data-offscreen", !on);
      shown = on;
    };
    return {
      // The float's own height tween (the kit popover's morph).
      clock: () => clockAround(this.host),
      get shown() {
        return shown;
      },
      keep: (box) => {
        const held: Held = { box, leave: () => turn(box, false), surface };
        $effect(() => {
          const { host } = this;
          if (host && box.parentElement !== host) {
            host.append(box);
          }
        });
        $effect(() => {
          const on = stands;
          untrack(() => {
            if (on) {
              if (this.#held !== held) {
                this.coming = !this.open;
                this.#held?.leave();
                this.#held = held;
              }
              turn(box, true);
              this.#opens();
            } else if (this.#held === held) {
              if (this.open) {
                this.open = false;
              } else {
                // Put away before it had anything to stand at.
                this.closed();
              }
            }
          });
        });
        return () =>
          untrack(() => {
            if (this.#held === held) {
              this.#held = null;
              this.open = false;
            }
          });
      },
      // The float goes by a press outside it: no finger drags it.
      swipe: () => () => undefined,
    };
  }
}
