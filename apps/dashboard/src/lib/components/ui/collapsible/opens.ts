/**
 * A fold just put in the page (design.css `fold`, `folds-away`) opens from
 * nothing: it is styled shut once (`data-shut`), `ready` says what must be
 * known by then, and let go. Never by `@starting-style`: Firefox (162)
 * draws a grid's track open for one frame before it starts there.
 */
export function opensFromNothing(node: HTMLElement, ready?: () => void): void {
  node.dataset.shut = "";
  ready?.();
  // Asked for, its style is taken: what it sets out from.
  getComputedStyle(node).getPropertyValue("opacity");
  delete node.dataset.shut;
}
