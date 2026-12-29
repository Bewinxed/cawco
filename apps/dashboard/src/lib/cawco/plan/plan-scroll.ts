/**
 * The plan's list scrolled to its end, when a press folds rows away there:
 * the shorter list can't hold the scroll, and the browser takes it back in
 * one frame, every row jumping down by as much as went. The list keeps its
 * height instead, from the moment its rows change and before any layout sees
 * them gone, and scrolls back to where it ends now, as what opens scrolls
 * into view; the room goes once it is there. The names under the card's
 * title follow it as they follow any scroll.
 */
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";

/** How long the list has stood still, short of its end, before it is sent on: a finger that caught it let it go. */
const STOOD_MS = 200;

export const scrollsBack: Attachment<HTMLElement> = (scroller) => {
  const list = scroller.firstElementChild;
  if (!(list instanceof HTMLElement)) {
    return;
  }
  /**
   * Where it is scrolled to, and how tall its list was last laid out. A
   * list mounts at its top, and every scroll after that is heard
   * (`onscroll`), a place put back by its pane's move too (workspace/dock):
   * read here, as the plan mounted in a split's update, it laid the whole
   * page out in that update (42ms, the live dashboard, 2026-12-29).
   */
  let top = 0;
  let tall = 0;
  /** Where the list ends now, while it is on its way there in the room it had. */
  let end: number | null = null;
  let touched = false;
  let stood: ReturnType<typeof setTimeout> | undefined;

  const letGo = () => {
    end = null;
    clearTimeout(stood);
    list.style.minBlockSize = "";
  };
  const go = () => {
    if (end !== null) {
      scroller.scrollTo({ behavior: "smooth", top: end });
    }
  };
  const settle = () => {
    if (end === null) {
      return;
    }
    clearTimeout(stood);
    if (top <= end + 0.5) {
      letGo();
    } else if (!touched) {
      stood = setTimeout(go, STOOD_MS);
    }
  };
  const onscroll = () => {
    top = scroller.scrollTop;
    settle();
  };
  const ontouchstart = () => {
    touched = true;
  };
  const ontouchend = () => {
    touched = false;
    settle();
  };

  /** How tall the list's rows are, whatever room it keeps. */
  const rowsTall = (): number => {
    const last = list.lastElementChild;
    if (!(last instanceof HTMLElement)) {
      return 0;
    }
    const from = last.offsetParent === list ? 0 : list.offsetTop;
    return last.offsetTop - from + last.offsetHeight;
  };
  const sizes = frameObserver(null, {
    inside: () => {
      const rows = rowsTall();
      if (list.style.minBlockSize === "") {
        tall = rows;
        return;
      }
      const spare = list.offsetHeight - rows;
      const most = Math.max(
        0,
        scroller.scrollHeight - scroller.clientHeight - spare
      );
      const now = scroller.scrollTop;
      if (spare <= 0 || now <= most + 1) {
        tall = rows;
        return letGo;
      }
      if (most === end) {
        return;
      }
      return () => {
        end = most;
        go();
      };
    },
  });
  /** Rows went: the list keeps its height until the frame has laid out the rest and read what it comes to, and the scroll a layout asked for meanwhile has taken back already (WebKit does it there) is put back. */
  const changes = new MutationObserver((records) => {
    const went = records.some((record) =>
      [...record.removedNodes].some((node) => node instanceof HTMLElement)
    );
    if (went && top > 0 && scrollMotion(motionOk.current) === "smooth") {
      if (end === null) {
        list.style.minBlockSize = `${tall}px`;
        scroller.scrollTop = top;
      }
      sizes.readInFrame();
    }
  });
  changes.observe(list, { childList: true, subtree: true });
  sizes.observe(list);
  const passive = { passive: true };
  scroller.addEventListener("scroll", onscroll, passive);
  scroller.addEventListener("touchstart", ontouchstart, passive);
  scroller.addEventListener("touchend", ontouchend, passive);
  scroller.addEventListener("touchcancel", ontouchend, passive);
  return () => {
    letGo();
    changes.disconnect();
    sizes.disconnect();
    scroller.removeEventListener("scroll", onscroll);
    scroller.removeEventListener("touchstart", ontouchstart);
    scroller.removeEventListener("touchend", ontouchend);
    scroller.removeEventListener("touchcancel", ontouchend);
  };
};
