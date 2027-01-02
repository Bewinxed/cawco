/**
 * Where a browser has no `scrollend` (Safari before 26.2), a scroll has
 * come to rest once none has come for this long, ms.
 */
const IDLE_MS = 120;

/**
 * Calls `rest` each time `node`'s scroll comes to rest: at its `scrollend`,
 * or, where the browser has none, once no scroll has come for
 * {@link IDLE_MS}. Answers what stops listening.
 */
export function onScrollRest(node: HTMLElement, rest: () => void): () => void {
  if ("onscrollend" in window) {
    node.addEventListener("scrollend", rest, { passive: true });
    return () => node.removeEventListener("scrollend", rest);
  }
  let idle: ReturnType<typeof setTimeout> | undefined;
  const scrolled = () => {
    clearTimeout(idle);
    idle = setTimeout(rest, IDLE_MS);
  };
  node.addEventListener("scroll", scrolled, { passive: true });
  return () => {
    clearTimeout(idle);
    node.removeEventListener("scroll", scrolled);
  };
}
