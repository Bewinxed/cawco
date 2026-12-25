/**
 * A setup page's name (the decision library's `Setup`): the page's title,
 * renamed where it stands (SetupTitle), and the Send that names it
 * (Decisions: "Set up <name>"), read from one place. Kept through the
 * page's bridge under `name` a moment after typing rests.
 */
import { bridge, keeps, refusedOn } from "./page.svelte.js";

export const setupName = $state<{ now: string }>({ now: "" });

let timer: ReturnType<typeof setTimeout> | undefined;

/** The name as typed: drawn at once, kept once typing rests. `kept` says the name to go back to where the page won't keep it, which it says. */
export function renameTo(next: string, kept: () => string): void {
  setupName.now = next;
  bridge()?.typing?.("name", { value: next.trim() });
  clearTimeout(timer);
  timer = setTimeout(
    () =>
      keeps("name", bridge()?.set("name", next.trim()), (reason) => {
        clearTimeout(timer);
        setupName.now = kept();
        refusedOn(null, reason);
      }),
    400
  );
}
