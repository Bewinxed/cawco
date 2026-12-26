/**
 * The check that every binary bundles: the release's, the smoke test's
 * (`--proof`) and the end-to-end test's (stub harnesses), each through Bun's
 * bundler as build-binary.ts compiles it (its entries and `binaryBundle`),
 * held in memory and never compiled. The type check reads each module as it
 * stands; only the bundle reads the modules a build links in place of others
 * and the names each import takes from them, so a release whose bundle fails
 * stops here instead of at its compile.
 *
 * A package `binaryBundle` leaves out (`external`) is one only a compile
 * loads, by an `import()` the binary never reaches. A module of the binary
 * that imports it by a statement keeps that statement at the top of its
 * chunk, and whatever loads that chunk fails: "Cannot find package". Such an
 * import fails here too.
 *
 * It embeds no asset: core binary-assets.ts is given empty, so it needs no
 * `prepare`.
 *
 *   bun scripts/binary-bundle-check.ts
 */
import { existsSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { bundled } from "../packages/core/src/bundled";
import {
  type BinaryVariant,
  binaryBundle,
  binaryEntries,
} from "./build-binary";
import { ROOT } from "./lib/repo-files";

// Read at run time beyond its imports: the binaries' closures, whose
// entries are paths to it, and pi's workers from the install; check.ts keys
// the check on them. A bundle that reads a file outside them fails
// ({@link unsaid}).
export const checkReads = [
  "apps/dashboard/inherited-relay.ts",
  "apps/dashboard/package.json",
  "apps/dashboard/public-origin.ts",
  "apps/dashboard/serve.ts",
  "apps/dashboard/src/design.css",
  "apps/dashboard/src/lib/tokens/",
  "packages/",
  "scripts/binary/",
  "scripts/lib/",
  "node_modules/",
];

/** The repository's files a bundle read that {@link checkReads} does not name, in words: a change to one would leave this check unrun. */
const unsaid = (inputs: readonly string[]): string[] =>
  inputs
    .filter((path) => existsSync(join(ROOT, path)))
    .map((path) => relative(ROOT, realpathSync(join(ROOT, path))))
    .filter(
      (path) =>
        !(
          path.startsWith("..") ||
          path.includes("node_modules/") ||
          checkReads.some((read) => path === read || path.startsWith(read))
        )
    )
    .map(
      (path) =>
        `The binaries read ${path}, which checkReads (scripts/binary-bundle-check.ts) does not name: name it there.`
    );

const ASSETS_SOURCE =
  "export const binaryAssets = {};\nexport const publishedHashes = {};";

const VARIANTS: Record<string, BinaryVariant> = {
  release: {},
  "smoke test (--proof)": { proof: true },
  "end-to-end test (stub harnesses)": { stubHarness: true },
};

const imports = new Bun.Transpiler({ loader: "js" });
/** The line a module opens with stays on top of its chunk (cli.ts's), where Bun runs it and its transpiler refuses it. */
const HASHBANG = /^#!.*\n/u;

/** The packages left out of the `name` binary that its scripts import by a statement, each in words. */
async function leftAtTheTop(
  name: string,
  outputs: readonly Bun.BuildArtifact[],
  external: readonly string[]
): Promise<string[]> {
  const left = await Promise.all(
    outputs
      .filter((output) => output.path.endsWith(".js"))
      .map(async (output) =>
        imports
          .scanImports((await output.text()).replace(HASHBANG, ""))
          .filter(
            ({ kind, path }) =>
              kind === "import-statement" &&
              external.some((one) => path === one || path.startsWith(`${one}/`))
          )
          .map(({ path }) => path)
      )
  );
  return [...new Set(left.flat())].map(
    (path) =>
      `The ${name} binary can't load the code that imports ${path} by a statement: build-binary.ts leaves ${path} out (\`external\`). Load it by import() where only a compile reaches it, or take it off that list.`
  );
}

const started = performance.now();
const failed = [
  ...new Set(
    (
      await Promise.all(
        Object.entries(VARIANTS).map(async ([name, variant]) => {
          try {
            const bundle = binaryBundle({
              ...variant,
              assetsSource: ASSETS_SOURCE,
              version: "0.0.0-check",
              commit: "check",
            });
            const { metafile, outputs } = await bundled(`The ${name} binary`, {
              entrypoints: binaryEntries(variant).map(([, module]) => module),
              target: "bun",
              metafile: true,
              ...bundle,
            });
            return [
              ...(await leftAtTheTop(name, outputs, bundle.external ?? [])),
              ...unsaid(Object.keys(metafile?.inputs ?? {})),
            ];
          } catch (error) {
            return [error instanceof Error ? error.message : String(error)];
          }
        })
      )
    ).flat()
  ),
];
const seconds = ((performance.now() - started) / 1000).toFixed(1);
const count = Object.keys(VARIANTS).length;
if (failed.length > 0) {
  console.error(
    `binary-bundle-check: ${failed.length} of ${count} binaries do not bundle or start (${seconds}s)\n${failed.join("\n\n")}`
  );
  process.exit(1);
}
console.log(`binary-bundle-check: ${count} binaries bundle (${seconds}s)`);
