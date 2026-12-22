/**
 * Under less motion a box standing on an element by anchor positioning
 * (the lit ring, the question's float, cawco/question) does not travel to
 * the next element: a still copy of it stays on the element it leaves and
 * fades out over the fast step while the box fades in where it now
 * stands, on the compositor, nothing moving. Called before the box's anchor
 * moves; it hands back the crossfade, run once the box stands at its new
 * element.
 */
import {
  anchorable,
  anchorName,
  nameOff,
  nameOn,
} from "@cawco/core/anchor-names";
import { styleRan } from "#lib/platform/motion/style-ran.js";

export function fadeAcross(box: HTMLElement, from: Element): () => void {
  const copy = box.cloneNode(true);
  if (!(copy instanceof HTMLElement && anchorable(from))) {
    return () => undefined;
  }
  const name = anchorName("asked-leaving");
  nameOn(from, name);
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  copy.style.setProperty("position-anchor", name);
  copy.style.setProperty("pointer-events", "none");
  box.after(copy);
  // A layer the kit raises to the top layer is shown there too.
  if (copy.hasAttribute("popover")) {
    copy.showPopover();
  }
  return () => {
    copy.classList.add("animate-fade-out", "anim-dur-fast", "anim-ease-linear");
    styleRan(copy).then(() => {
      copy.remove();
      nameOff(from, name);
    });
    const comes = ["animate-fade-in", "anim-dur-fast", "anim-ease-linear"];
    box.classList.add(...comes);
    styleRan(box).then(() => box.classList.remove(...comes));
  };
}
