/**
 * What a page inside another page's frame answers of its elements: the one
 * under a point, where an anchor stands now, the picture of a box. The page
 * holding it asks once the person comments over it, or once a pin stands in
 * it (embeds.ts `startEmbeds`, the asking side).
 */

import type { AnchorFound, PageAnchor } from "@cawco/core/comments/anchor";
import { observersOf } from "@cawco/core/realm";
import { AT, FIND, FOUND, PICTURE, PICTURED, TARGET } from "./embedded";
import {
  type Box,
  keyOf,
  type Remote,
  type RemoteTarget,
  stable,
} from "./embeds";

/** The most anchors an embed keeps watching for the page. Our call: every pin a page may hold, and a hover's chain. */
const WATCHED_MOST = 256;

/** What the embed's overlay reads for its parent (reading.ts). */
export interface AnswersDeps {
  /** The element a press at the viewport's `x`, `y` names (reading.ts `contentAt`). */
  at: (x: number, y: number) => Element | null;
  /** What a press on `el` may stand on, `el` first, the page's root last (reading.ts `chainOf`). */
  chain: (el: Element) => Element[];
  /** Whether a record of the page's may change what it draws, or where (own-nodes.ts `changesPage`). */
  changes: (record: MutationRecord) => boolean;
  locate: (anchor: PageAnchor) => AnchorFound<Element> | null;
  /** The content nearest the viewport's `x`, `y`, however far, for a mark that must move with what it covers (reading.ts `nearestContent`). */
  near: (x: number, y: number) => Element | null;
  /**
   * The embed's picture of `box`, its viewport's px, as a mark's picture is
   * drawn (picture.ts `cropPicture`); `failed` hears what of it was not drawn.
   */
  picture: (
    box: Box,
    failed: (message: string) => void
  ) => Promise<string | null>;
  read: (el: Element) => Remote;
}

/**
 * Answers each ask of the page holding this one (embedded.ts
 * `greetEmbedder`, which hears that page alone), and tells it again, once
 * per frame at most, each anchor it was asked of whose answer moved since;
 * always on the origin it asked from.
 */
export function answerAsks(deps: AnswersDeps): (event: MessageEvent) => void {
  /** The origin the parent asked from: where every answer and every move goes. */
  let asker: string | null = null;
  const watched = new Map<string, { anchor: PageAnchor; said: string }>();
  const isRoot = (el: Element) =>
    el === el.ownerDocument.body || el === el.ownerDocument.documentElement;
  const target = (
    el: Element,
    by?: AnchorFound<Element>["by"]
  ): RemoteTarget => ({
    ...deps.read(el),
    ...(by ? { by } : {}),
    chain: deps
      .chain(el)
      .slice(1)
      .filter((one) => !isRoot(one))
      .map(deps.read),
  });
  const watch = (key: string, anchor: PageAnchor, said: string) => {
    watched.delete(key);
    watched.set(key, { anchor, said });
    if (watched.size > WATCHED_MOST) {
      const [oldest] = watched.keys();
      if (oldest !== undefined) {
        watched.delete(oldest);
      }
    }
  };
  const lookUp = (anchor: PageAnchor): RemoteTarget | null => {
    const found = deps.locate(anchor);
    return found && !isRoot(found.el) ? target(found.el, found.by) : null;
  };
  const say = (message: object) => {
    if (asker) {
      window.parent.postMessage(message, asker);
    }
  };
  /** The parent asked from `origin`: answers go there, and from its first ask on, what moves here is watched. */
  const askedFrom = (origin: string) => {
    if (asker === null) {
      watchMoves();
    }
    asker = origin;
  };

  /** The element at the embed's `x`, `y`, with what holds it, watched from now on; null for its page as a whole or nothing. */
  const answerAt = (
    x: number,
    y: number,
    near: boolean
  ): RemoteTarget | null => {
    const read = near ? deps.near : deps.at;
    const el = Number.isFinite(x) && Number.isFinite(y) ? read(x, y) : null;
    const answer = el && !isRoot(el) ? target(el) : null;
    if (answer) {
      watch(keyOf(answer.anchor), answer.anchor, stable(answer));
      for (const one of answer.chain) {
        watch(keyOf(one.anchor), one.anchor, "");
      }
    }
    return answer;
  };
  /** Where each anchor asked of stands now, by its key, each watched from now on. */
  const answerFind = (
    anchors: unknown
  ): Record<string, RemoteTarget | null> => {
    const asked =
      anchors && typeof anchors === "object"
        ? Object.entries(anchors as Record<string, PageAnchor>)
        : [];
    const found: Record<string, RemoteTarget | null> = {};
    for (const [key, anchor] of asked.slice(0, WATCHED_MOST)) {
      if (typeof anchor?.selector === "string") {
        const now = lookUp(anchor);
        found[key] = now;
        watch(key, anchor, stable(now));
      }
    }
    return found;
  };

  /** The picture the parent asked as `seq` of `box`, answered with what failed in drawing it. */
  const drawFor = async (seq: unknown, box: unknown) => {
    const asked = box as Partial<Box> | null;
    const sides = [asked?.x, asked?.y, asked?.w, asked?.h];
    if (!sides.every((n) => typeof n === "number" && Number.isFinite(n))) {
      say({ type: PICTURED, seq, png: null, errors: ["No box to draw."] });
      return;
    }
    const errors: string[] = [];
    const png = await deps
      .picture(asked as Box, (message) => errors.push(message))
      .catch((error: unknown) => {
        errors.push(error instanceof Error ? error.message : String(error));
        return null;
      });
    say({ type: PICTURED, seq, png, errors });
  };

  const answer = (event: MessageEvent) => {
    const said = event.data as {
      anchors?: unknown;
      box?: unknown;
      seq?: unknown;
      type?: unknown;
      near?: unknown;
      x?: unknown;
      y?: unknown;
    } | null;
    if (said?.type === PICTURE) {
      askedFrom(event.origin);
      drawFor(said.seq, said.box);
    } else if (said?.type === AT) {
      askedFrom(event.origin);
      const named = answerAt(
        Number(said.x),
        Number(said.y),
        said.near === true
      );
      say({ type: TARGET, seq: said.seq, target: named });
    } else if (said?.type === FIND) {
      askedFrom(event.origin);
      say({ type: FOUND, found: answerFind(said.anchors) });
    }
  };

  /** What it answered, read again: each answer that moved told once more. */
  let telling = 0;
  const moved = () => {
    if (!asker || telling || watched.size === 0) {
      return;
    }
    telling = requestAnimationFrame(() => {
      telling = 0;
      const found: Record<string, RemoteTarget | null> = {};
      let any = false;
      for (const [key, held] of watched) {
        const now = lookUp(held.anchor);
        const said = stable(now);
        if (said !== held.said) {
          held.said = said;
          found[key] = now;
          any = true;
        }
      }
      if (any) {
        say({ type: FOUND, found });
      }
    });
  };
  /** Everything that may move an element: watched only once a parent asks, so a page nothing frames pays for none of it. */
  function watchMoves() {
    addEventListener("scroll", moved, { capture: true, passive: true });
    addEventListener("resize", moved);
    addEventListener("transitionend", moved, { capture: true });
    addEventListener("animationend", moved, { capture: true });
    document.fonts?.addEventListener("loadingdone", moved);
    new (observersOf(window).ResizeObserver)(moved).observe(
      document.documentElement
    );
    new (observersOf(window).MutationObserver)((records) => {
      if (records.some(deps.changes)) {
        moved();
      }
    }).observe(document, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  }
  return answer;
}
