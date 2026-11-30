/**
 * The name of the context an icon reads its cut from (cut.ts), registered
 * with `Symbol.for`: one key whatever module instance reads it. The dev
 * server pre-bundles this package's icons into a module of their own
 * (the dashboard's vite.config.ts `optimizeDeps.include`) while the kit's
 * components are served as source, so a key held in a module's own
 * `Symbol()` would be two keys there; and each Solar icon's component
 * (compiler.ts) is made with no module to import it from.
 */
export const ICON_CUT_KEY_NAME = "cawco.icon-cut";
