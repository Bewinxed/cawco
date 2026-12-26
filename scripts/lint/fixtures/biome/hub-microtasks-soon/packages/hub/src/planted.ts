// Planted: work deferred with no one to hear its throw, called and handed on.
declare const soon: (run: () => void) => void;
declare const work: () => void;
declare const defer: (by: (run: () => void) => void) => unknown;

queueMicrotask(work);
export const handed = defer(queueMicrotask);

// Left alone: the hub's own way.
soon(work);
