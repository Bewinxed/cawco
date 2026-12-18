import type { Attachment } from "svelte/attachments";

/**
 * A states file's frame pressing what a person presses to open a part, once,
 * as soon as it is shown: the first element under the frame that `selector`
 * finds and the page draws (`checkVisibility`). A control the frame's width
 * hides (the phone's sidebar toggle on a desk) is never pressed, so the
 * frame shows the part as the app draws it at that width: opened where the
 * phone opens it, as it stands on a desk. One already open
 * (`aria-expanded`), as a store the story's frames share leaves it, is
 * left as it stands: pressed again, a toggle would shut it. `pointer`:
 * the press begins as a mouse's does, so the part it opens takes no
 * keyboard focus. `release`: what it pressed open is pressed shut again once
 * the story no longer asks for it, as the person steps to the next.
 */
export function pressShown(
  selector: string,
  { pointer = false, release = false } = {}
): Attachment<HTMLElement> {
  return (frame) => {
    let pressed: HTMLElement | null = null;
    const letGo = () => {
      if (release && pressed?.getAttribute("aria-expanded") === "true") {
        pressed.click();
      }
    };
    const press = () => {
      const shown = [...frame.querySelectorAll<HTMLElement>(selector)].find(
        (one) => one.checkVisibility()
      );
      if (shown && shown.getAttribute("aria-expanded") !== "true") {
        if (pointer) {
          shown.dispatchEvent(
            new PointerEvent("pointerdown", { bubbles: true })
          );
        }
        shown.click();
        pressed = shown;
        if (pointer) {
          shown.blur();
        }
      }
      return shown !== undefined;
    };
    if (press()) {
      return letGo;
    }
    // What it presses may mount after the frame does (the Shell draws its
    // phone glass once the first paint lets go).
    const mounts = new MutationObserver(() => {
      if (press()) {
        mounts.disconnect();
      }
    });
    mounts.observe(frame, { childList: true, subtree: true });
    return () => {
      mounts.disconnect();
      letGo();
    };
  };
}
