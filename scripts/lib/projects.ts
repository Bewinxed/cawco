/**
 * The repository's TypeScript projects as the type check reads them: its
 * tracked `tsconfig*.json` files, each holding the files `tsc` reads through
 * its `include`, `exclude` and `files`, `extends` followed.
 */
import { join, relative } from "node:path";
import ts from "typescript";
import { ROOT, repoFiles } from "./repo-files";

/** Configs projects extend, which check nothing themselves. */
const SHARED = [
  "tsconfig.base.json",
  "tsconfig.paths.json",
  "tsconfig.browser.json",
];
/** The solution the type check builds: every project, and no file of its own. */
export const SOLUTION = "tsconfig.json";

/** Every project, by its config's path from the root. */
export const projects = (): string[] =>
  repoFiles(["tsconfig*.json", "**/tsconfig*.json"]).filter(
    (path) =>
      path !== SOLUTION && !SHARED.some((config) => path.endsWith(config))
  );

/** `.svelte` files as Golar's Svelte plugin (golar.config.ts) adds them to a project's files. */
const SVELTE: ts.FileExtensionInfo = {
  extension: ".svelte",
  isMixedContent: true,
  scriptKind: ts.ScriptKind.Deferred,
};

/** `project`'s config as TypeScript reads it. */
export const configOf = (
  project: string,
  root = ROOT
): ts.ParsedCommandLine => {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(root, project),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          `${project}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`
        );
      },
    },
    undefined,
    undefined,
    [SVELTE]
  );
  if (!parsed) {
    throw new Error(`${project} did not parse`);
  }
  return parsed;
};

/** Each file of a project, and the projects that hold it. */
export const projectsByFile = (
  among: readonly string[]
): Map<string, string[]> => {
  const owners = new Map<string, string[]>();
  for (const project of among) {
    for (const file of configOf(project).fileNames) {
      const path = relative(ROOT, file);
      owners.set(path, [...(owners.get(path) ?? []), project]);
    }
  }
  return owners;
};
