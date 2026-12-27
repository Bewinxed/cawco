/** What Tune tells a project's files apart by, by their names: one list of each, for the page and for the stage host. */

/** A stylesheet the project's PostCSS reads as it is written, under any of the names Vite takes for one (`.pcss`, `.postcss`). */
export const STYLESHEET = /\.(?:css|pcss|postcss)$/u;
/** One of them whose classes the bundler names anew (a CSS Module). */
export const STYLE_MODULE = /\.module\.(?:css|pcss|postcss)$/u;
/** A component file, which holds style blocks of its own. */
export const COMPONENT_FILE = /\.(?:svelte|vue|astro)$/u;
