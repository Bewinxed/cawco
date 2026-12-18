import type { Attachment } from "svelte/attachments";

/**
 * A states file's frame with a mouse resting on a part, as soon as it is
 * shown: the first element under the frame that `selector` finds and the
 * page draws, pointed at `share` of its width. The part answers as it does
 * to the person's own pointer, which takes over as it enters; the mouse
 * leaves once the story no longer points.
 */
export function pointShown(
  selector: string,
  share: number
): Attachment<HTMLElement> {
  return (frame) => {
    let leave = (): void => undefined;
    const point = () => {
      const shown = [...frame.querySelectorAll<HTMLElement>(selector)].find(
        (one) => one.checkVisibility()
      );
      if (!shown) {
        return false;
      }
      const box = shown.getBoundingClientRect();
      const at = {
        clientX: box.left + box.width * share,
        clientY: box.top + box.height / 2,
        pointerType: "mouse",
      };
      const tell = (type: "pointerenter" | "pointerleave") => {
        for (
          let el: HTMLElement | null = shown;
          el && el !== frame;
          el = el.parentElement
        ) {
          el.dispatchEvent(new PointerEvent(type, at));
        }
      };
      tell("pointerenter");
      leave = () => tell("pointerleave");
      return true;
    };
    if (point()) {
      return () => leave();
    }
    const mounts = new MutationObserver(() => {
      if (point()) {
        mounts.disconnect();
      }
    });
    mounts.observe(frame, { childList: true, subtree: true });
    return () => {
      mounts.disconnect();
      leave();
    };
  };
}
