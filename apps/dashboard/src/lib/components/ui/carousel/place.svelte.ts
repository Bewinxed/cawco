/**
 * Where a carousel stands, and what moves it. The carousel is a scroller
 * of its slides side by side, a stop each (design.css `carousel`,
 * `carousel-stop`), so a finger or a trackpad moves it the way the phone's
 * strip of conversations is moved (workspace/gesture.svelte.ts): by the
 * browser, in every frame, whatever the page's main thread is doing, with
 * the platform's own glide, snap and bounce. The page hears of a scroll
 * only once it has come to rest (`scrollend`; where a browser has none,
 * once none has come for `IDLE_MS`), to say which slide is in view.
 *
 * A slide chosen any other way (a button, a key) lands as a settle: the
 * scroller stands at it at once, and its track is drawn where it stood and
 * settles on the house's spring, played by the compositor, as a tab chosen
 * by a tap lands on the strip. A smooth programmatic scroll would be
 * UIKit's own curve instead, and with snap it can rebound on iOS (WebKit
 * bug 300086). With less motion asked for, it jumps.
 *
 * A mouse has no drag of its own for a scroller, so the carousel gives it
 * one: where a fine pointer is among the pointers, a mouse drags the
 * track, and let go it goes on to the next slide or back by the house's
 * rule (`goesOn`). A phone holds no listener of the mouse's.
 */

import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { MediaQuery } from "svelte/reactivity";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import {
  goesOn,
  integrate,
  Release,
  type Sample,
  sampleAt,
  spring,
} from "#lib/platform/motion/spring.js";

/** With no `scrollend` (Safari before 26.2): the scroll has ended once none has come for this long, ms. */
const IDLE_MS = 120;
/** A mouse's travel before it drags, px; a drag past it is no click. */
const DRAG_SLOP = 10;
/** How much of a drag past either end the track follows. */
const PAST_END = 0.3;
/** What keeps a mouse's press its own: a field's caret and selection. */
const FIELD = "input, select, textarea, [contenteditable='true']";

const fine = new MediaQuery("(any-pointer: fine)");

export class Place {
  /** The slide in view, from 0. */
  at = $state(0);
  /** How many slides it holds. */
  count = $state(0);
  readonly canBack = $derived(this.at > 0);
  readonly canOn = $derived(this.at < this.count - 1);

  #scroller: HTMLElement | null = null;
  #track: HTMLElement | null = null;
  /** The settle in flight, and the path it plays. */
  #settle: { run: Animation; path: Sample[] } | null = null;

  /** Moves `by` slides on from the one in view. */
  step(by: number): void {
    this.go(this.at + by);
  }

  /** Lands on slide `index`: at once, the track settling from where it is drawn. */
  go(index: number): void {
    const scroller = this.#scroller;
    if (!scroller || this.count === 0) {
      return;
    }
    const to = Math.max(0, Math.min(this.count - 1, index));
    const { drawn, speed } = this.#drawn();
    this.#stopSettle();
    this.at = to;
    const left = this.#placeOf(to);
    scroller.scrollLeft = left;
    this.#settleFrom(left - drawn, speed);
  }

