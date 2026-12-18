// Planted: each shape no-recommended-text refuses, then the ones it leaves alone.
declare const label: string;
declare const option: { label: string; recommended?: boolean };

export const marked = /\s*\(recommended\)\s*$/iu.test(label);
export const built = new RegExp("\\(Recommended\\)$", "iu").test(label);
export const ends = label.endsWith("(Recommended)");
export const name = label.replace(" (recommended)", "");
export const tag = /recommended/iu.test(label);
export const says = label.toLowerCase().includes("recommended");

export const flagged = option.recommended === true;
export const written = `${option.label} (recommended)`;
