/**
 * Planted deferred loads (house/no-deferred-load), each where expected.txt
 * says, beside the forms the rule lets stand: an import in a type, and an
 * eager glob.
 */
declare global {
  interface ImportMeta {
    glob: (pattern: string, options?: { eager?: boolean }) => unknown;
  }
}
export type Render = typeof import("svelte/server").render;
export const later = () => import("./planted");
export const pieces = import.meta.glob("./*.svelte");
export const drawn = import.meta.glob("./*.svelte", { eager: true });
