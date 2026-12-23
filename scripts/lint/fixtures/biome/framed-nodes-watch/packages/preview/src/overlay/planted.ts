declare const heard: () => void;
// Planted: the overlay's own observer.
export const own = new MutationObserver(heard);
