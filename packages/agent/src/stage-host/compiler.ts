/**
 * The TypeScript the props' readers run on (docgen.ts): the compiler with
 * its JavaScript API, `createProgram` and the checker, which svelte2tsx,
 * vue-component-meta and react-docgen-typescript are written against.
 *
 * It is the project's own where that has the API. TypeScript 7 is a native
 * program whose `typescript` exports its version alone, and a project may
 * have none: there it is TypeScript 6, CawCo's, which stands beside the host
 * with its library's types (build.ts `compilerFiles`). Every bundled tool's
 * own `typescript` is this one too (build.ts `oneCompiler`), so a type read
 * by one is read by the compiler that made it.
 */
import { createRequire } from "node:module";
import { join } from "node:path";
import type TS from "typescript";

export type Ts = typeof TS;

/** The name CawCo's TypeScript stands under beside the host: no name of the project's, whose own `typescript` stays what everything else finds. */
export const COMPILER = "cawco-typescript";

/** The project's TypeScript, from the toolchain root up as Node resolves it, where it has the compiler's API; undefined where it has none. */
const projectCompiler = (): Ts | undefined => {
  const project = createRequire(join(process.cwd(), "package.json"));
  let ts: Partial<Ts>;
  try {
    ts = project("typescript");
  } catch {
    // None installed.
    return;
  }
  return typeof ts.createProgram === "function" ? (ts as Ts) : undefined;
};

let found: Ts | undefined;

/** The compiler the readers run on, loaded as the first of them asks: 9 MB of it. */
export const compiler = (): Ts => {
  found ??=
    projectCompiler() ?? (createRequire(import.meta.url)(COMPILER) as Ts);
  return found;
};
