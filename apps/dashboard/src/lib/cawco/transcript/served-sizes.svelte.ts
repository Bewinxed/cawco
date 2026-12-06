/**
 * THE LIST STARTS AT THE SIZES THE SERVER'S ROWS STAND AT.
 *
 * A cold load's list is built under the server's first screen (Transcript
 * `servedRows`), a row a task (MountedRows `admitStep`), and drawn in its
 * place once it stands where those rows do (ListLanding `standsAsServed`).
 * Made at virtua's estimate (`ROW_ESTIMATE`, 21px a row), its tail stood
 * hundreds of pixels short of where it ended: the landing wrote the scroll
 * at the estimate, again a frame later, and the pin wrote it again on every
 * row built, as each grew from its box to its height, and virtua corrected
 * it three times more (15 scroll events on a load nobody touched, each
 * running virtua's scroll listener with a style and a layout forced: 40.6ms
 * of a 46.2ms load task on a real desk).
 *
 * The server's rows in view are the list's tail rows, drawn in the list's
 * columns: their heights are the list's. So each one's height is read in
 * the first delivery that lays them out (`frameObserver`, nothing forced),
 * the list is made with virtua's sizes for those rows already its
 * (`cache`), and each row not built yet stands as a box at that height
 * (Transcript's unbuilt box): the landing writes the tail once, where it
 * stays, and a row built in its box resizes nothing.
 *
 * A row the server's first screen skips (`content-visibility: auto`, above
 * the view) stands at its intrinsic estimate, not its height: it is left
 * to virtua's estimate.
 */
import type { Attachment } from "svelte/attachments";
import type { CacheSnapshot } from "virtua";
import { frameObserver } from "#lib/platform/frame-observer.js";
import type { Row } from "./rows";

/** The height a skipped served row stands at (ServedRows `intrinsic-auto-24`), px: not a row's own. */
const SKIPPED_HEIGHT = 24;

export class ServedSizes {
  /** Each row the server drew in view, by key: the height it stands at, px. */
  sizes = $state.raw<ReadonlyMap<string, number>>(new Map());

  /** The list may be made: the served rows' heights are in, or there were none to wait for. */
  ready = $state(false);

  /** virtua's sizes to start the list at: the served rows' heights at their indexes. */
  cache: CacheSnapshot | undefined;

  readonly #rows: () => Row[];

  readonly #estimate: number;

  /**
   * `waits`: the transcript stands in for its tail with the server's first
   * screen; with none, the list is made at once.
   */
  constructor(waits: boolean, rows: () => Row[], estimate: number) {
    this.ready = !waits;
    this.#rows = rows;
    this.#estimate = estimate;
  }

  /** On the server's first screen: its rows' heights, read in the delivery that lays them out. */
  readonly read: Attachment<HTMLElement> = (screen) => {
    if (this.ready) {
      return;
    }
    const served = screen.querySelectorAll<HTMLElement>("[data-served-row]");
    if (served.length === 0) {
      this.ready = true;
      return;
    }
    const observer = frameObserver(null, {
      first: (entries) => {
        const sizes = new Map<string, number>();
        for (const entry of entries) {
          const key =
            entry.target instanceof HTMLElement
              ? entry.target.dataset.servedRow
              : undefined;
          const height = entry.borderBoxSize[0]?.blockSize ?? 0;
          if (key !== undefined && height > 0 && height !== SKIPPED_HEIGHT) {
            sizes.set(key, height);
          }
        }
        observer.disconnect();
        return () => {
          this.sizes = sizes;
          const rows = this.#rows();
          this.cache = sizes.size
            ? [rows.map((row) => sizes.get(row.key) ?? -1), this.#estimate]
            : undefined;
          this.ready = true;
        };
      },
    });
    for (const row of served) {
      observer.observe(row);
    }
    return () => observer.disconnect();
  };
}
