declare const win: Window & typeof globalThis;
declare const heard: () => void;
declare const viewOf: (of: Node) => Window & typeof globalThis;
declare class MutationWatch {
  constructor(heard: () => void);
}
// Planted: the page's own observer, and two the frame's window makes with the page's callback.
const own = new MutationObserver(heard);
const framed = new win.MutationObserver(heard);
const wrapped = new (viewOf(document).MutationObserver)(heard);
// Allowed: each document's own, through its window.
const watch = new MutationWatch(heard);

export { framed, own, watch, wrapped };
