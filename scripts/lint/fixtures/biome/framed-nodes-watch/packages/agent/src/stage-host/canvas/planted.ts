declare const win: Window & typeof globalThis;
declare const heard: () => void;
declare class MutationWatch {
  constructor(heard: () => void);
}
// Planted: the page's own observer, and one the frame's window makes with the page's callback.
const own = new MutationObserver(heard);
const framed = new win.MutationObserver(heard);
// Allowed: each document's own, through its window.
const watch = new MutationWatch(heard);

export { framed, own, watch };
