/**
 * Golar (golar.dev): typescript-go, with svelte2tsx for `.svelte` files
 * (@golar/svelte). `bun run check` (scripts/check.ts) runs it twice:
 *
 * - `golar tsc -b` over the project references: the type check of every
 *   `.ts` and `.svelte` file;
 * - `golar lint`: the rules below, over the files the change reaches.
 *
 * The rules: the hub-path ban (scripts/lint/hub-path-by-hand.ts) over every
 * caller of the hub's source; the problem rule (scripts/lint/problem-kept.ts)
 * over the hub's own; the closed-set column rule (scripts/lint/closed-text-column.ts)
 * over the hub's schema; Eden's requests read by hub-read's readers alone
 * (scripts/lint/eden-answers-read.ts) over the dashboard's source; the switch check (scripts/lint/switch-exhaustiveness.ts) over
 * the dashboard's and every package's `.ts`, `.svelte.ts` and `.svelte`
 * files, every script's (scripts/, each package's and the dashboard's
 * scripts/), cawrier's and the site's, the design rules (scripts/lint/design) over the dashboard's
 * `src`, and the separator rule (scripts/lint/design/separators.mjs) over the
 * dashboard's `src` and the product's words (packages/core/src/words), the
 * script-CSS shadow rule (scripts/lint/design/shadows.mjs) over
 * packages/preview's and packages/agent's source, the dev-hooks rule
 * (scripts/lint/design/dev-hooks.mjs) over the dashboard's and core's
 * source, the import rule (scripts/lint/import-handled.ts) over the code a
 * page runs, the platform-patch rule (scripts/lint/no-platform-patch.ts) over
 * the same code, the any-key rule (scripts/lint/any-key-said.ts) over the
 * files the switch check reads, the mock-import rule (scripts/lint/no-mock-import.ts)
 * over the same, each with the fixtures that prove it (scripts/lint/fixtures). The
 * files are those git tracks or would track, narrowed to the list
 * `CAWCO_CHECK_FILES` names (one repository path a line) when it is set,
 * and to one part of the repository when `CAWCO_GOLAR_PART` names it
 * (scripts/lint/golar-lint.ts runs the dashboard's and the rest apart).
 *
 * Golar runs under Node, from the repository's root: it does not run under
 * Bun (auvred/golar#31).
 */
import { execFileSync } from "node:child_process";
import { getEnvironmentData, isMainThread } from "node:worker_threads";
import "@golar/svelte";
import { defineConfig } from "golar/unstable";
import { mockFilesOf } from "./scripts/lib/ui-mocks.ts";
import { anyKeySaid } from "./scripts/lint/any-key-said.ts";
import { closedTextColumn } from "./scripts/lint/closed-text-column.ts";
import { edenAnswersRead } from "./scripts/lint/eden-answers-read.ts";
import { hubPathByHand } from "./scripts/lint/hub-path-by-hand.ts";
import { importHandled } from "./scripts/lint/import-handled.ts";
import { noFetchAlias } from "./scripts/lint/no-fetch-alias.ts";
import { noMockImport } from "./scripts/lint/no-mock-import.ts";
import { noPlatformPatch } from "./scripts/lint/no-platform-patch.ts";
import { problemKept } from "./scripts/lint/problem-kept.ts";
import { switchExhaustiveness } from "./scripts/lint/switch-exhaustiveness.ts";

/** Where the dashboard's files stand. */
const DASHBOARD = "apps/dashboard/";

