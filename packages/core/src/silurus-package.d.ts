/**
 * Silurus's package.json, which core file-viewer.ts reads its version off
 * to name the folder its published files are served from. Its `exports`
 * map names no `./package.json`, so TypeScript finds no declaration of it;
 * Bun reads the file all the same.
 */
declare module "@silurus/ooxml/package.json" {
  const silurusPackage: { readonly version: string };
  export default silurusPackage;
}
