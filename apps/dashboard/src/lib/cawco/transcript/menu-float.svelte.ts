/**
 * Where the `/` and `@` menus stand on a composer in a card (Composer
 * `flush`: a comment's, a reply's, a note's), which has no transcript over
 * it to grow a stack's card into: in one float on the composer, in the top
 * layer (MenuFloat.svelte, the kit's popover), so no card clips it, it turns
 * to the side that holds it, and it keeps over a phone's keyboard. The menus
 * are the conversation's own, told the same way (ComposerStack `straight`).
 */

import { untrack } from "svelte";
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
  /** A menu stands: the float is open. */
  open = $state(false);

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
    const turn = (box: HTMLElement, on: boolean) => {
      box.toggleAttribute("data-away", !on);
      box.toggleAttribute("data-offscreen", !on);
      shown = on;
    };
    return {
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
          const stands = surface.stands();
          untrack(() => {
            if (stands) {
              if (this.#held !== held) {
                this.#held?.leave();
                this.#held = held;
              }
              turn(box, true);
              this.open = true;
            } else if (this.#held === held) {
              this.open = false;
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
