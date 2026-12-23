declare const heard: () => void;
// Allowed: the watch's own file.
export const own = new MutationObserver(heard);
