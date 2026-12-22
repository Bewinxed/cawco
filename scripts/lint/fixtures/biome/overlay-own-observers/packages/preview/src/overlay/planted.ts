// Planted: the window's classes as they stand, then a frame's, then the kept ones, left alone.
declare const observersOf: (view: Window) => Window & typeof globalThis;

const heard = () => undefined;
export const sizes = new ResizeObserver(heard);
export const moves = new MutationObserver(heard);
export const seen = (view: Window & typeof globalThis) =>
  new view.IntersectionObserver(heard);
export const theirs = (doc: Document) =>
  new (doc.defaultView as Window & typeof globalThis).MutationObserver(heard);
export const kept = new (observersOf(window).ResizeObserver)(heard);
export const keptThere = (view: Window) =>
  new (observersOf(view).IntersectionObserver)(heard);
