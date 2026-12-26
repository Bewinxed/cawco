// Left alone: the hub's own way itself.
export const soon = (run: () => void): void => {
  queueMicrotask(run);
};