  /**
   * The scroller, its first child the track its slides stand in: its
   * listeners, its count as slides come and go, and its place held at the
   * slide in view as it resizes.
   */
  readonly scroller: Attachment<HTMLElement> = (node) => {
    const track = node.firstElementChild;
    if (!(track instanceof HTMLElement)) {
      return;
    }
    this.#scroller = node;
    this.#track = track;

    const counted = () => {
      this.count = track.childElementCount;
      if (this.at > this.count - 1) {
        this.at = Math.max(0, this.count - 1);
      }
    };
    // Read apart from the attachment's own run, which would otherwise run
    // again, and stop its settle, at every slide it lands on.
    untrack(counted);
    const slides = new MutationObserver(counted);
    slides.observe(track, { childList: true });

    let idle: ReturnType<typeof setTimeout> | undefined;
    const rested = () => {
      clearTimeout(idle);
      this.at = this.#nearest();
    };
    const scrolled = () => {
      if (!("onscrollend" in window)) {
        clearTimeout(idle);
        idle = setTimeout(rested, IDLE_MS);
      }
    };
    // The fingers on it, followed until the last lifts: a second one the
    // phone's deck reads holds the carousel still (design.css `data-pair`),
    // maybe part-way between two slides, and once the pair has lifted it
    // stands at the slide in view again, as the strip stands at its tab.
    const heard = { capture: true, passive: true };
    let fingers = false;
    let paired = false;
    const pairs = () => {
      paired ||= node.closest("[data-pair]") !== null;
    };
    const unfollow = () => {
      fingers = false;
      window.removeEventListener("touchmove", pairs, heard);
      window.removeEventListener("touchend", lifted, heard);
      window.removeEventListener("touchcancel", lifted, heard);
    };
    const lifted = (event: TouchEvent) => {
      if (event.touches.length > 0) {
        return;
      }
      unfollow();
      if (paired) {
        paired = false;
        node.scrollLeft = this.#placeOf(this.at);
      }
    };
    const touched = () => {
      // A finger landing on a settle in flight takes the slides from where
      // the scroller stands.
      this.#stopSettle();
      if (!fingers) {
        fingers = true;
        window.addEventListener("touchmove", pairs, heard);
        window.addEventListener("touchend", lifted, heard);
        window.addEventListener("touchcancel", lifted, heard);
      }
    };
    node.addEventListener("scroll", scrolled, { passive: true });
    node.addEventListener("scrollend", rested, { passive: true });
    node.addEventListener("touchstart", touched, { passive: true });

    // A new width can leave a snap scroller anywhere (Safari stands it at
    // its start): it stands at the slide in view again. A slide growing
    // taller as a reply streams in moves nothing.
    let width = 0;
    let widened = false;
    const sizes = frameObserver(
      () => {
        if (widened) {
          widened = false;
          this.#stopSettle();
          node.scrollLeft = this.#placeOf(this.at);
        }
      },
      {
        read: (entries) => {
          const size = entries.at(-1)?.contentBoxSize[0];
          if (size && size.inlineSize !== width) {
            widened = width > 0;
            width = size.inlineSize;
          }
        },
      }
    );
    sizes.observe(node);

    $effect(() => {
      if (fine.current) {
        return this.#mouseDrag(node, track);
      }
    });

    return () => {
      clearTimeout(idle);
      unfollow();
      this.#stopSettle();
      slides.disconnect();
      sizes.disconnect();
      node.removeEventListener("scroll", scrolled);
      node.removeEventListener("scrollend", rested);
      node.removeEventListener("touchstart", touched);
      this.#scroller = null;
      this.#track = null;
    };
  };

