/** SvelteKit's module, which the dashboard's kit reads and this build stands in for (wxt.config.ts `alias`). */
declare module "$app/env" {
  export const browser: boolean;
  export const version: string;
}

/** A token sheet's names, which the dashboard's kit reads (dashboard vite/theme-names.ts serves them). */
declare module "*.css?names" {
  const names: import("@cawco/core/theme-names").ThemeNames;
  export default names;
}
