/**
 * Where each group along the workspace's top edge stands across it, as the
 * grid lays the tree out: each a share of the workspace's width plus whole
 * pixels, so a stylesheet can place a box over it before anything has been
 * measured (Shell's bar columns, from the server's HTML on).
 *
 * The grid (paneforge) gives a split's groups the split's width less its
 * dividers, each group its size's part of that (`flex: <size> 1 0px`), and
 * stands a divider of `DIVIDER_PX` between each two.
 */
import type { PaneNode } from "./tree";

/** A length as `share` of the workspace's width plus `px` pixels. */
export interface Span {
  readonly px: number;
  readonly share: number;
}

/** The divider the grid stands between two groups (resizable-handle `w-px`). */
const DIVIDER_PX = 1;

const plus = (a: Span, b: Span): Span => ({
  share: a.share + b.share,
  px: a.px + b.px,
});
const times = (a: Span, k: number): Span => ({
  share: a.share * k,
  px: a.px * k,
});

/** Each top group's start and end across the workspace, by its id. */
export function topSpans(
  root: PaneNode
): Map<string, { from: Span; to: Span }> {
  const spans = new Map<string, { from: Span; to: Span }>();
  const walk = (node: PaneNode, from: Span, to: Span) => {
    if (node.t === "l") {
      spans.set(node.id, { from, to });
      return;
    }
    if (node.dir === "v") {
      const [first] = node.kids;
      if (first) {
        walk(first, from, to);
      }
      return;
    }
    const total = node.sizes.reduce((sum, size) => sum + size, 0) || 1;
    const room = plus(plus(to, times(from, -1)), {
      share: 0,
      px: -DIVIDER_PX * (node.kids.length - 1),
    });
    let at = from;
    node.kids.forEach((kid, i) => {
      const width = times(room, (node.sizes[i] ?? 0) / total);
      const end = plus(at, width);
      walk(kid, at, end);
      at = plus(end, { share: 0, px: DIVIDER_PX });
    });
  };
  walk(root, { share: 0, px: 0 }, { share: 1, px: 0 });
  return spans;
}

/** A span as CSS, the workspace's width being `width` (a CSS length). */
export const spanCss = ({ share, px }: Span, width: string): string =>
  `calc(${share.toFixed(6)} * (${width}) + ${px.toFixed(3)}px)`;
