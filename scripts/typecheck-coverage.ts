/**
 * `bun run typecheck:coverage`: every TypeScript and Svelte file of the
 * repository, its mock files among them, belongs to exactly one project
 * that `bun run check` checks. A file no project includes is never
 * type-checked; a file two projects include is checked under two sets of
 * settings, and passing one says nothing of the other. And the root
 * tsconfig.json, which the type check builds, references every one of those
 * projects: `golar tsc -b` says nothing of a project it is not led to.
 *
 * The projects are the repository's tracked `tsconfig*.json` files, each
 * read as `tsc` reads it (its `include`, `exclude` and `files`, through
 * `extends`). `tsconfig.base.json` is the shared settings every project
 * extends and includes nothing of its own, and `tsconfig.paths.json` the
 * `paths` every project extends. The dashboard's project extends
 * SvelteKit's generated config, so `svelte-kit sync` runs before this (the
 * runner, scripts/check.ts, runs it first).
 */
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { repoFiles } from "./lib/repo-files";

const ROOT = join(import.meta.dir, "..");
/** Configs projects extend, which check nothing themselves. */
const SHARED = [
  "tsconfig.base.json",
  "tsconfig.paths.json",
  "tsconfig.browser.json",
];
/** The solution the type check builds: every project, and no file of its own. */
const SOLUTION = "tsconfig.json";

const tracked = async (...patterns: string[]): Promise<string[]> =>
  (await Bun.$`git -C ${ROOT} ls-files -- ${patterns}`.text())
    .split("\n")
    .filter(Boolean);

const projects = (await tracked("tsconfig*.json", "**/tsconfig*.json")).filter(
  (path) => path !== SOLUTION && !SHARED.some((config) => path.endsWith(config))
);

/** `.svelte` files as Golar's Svelte plugin (golar.config.ts) adds them to a project's files. */
const SVELTE: ts.FileExtensionInfo = {
  extension: ".svelte",
  isMixedContent: true,
  scriptKind: ts.ScriptKind.Deferred,
};

const parse = (project: string): ts.ParsedCommandLine => {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(ROOT, project),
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

const owners = new Map<string, string[]>();
for (const project of projects) {
  for (const file of parse(project).fileNames) {
    const path = relative(ROOT, file);
    owners.set(path, [...(owners.get(path) ?? []), project]);
  }
}

const referenced = new Set(
  (parse(SOLUTION).projectReferences ?? []).map((reference) =>
    relative(ROOT, ts.resolveProjectReferencePath(reference))
  )
);
const unreferenced = projects.filter((project) => !referenced.has(project));

const sources = repoFiles(["*.ts", "*.tsx", "*.mts", "*.cts", "*.svelte"]);
const unowned = sources.filter((path) => !owners.has(path));
const shared = sources.filter((path) => (owners.get(path)?.length ?? 0) > 1);

for (const path of unowned) {
  console.error(`${path}: in no project (nearest: ${dirname(path)})`);
}
for (const path of shared) {
  console.error(`${path}: in ${owners.get(path)?.join(" and ")}`);
}
for (const project of unreferenced) {
  console.error(
    `${project}: not in ${SOLUTION}'s references, so the type check passes over it`
  );
}
if (unowned.length > 0 || shared.length > 0 || unreferenced.length > 0) {
  process.exit(1);
}
console.log(
  `typecheck coverage: ${sources.length} TypeScript and Svelte files, each in one of ${projects.length} projects`
);