/** The planted mistakes, read by their own globs below and never as product code. */
const LINT_FIXTURES = "scripts/lint/fixtures/";
/** The switches the rule must report (scripts/check.ts). */
const SWITCH_FIXTURES = `${LINT_FIXTURES}*.ts`;
/** The planted mistakes each design rule must report (scripts/check.ts). */
const DESIGN_FIXTURES = `${LINT_FIXTURES}design/*.{svelte,ts}`;
/** The hub paths the door's rule must refuse, and those it must let stand. */
const HUB_PATH_FIXTURES = `${LINT_FIXTURES}hub-path.ts`;
/** The Eden requests read outside hub-read's readers that the rule must refuse. */
const EDEN_ANSWERS_FIXTURES = `${LINT_FIXTURES}eden-answers.ts`;
/** The closed sets held as a `text(...).$type<T>()` label that the column rule must refuse. */
const CLOSED_TEXT_FIXTURES = `${LINT_FIXTURES}closed-text-column.ts`;
/** The seams the separator rule must refuse in markup, code and words. */
const SEPARATOR_FIXTURES = `${LINT_FIXTURES}separators/**/*.{svelte,ts}`;
/** The shadows written in a script's CSS that the ladder rule must refuse. */
const SCRIPT_CSS_FIXTURES = `${LINT_FIXTURES}shadow-css/*.ts`;
/** The development branches and page globals the dev-hooks rule must refuse, and the contexts only tooling sets that the tooling-context rule must. */
const DEV_HOOK_FIXTURES = `${LINT_FIXTURES}dev-hooks/*.{svelte,ts}`;
/** The dynamic imports nobody holds that the import rule must refuse. */
const IMPORT_FIXTURES = `${LINT_FIXTURES}import-handled.ts`;
/** The patches of a platform object the platform-patch rule must refuse. */
const PLATFORM_PATCH_FIXTURES = `${LINT_FIXTURES}platform-patch.{ts,svelte}`;
/** The bindings of `fetch` to another sender the alias rule must refuse. */
const FETCH_ALIAS_FIXTURES = `${LINT_FIXTURES}fetch-alias*.ts`;
/** The mock files product code loads that the rule must refuse. */
const MOCK_IMPORT_FIXTURES = `${LINT_FIXTURES}mock-import.ts`;
/** The keys of any value whose schema leaves unsaid whether they may be missing. */
const ANY_KEY_FIXTURES = `${LINT_FIXTURES}any-key.ts`;

/** The files `globs` name that git tracks or would track, and the mock files that stand for one (scripts/lib/ui-mocks.ts). */
const tracked = (...globs: string[]): string[] => [
  ...execFileSync(
    "git",
    [
      "ls-files",
      "-co",
      "--exclude-standard",
      "--",
      // `:(glob)` so `**/` also matches no folder (a file right under `src/`).
      ...globs.map((glob) => `:(glob)${glob}`),
    ],
    { encoding: "utf8" }
  )
    .split("\n")
    .filter(Boolean),
  ...mockFilesOf(globs),
];

const only = process.env.CAWCO_CHECK_FILES?.split("\n").filter(Boolean);
/** The part of the repository this run lints (scripts/lint/golar-lint.ts `PARTS`): the dashboard's files, every other one, or every file when unset. */
const part = process.env.CAWCO_GOLAR_PART;
const inPart = (path: string): boolean =>
  part === undefined || path.startsWith(DASHBOARD) === (part === "dashboard");
const within = (paths: string[]): string[] =>
  paths.filter(
    (path) => (only === undefined || only.includes(path)) && inPart(path)
  );

/**
 * `path` as a glob that matches only itself: Golar reads its file list as
 * globs, and a route folder such as `(app)` is a glob group. The pattern is
 * tinyglobby's own escapePath for POSIX paths (Golar's globber).
 */
