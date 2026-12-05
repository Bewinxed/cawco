/**
 * A long list in a scroller of its own that draws only the rows near what
 * its reader sees: its first rows, enough to fill its box and a box more
 * below, and as many again each time a scroll brings the last row drawn
 * within a box of the bottom edge (`mark`, after that row). Rows nobody
 * scrolls to are never built, and each stands before it scrolls into view.
 * The rail's lists do the same (rail-build `DeskScreen`).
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

  /**
   * On a mark after the last row drawn, inside the scroller: in reach of its
   * bottom edge (its own height below it), the list draws more.
   */
  mark: Attachment<HTMLElement> = (mark) => {
    const scroller = mark.parentElement;
    let watching = true;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) {
          return;
        }
        this.#grown = { key: this.#key(), count: this.#count + this.#first };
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
    near.observe(mark);
    return () => {
      watching = false;
      near.disconnect();
    };
  };
}