  /** Slide `index`'s scroll place: its offset from the first slide's. */
  #placeOf(index: number): number {
    const slides = this.#track?.children;
    const first = slides?.[0];
    const slide = slides?.[index];
    return first instanceof HTMLElement && slide instanceof HTMLElement
      ? slide.offsetLeft - first.offsetLeft
      : 0;
  }

  /** The slide whose place is nearest where the scroller stands. */
  #nearest(): number {
    const scroller = this.#scroller;
    const stride = this.#placeOf(1);
    if (!scroller || this.count < 2 || stride === 0) {
      return 0;
    }
    const at = Math.round(scroller.scrollLeft / stride);
    return Math.max(0, Math.min(this.count - 1, at));
  }

  /**
   * Where the slides are drawn, as the scroll place that would draw them
   * there, and how fast the track is moving, px/s: a settle in flight
   * moves them off the scroller's own place.
   */
  #drawn(): { drawn: number; speed: number } {
    const left = this.#scroller?.scrollLeft ?? 0;
    const settle = this.#settle;
    const time = settle?.run.currentTime;
    if (!settle || typeof time !== "number") {
      return { drawn: left, speed: 0 };
    }
    const { x, v } = sampleAt(settle.path, time / 1000);
    return { drawn: left - x, speed: v };
  }

  /** The track settles from `x` px off its place, moving at `speed` px/s. */
  #settleFrom(x: number, speed: number): void {
    const track = this.#track;
    if (!track || Math.abs(x) < 0.5 || !motionOk.current) {
      return;
    }
    const path = integrate(x, speed);
    const [run] = spring(
      path,
      [
        {
          el: track,
          frame: (at) => ({ transform: `translate3d(${at}px, 0, 0)` }),
        },
      ],
      { waits: speed === 0 }
    );
    if (!run) {
      return;
    }
    const settle = { run, path };
    this.#settle = settle;
    run.finished.then(
      () => {
        if (this.#settle === settle) {
          this.#stopSettle();
        }
      },
      () => {
        // Cancelled: a finger, a drag or a newer press took over.
      }
    );
  }

  #stopSettle(): void {
    this.#settle?.run.cancel();
    this.#settle = null;
    this.#track?.style.removeProperty("transform");
  }

  /**
   * A mouse's drag of the track: it follows the pointer, a part of the way
   * past either end, and once let go goes on to the neighbour it was taken
   * toward or back (`goesOn`), one slide at most. The click a drag ends in
   * is no press on what it ended over.
   */
  #mouseDrag(node: HTMLElement, track: HTMLElement): () => void {
    let press: {
      id: number;
      x: number;
      from: number;
      moved: boolean;
    } | null = null;
    const release = new Release();
    let drawn = 0;

    const down = (event: PointerEvent) => {
      if (
        event.pointerType !== "mouse" ||
        event.button !== 0 ||
        (event.target instanceof Element && event.target.closest(FIELD))
      ) {
        return;
      }
      press = {
        id: event.pointerId,
        x: event.clientX,
        from: this.#drawn().drawn,
        moved: false,
      };
      release.clear();
    };
    const move = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) {
        return;
      }
      // Let go outside the carousel before it dragged: no press is held.
      // The primary button is the lowest bit of `buttons`.
      if (event.buttons % 2 === 0) {
        press = null;
        return;
      }
      const dx = event.clientX - press.x;
      if (!press.moved) {
        if (Math.abs(dx) < DRAG_SLOP) {
          return;
        }
        press.moved = true;
        this.#stopSettle();
        node.setPointerCapture(press.id);
        node.toggleAttribute("data-dragging", true);
        // What its first pixels selected is the drag's, not the person's.
        getSelection()?.removeAllRanges();
      }
      const end = this.#placeOf(this.count - 1);
      const [low, high] = end < 0 ? [end, 0] : [0, end];
      const wanted = press.from - dx;
      const held = Math.max(low, Math.min(high, wanted));
      drawn = held + (wanted - held) * PAST_END;
      release.push(drawn, event.timeStamp);
      track.style.transform = `translate3d(${node.scrollLeft - drawn}px, 0, 0)`;
    };
    const up = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) {
        return;
      }
      const { moved } = press;
      press = null;
      if (!moved) {
        return;
      }
      node.removeAttribute("data-dragging");
      node.addEventListener("click", swallow, { capture: true, once: true });
      // The click comes in this same task, if at all: past it, none is owed.
      setTimeout(() => node.removeEventListener("click", swallow, true));
      const speed = release.velocity(event.timeStamp);
      const here = this.#placeOf(this.at);
      const stride = this.#placeOf(1) || 1;
      const off = (drawn - here) / stride;
      const way = Math.sign(off);
      const to = goesOn(Math.abs(off), way * (speed / Math.sign(stride)))
        ? this.at + way
        : this.at;
      this.at = Math.max(0, Math.min(this.count - 1, to));
      const left = this.#placeOf(this.at);
      node.scrollLeft = left;
      track.style.removeProperty("transform");
      this.#settleFrom(left - drawn, -speed * 1000);
    };
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    // A picture dragged out of a slide would take the mouse's drag.
    const noDrag = (event: DragEvent) => event.preventDefault();

    node.addEventListener("pointerdown", down);
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
    node.addEventListener("dragstart", noDrag);
    return () => {
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
      node.removeEventListener("dragstart", noDrag);
      node.removeEventListener("click", swallow, true);
    };
  }
}
