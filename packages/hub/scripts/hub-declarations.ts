/**
 * The hub's declarations as the type check writes them (`golar tsc -b`, under
 * `.tsbuild/`), for a script that asks what the hub's own code is typed as.
 * Eden's callers read the hub by these same files (the project references
 * that name packages/hub), and TypeScript's port to Go infers every handler's
 * answer once, in parallel, where a program over the hub's source infers them
 * again on one thread: 54 of the 90 CPU-seconds openapi.ts took (2026-12-26).
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type TypeScript from "typescript";

const HUB = resolve(import.meta.dir, "..");
const REPO = resolve(HUB, "../..");
const SOURCE = /\.ts$/u;

/** `tsc`'s exits when it wrote what it makes: with no error, and with one (its own `ExitStatus`). */
const WROTE: ReadonlySet<number | null> = new Set([0, 2]);

/**
 * The declarations of the hub and all it references, made where they are not
 * current. A type error stops nothing here, as they are written all the
 * same: a stored type just changed fails the proof this package's
 * `stored-shapes` is run to write again. The type check is what reports it.
 */
export const makeDeclarations = (): void => {
  const built = Bun.spawnSync(
    [join(REPO, "node_modules/.bin/golar"), "tsc", "-b", "packages/hub"],
    { cwd: REPO, env: process.env, stdout: "pipe", stderr: "pipe" }
  );
  if (!WROTE.has(built.exitCode)) {
    throw new Error(
      `the hub's declarations could not be made:\n${built.stdout}${built.stderr}`
    );
  }
};

/** The declaration file `source` (a workspace package's own `.ts`) is read by. */
export const declarationOf = (source: string): string =>
  join(REPO, ".tsbuild", relative(REPO, source)).replace(SOURCE, ".d.ts");

/** The projects a program that imports the hub's source references, so that it reads their declarations. */
export const hubReferences = (
  config: Pick<TypeScript.ParsedCommandLine, "projectReferences">
): { path: string }[] => [{ path: HUB }, ...(config.projectReferences ?? [])];

/** An import of an installed package: no path, no `#name` of its own package, no workspace package. */
const INSTALLED = /^(?!\.|\/|#|@cawco\/)/u;

/**
 * A compiler host that hands a program each source file of the hub's and of
 * what it references as its declaration, under the source's own name: every
 * declared type is there word for word, and the bodies, most of the text, are
 * not parsed. Of the installed packages the program's own files import, it
 * finds those `packages` names alone: a type of any other has no declaration,
 * and the caller refuses one it meets. The hub and the agent import some
 * 60 MB of declarations no type of theirs asks for (Octokit's, Effect's).
 */
export const declaredHost = (
  compiler: typeof TypeScript,
  options: TypeScript.CompilerOptions,
  config: TypeScript.ParsedCommandLine,
  packages: readonly string[]
): TypeScript.CompilerHost => {
  const host = compiler.createCompilerHost(options);
  const folders = hubReferences(config).map(
    ({ path }) => `${resolve(HUB, path)}/`
  );
  const resolutions = compiler.createModuleResolutionCache(
    REPO,
    (name) => name,
    options
  );
  const isOurs = (file: string): boolean => !file.includes("/node_modules/");
  return {
    ...host,
    getSourceFile: (fileName, version, ...rest) => {
      const declaration =
        SOURCE.test(fileName) &&
        isOurs(fileName) &&
        folders.some((folder) => fileName.startsWith(folder))
          ? declarationOf(fileName)
          : undefined;
      return declaration && existsSync(declaration)
        ? compiler.createSourceFile(
            fileName,
            readFileSync(declaration, "utf8"),
            version
          )
        : host.getSourceFile(fileName, version, ...rest);
    },
    resolveModuleNameLiterals: (literals, file, redirected, compilerOptions) =>
      literals.map(({ text }) =>
        isOurs(file) &&
        INSTALLED.test(text) &&
        !packages.some((name) => text === name || text.startsWith(`${name}/`))
          ? { resolvedModule: undefined }
          : compiler.resolveModuleName(
              text,
              file,
              compilerOptions,
              host,
              resolutions,
              redirected
            )
      ),
  };
};
