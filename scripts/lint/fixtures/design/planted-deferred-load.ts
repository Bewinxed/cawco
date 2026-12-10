/**
 * Planted deferred loads (house/no-deferred-load), each where expected.txt
 * says, beside the forms the rule lets stand: an import in a type, an eager
 * glob, and a worker inlined in the page.
 */
import Fetched from "./ticker.ts?worker";
import Inline from "./ticker.ts?worker&inline";

declare global {
  interface ImportMeta {
    glob: (pattern: string, options?: { eager?: boolean }) => unknown;
  }
}
export const workers = [Fetched, Inline];
export type Render = typeof import("svelte/server").render;
export const later = () => import("./planted");
export const pieces = import.meta.glob("./*.svelte");
export const drawn = import.meta.glob("./*.svelte", { eager: true });
export const clock = () => new Worker(new URL("./ticker.ts", import.meta.url));