const literal = (path: string): string =>
  path.replace(
    /(?<!\\)([()[\]{}*?|]|^!|[!+@](?=\()|\\(?![()[\]{}!*+?@|]))/gu,
    "\\$&"
  );

const switched = within(
  tracked(
    "apps/dashboard/src/**/*.ts",
    "apps/dashboard/src/**/*.svelte",
    "apps/dashboard/scripts/**/*.ts",
    "apps/cawrier/src/**/*.ts",
    "packages/*/src/**/*.ts",
    "packages/*/src/**/*.tsx",
    "packages/*/scripts/**/*.ts",
    "scripts/**/*.ts",
    "site/src/**/*.ts"
  )
).filter((path) => !path.startsWith(LINT_FIXTURES));
// Every caller of the hub but the hub itself: the dashboard, the scripts,
// and the agent's, the CLI's and core's source (scripts/lint/hub-path-by-hand.ts).
const hubCallers = within(
  tracked(
    "apps/dashboard/src/**/*.ts",
    "apps/dashboard/src/**/*.svelte",
    "packages/agent/src/**/*.ts",
    "packages/agent/src/**/*.tsx",
    "packages/cli/src/**/*.ts",
    "packages/core/src/**/*.ts",
    "scripts/**/*.ts"
  )
).filter((path) => !path.startsWith(LINT_FIXTURES));
// The hub's source, whose helpers return Elysia's problems (scripts/lint/problem-kept.ts).
const hub = within(tracked("packages/hub/src/**/*.ts"));
// The hub's tables, whose closed sets are storedEnum columns (scripts/lint/closed-text-column.ts).
const schema = within(tracked("packages/hub/src/db/schema.ts"));
const designed = within(
  tracked("apps/dashboard/src/**/*.ts", "apps/dashboard/src/**/*.svelte")
);
// The preview overlay's and the agent's pages' source, whose sheets are CSS
// written in TS (scripts/lint/design/shadows.mjs `shadowsInScriptCss`).
const scriptSheets = within(
  tracked(
    "packages/preview/src/**/*.ts",
    "packages/agent/src/**/*.ts",
    "packages/agent/src/**/*.tsx"
  )
);
// The product's source the dev-hooks rule reads: the dashboard's and core's
// (scripts/lint/design/dev-hooks.mjs), whose tooling the rule leaves out.
const product = within(
  tracked(
    "apps/dashboard/src/**/*.ts",
    "apps/dashboard/src/**/*.svelte",
    "packages/core/src/**/*.ts"
  )
);
// The code a page runs, whose dynamic imports must be heard when they fail
// (scripts/lint/import-handled.ts) and which patches no platform object
// (scripts/lint/no-platform-patch.ts): the dashboard's, core's and the
// preview overlay's source.
const paged = within(
  tracked(
    "apps/dashboard/src/**/*.ts",
    "apps/dashboard/src/**/*.svelte",
    "packages/core/src/**/*.ts",
    "packages/preview/src/**/*.ts"
  )
);
// The product's words, every string of which a person reads
// (scripts/lint/design/separators.mjs).
const words = within(tracked("packages/core/src/words/**/*.ts"));

// The design rules load Tailwind's design system and Svelte's parser: only
// `golar lint` reads them, not `golar tsc`. A lint worker thread hears its
// mode from Golar's environment data (golar cli.js `golar-env`).
const linting = isMainThread
  ? process.argv.includes("lint")
  : (getEnvironmentData("golar-env") as { mode?: string } | undefined)?.mode ===
    "lint";
const designModule = linting
  ? await import("./scripts/lint/design/index.mjs")
  : null;
const design = designModule?.designRules ?? [];
const separators = designModule ? [designModule.separatorRule] : [];
const scriptCss = designModule ? [designModule.scriptCssShadowRule] : [];
const devHooks = designModule
  ? [designModule.devHooksRule, designModule.toolingContextRule]
  : [];

export default defineConfig({
  lint: {
    use: [
      {
        files: [...switched.map(literal), SWITCH_FIXTURES],
        rules: [switchExhaustiveness],
      },
      {
        files: [...switched.map(literal), ANY_KEY_FIXTURES],
        rules: [anyKeySaid],
      },
      {
        files: [...switched.map(literal), MOCK_IMPORT_FIXTURES],
        rules: [noMockImport],
      },
      {
        files: [...designed.map(literal), DESIGN_FIXTURES],
        rules: design,
      },
      {
        files: [
          ...designed.map(literal),
          ...words.map(literal),
          SEPARATOR_FIXTURES,
        ],
        rules: separators,
      },
      {
        files: [...scriptSheets.map(literal), SCRIPT_CSS_FIXTURES],
        rules: scriptCss,
      },
      {
        files: [...product.map(literal), DEV_HOOK_FIXTURES],
        rules: devHooks,
      },
      {
        files: [...hubCallers.map(literal), HUB_PATH_FIXTURES],
        rules: [hubPathByHand],
      },
      {
        files: [...hubCallers.map(literal), FETCH_ALIAS_FIXTURES],
        rules: [noFetchAlias],
      },
      {
        files: [...paged.map(literal), IMPORT_FIXTURES],
        rules: [importHandled],
      },
      {
        files: [...paged.map(literal), PLATFORM_PATCH_FIXTURES],
        rules: [noPlatformPatch],
      },
      {
        files: hub.map(literal),
        rules: [problemKept],
      },
      {
        files: [...schema.map(literal), CLOSED_TEXT_FIXTURES],
        rules: [closedTextColumn],
      },
      {
        files: [...designed.map(literal), EDEN_ANSWERS_FIXTURES],
        rules: [edenAnswersRead],
      },
    ],
  },
  // Lint mode still loads what `typecheck` includes, which by default is
  // every TypeScript file under the root.
  typecheck: { include: [] },
});
