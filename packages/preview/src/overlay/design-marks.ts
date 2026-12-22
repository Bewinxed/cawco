/**
 * The marks made on a design folder before the page they stand on was kept
 * (made-view.ts `designSheet`): its directions take turns in one frame, so
 * a mark not found on the page in front may stand on another. Such a mark
 * is looked for in the other pages, each read from its file, and remembered
 * where this view found it as each page was in front. Until every page has
 * been in front it is never said to be gone: a page its own script draws
 * holds nothing in its file.
 */
import type { PageAnchor } from "@cawco/core/comments/anchor";
import type { MadeAway } from "@cawco/core/comments/made-view";
import {
  type DesignPage,
  designPageOf,
  designPages,
  drawnHere,
  pageAddress,
  storyAway,
} from "./made-view";
import { documentOf, foundKey, holdsIn, locate } from "./reading";

/** What each page in front said of a mark: the file it was found on, and those it was not. */
interface Looked {
  on: string | null;
  without: Set<string>;
}

/** The marks of a design's pages by where they stand; `read` as another page's file arrives. */
export const startDesignMarks = (read: () => void) => {
  const looked = new Map<string, Looked>();
  /** Each other page as its file holds it, read once for each page that comes in front; null while it is read, or where it can't be. */
  const files = new WeakMap<Document, Map<string, Document | null>>();

  const fileOf = (front: Document, file: string): Document | null => {
    const kept = files.get(front) ?? new Map<string, Document | null>();
    files.set(front, kept);
    const held = kept.get(file);
    if (held !== undefined) {
      return held;
    }
    kept.set(file, null);
    readPage(file).then((page) => {
      if (page) {
        kept.set(file, page);
        read();
      }
    });
    return null;
  };

  /**
   * Where the mark on `anchor` stands when it isn't on the page in front:
   * the page that holds it, or `unknown` while one that may hasn't been
   * looked at. Null when this page holds it, when no page does, and for
   * any mark but one of a design's pages with its own not kept.
   */
  const elsewhere = (anchor: PageAnchor): DesignPage | "unknown" | null => {
    const doc =
      anchor.sheet || anchor.frames?.length !== 1 ? null : documentOf(anchor);
    const front = doc && designPageOf(doc);
    const others = front
      ? designPages().filter(({ file }) => file !== front.file)
      : [];
    if (!(doc && front && others.length > 0)) {
      return null;
    }
    const key = foundKey(anchor);
    const said = looked.get(key) ?? { on: null, without: new Set() };
    looked.set(key, said);
    const found = locate(anchor);
    if (found && drawnHere(found.el)) {
      said.on = front.file;
      said.without.delete(front.file);
      return null;
    }
    said.without.add(front.file);
    if (said.on === front.file) {
      said.on = null;
    }
    const holder =
      others.find(({ file }) => file === said.on) ??
      others.find(({ file }) => {
        const page = fileOf(doc, file);
        return page !== null && holdsIn(anchor, page);
      });
    return (
      holder ??
      (others.every(({ file }) => said.without.has(file)) ? null : "unknown")
    );
  };

  return {
    /** The page a mark not on this one stands on, as a mark of another state is said ({@link MadeAway}). */
    away: (anchor: PageAnchor): MadeAway | null => {
      const on = elsewhere(anchor);
      return on === null || on === "unknown" ? null : storyAway(on);
    },
    /** Whether a mark not on this page may stand on one not looked at yet. */
    unknown: (anchor: PageAnchor): boolean => elsewhere(anchor) === "unknown",
  };
};

/** The design's page `file` as its file holds it, its scripts not run; null where it can't be read. */
const readPage = async (file: string): Promise<Document | null> => {
  const [answer] = await Promise.allSettled([
    fetch(pageAddress(file)).then((got) => (got.ok ? got.text() : null)),
  ]);
  return answer.status === "fulfilled" && answer.value !== null
    ? new DOMParser().parseFromString(answer.value, "text/html")
    : null;
};
