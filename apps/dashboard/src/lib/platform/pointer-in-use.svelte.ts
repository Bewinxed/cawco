/**
 * The pointer the person last used, a mouse or a finger. A laptop with a
 * touch screen has both, and a media query names only the device's first:
 * what one of them alone can reach follows the one in the person's hand.
 * Before either is used it is the device's own (the server, which knows
 * neither, says finger: what only a finger needs is in its page, and goes as
 * the page comes to life). A pen touches as a finger does.
 */
import { MediaQuery } from "svelte/reactivity";

const cursor = new MediaQuery("(hover: hover) and (pointer: fine)", false);

let used = $state.raw<"finger" | "mouse" | null>(null);

if (typeof document !== "undefined") {
  const hear = ({ pointerType }: PointerEvent) => {
    used = pointerType === "mouse" ? "mouse" : "finger";
  };
  const options = { capture: true, passive: true } as const;
  document.addEventListener("pointerdown", hear, options);
  document.addEventListener("pointermove", hear, options);
}

/** The person points with a finger now. */
export const byFinger = (): boolean =>
  used === null ? !cursor.current : used === "finger";

/** The person has touched the page and not moved a mouse since: a finger in hand, whatever the device's own pointer (which a media query knows from the first paint). */
export const fingerUsed = (): boolean => used === "finger";
