/**
 * `node` moved to the end of `to` as it stands: by `moveBefore`, the DOM's
 * atomic move, which keeps what a removal resets (a frame's loaded page,
 * focus, a running animation, a scroll position), where the browser has it
 * and both stand in the document; else appended, which loads its frames
 * again. A conversation's pane between its slots as the screen crosses a
 * layout's line (workspace/dock.svelte.ts), the surface beside it between
 * the split and the sheet (side/SideSplit.svelte): moved, each kept every
 * stage page in it, where appended each loaded the page and every module of
 * its component again (the owner's trace, 2026-12-06).
 */
export function moveInto(to: Element | ShadowRoot, node: Element): void {
  if (
    typeof to.moveBefore === "function" &&
    to.isConnected &&
    node.isConnected &&
    to.ownerDocument === node.ownerDocument
  ) {
    to.moveBefore(node, null);
    return;
  }
  to.append(node);
}
