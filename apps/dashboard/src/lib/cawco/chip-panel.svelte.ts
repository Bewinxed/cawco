/**
 * The house hover panel (HoverPanel) opened from an inline chip in written
 * words (ui/chip `inline`): a session's (SessionReference), a skill's
 * (SkillChip). Pressing the chip opens it beside the chip, on the kit's
 * layer (HoverPanel `beside`), which finds the chip by its `aria-controls`
 * and keeps to it as the text scrolls; a press outside the panel and the
 * chip, Escape, or the chip scrolling out of view puts it away. Opened from
 * the keys, focus goes into it.
 *
 * Made while its component initialises: the listeners live as long as it.
 */
import { tick } from "svelte";
import { pressOutside } from "./press-outside";

export class ChipPanel {
  chip = $state<HTMLElement>();
  open = $state(false);

  readonly #id: string;
  readonly #opening: (() => void) | undefined;

  /** `id` is the panel's element id; `opening` runs as it opens. */
  constructor(id: string, opening?: () => void) {
    this.#id = id;
    this.#opening = opening;
    $effect(() => {
      const at = this.chip;
      const panel = this.open ? document.getElementById(this.#id) : null;
      if (!(at && panel)) {
        return;
      }
      return this.#watch(at, panel);
    });
  }

  press = async (event: MouseEvent): Promise<void> => {
    if (this.open || !this.chip) {
      this.open = false;
      return;
    }
    this.#opening?.();
    this.open = true;
    // Opened from the keys (a click with no pointer), focus goes in with it.
    if (event.detail === 0) {
      await tick();
      const panel = document.getElementById(this.#id);
      (
        panel?.querySelector<HTMLElement>(
          '[data-slot="acts"] a, [data-slot="acts"] button'
        ) ?? panel
      )?.focus();
    }
  };

  close(refocus: boolean): void {
    this.open = false;
    if (refocus) {
      this.chip?.focus();
    }
  }

  #watch(at: HTMLElement, panel: HTMLElement): () => void {
    const stopPress = pressOutside(panel, (event) => {
      if (!(event.target instanceof Node && at.contains(event.target))) {
        this.close(false);
      }
    });
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        this.close(true);
      }
    };
    const sight = new IntersectionObserver((entries) => {
      if (!entries.at(-1)?.isIntersecting) {
        this.close(false);
      }
    });
    sight.observe(at);
    window.addEventListener("keydown", key);
    return () => {
      stopPress();
      sight.disconnect();
      window.removeEventListener("keydown", key);
    };
  }
}
