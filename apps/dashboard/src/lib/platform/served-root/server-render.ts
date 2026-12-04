/**
 * Svelte's server renderer, on the server alone: `import.meta.env.SSR` is
 * false in the browser's build, so the import is dropped from it.
 */
export const serverRender = import.meta.env.SSR
  ? (await import("svelte/server")).render
  : null;
