// Left alone: outside the hub.
declare const work: () => void;

export const later = (): void => queueMicrotask(work);
