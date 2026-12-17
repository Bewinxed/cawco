/** css-tree's prebuilt module, its definitions data inlined: the stage host is bundled into one file, where `css-tree`'s own entry can't read its data files beside it. */
declare module "css-tree/dist/csstree.esm" {
  export type { CssNode, SyntaxMatchNode } from "css-tree";
  export { generate, lexer, parse, walk } from "css-tree";
}
