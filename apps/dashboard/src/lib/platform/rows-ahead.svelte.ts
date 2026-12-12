/**
 * A long list in a scroller of its own that draws only the rows its reader
 * sees: its first rows, enough to fill its box, and the rest as the list is
 * scrolled. The list's first scroll draws the next rows in its own event,
 * before the frame that shows it, so a scroll never stops at an end the
 * list does not have; from then on rows are drawn a box ahead of the
 * scroll, as many again each time the last row drawn comes within a box of
 * the bottom edge (`mark`, after that row). Rows nobody scrolls to are
 * never built, and none is built while the list's surface comes in: a mark
 * in reach as the list opened drew its rows in the frames New Session slid
 * in on. The rail's lists do the same (rail-build `DeskScreen`).
 *
 * The count starts over whenever the list is another (`key`: another
 * harness's models, another search).
 */
import type { Attachment } from "svelte/attachments";

export class RowsAhead {
  readonly #first: number;
  readonly #key: () => unknown;
  /** The rows drawn for the list `key` named when they were asked for. */
  #grown = $state<{ key: unknown; count: number } | null>(null);

  /** `first`: the rows drawn first, and added each time; `key`: which list it is. */
  constructor(first: number, key: () => unknown) {
    this.#first = first;
    this.#key = key;
  }

  /** How many rows the list draws now. */
  get #count(): number {
    const grown = this.#grown;
    return grown && grown.key === this.#key() ? grown.count : this.#first;
  }

  /** Of the list's rows, those it draws now. */
  of<T>(rows: readonly T[]): readonly T[] {
    const count = this.#count;
    return rows.length > count ? rows.slice(0, count) : rows;
  }

  /** Whether rows of the list are still to be drawn. */
  cut(rows: readonly unknown[]): boolean {
    return rows.length > this.#count;
  }

  /** The list draws as many rows again. */
  #grow(): void {
    this.#grown = { key: this.#key(), count: this.#count + this.#first };
  }

  /**
   * On a mark after the last row drawn, inside the scroller: the scroller's
   * first scroll draws more, and from then on the mark in reach of the
   * bottom edge (its own height below it) does.
   */
  mark: Attachment<HTMLElement> = (mark) => {
    const scroller = mark.parentElement;
    let watching = true;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) {
          return;
        }
        this.#grow();
        // Still in reach once those are drawn (a fast scroll): asked again.
        near.unobserve(mark);
        requestAnimationFrame(() => {
          if (watching) {
            near.observe(mark);
          }
        });
      },
      { root: scroller, rootMargin: "0px 0px 100% 0px" }
    );
    const scrolled = () => {
      this.#grow();
      near.observe(mark);
    };
    scroller?.addEventListener("scroll", scrolled, {
      once: true,
      passive: true,
    });
    return () => {
      watching = false;
      scroller?.removeEventListener("scroll", scrolled);
      near.disconnect();
    };
  };
}
