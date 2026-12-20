// A token sheet's names (`theme.css?names`): vite/theme-names.ts serves them.
declare module "*.css?names" {
  const names: import("@cawco/core/theme-names").ThemeNames;
  export default names;
}
