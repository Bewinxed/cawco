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
 * over the same, and the throw rule (scripts/lint/success-throw-heard.ts) over
 * the dashboard's source, the derived rule (scripts/lint/derived-writes-nothing.ts)
 * over the same, each with the fixtures that prove it (scripts/lint/fixtures). The
 * files are those git tracks or would track, narrowed to the lists the
 * file at `CAWCO_CHECK_FILES` holds, one for each kind of rule, when it is
 * set, and to one part when `CAWCO_GOLAR_PART` names it (scripts/lint/
 * golar-lint.ts runs the dashboard's, the rest and the fixtures apart).
 *
 * Golar runs under Node, from the repository's root: it does not run under
 * Bun (auvred/golar#31).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { getEnvironmentData, isMainThread } from "node:worker_threads";
import "@golar/svelte";
import { defineConfig } from "golar/unstable";
import { mockFilesOf } from "./scripts/lib/ui-mocks.ts";
import { anyKeySaid, TAKES_AN_OBJECT } from "./scripts/lint/any-key-said.ts";
import { closedTextColumn } from "./scripts/lint/closed-text-column.ts";
import { derivedWritesNothing } from "./scripts/lint/derived-writes-nothing.ts";
import { edenAnswersRead } from "./scripts/lint/eden-answers-read.ts";
import type { LintLists } from "./scripts/lint/golar-lint.ts";
import { hubPathByHand } from "./scripts/lint/hub-path-by-hand.ts";
import { importHandled } from "./scripts/lint/import-handled.ts";
import { noFetchAlias } from "./scripts/lint/no-fetch-alias.ts";
import { noMockImport } from "./scripts/lint/no-mock-import.ts";
import {
  noPlatformPatch,
  WRITES_A_MEMBER,
} from "./scripts/lint/no-platform-patch.ts";
import { problemKept } from "./scripts/lint/problem-kept.ts";
import { successThrowHeard } from "./scripts/lint/success-throw-heard.ts";
import {
  SWITCHES,
  switchExhaustiveness,
} from "./scripts/lint/switch-exhaustiveness.ts";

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
/** The failure handlers beside a success handler whose throw they never hear. */
const SUCCESS_THROW_FIXTURES = `${LINT_FIXTURES}success-throw.ts`;
/** The writes in a `$derived` nobody gave a reason for. */
const DERIVED_WRITES_FIXTURES = `${LINT_FIXTURES}derived-writes.ts`;
/** The keys of any value whose schema leaves unsaid whether they may be missing. */
const ANY_KEY_FIXTURES = `${LINT_FIXTURES}any-key.ts`;

// Golar loads this config for `golar tsc` too, which lints nothing: the lists
// below are read, and the design rules' Tailwind and Svelte's parser loaded,
// for `golar lint` alone. A lint worker thread hears its mode from Golar's
// environment data (golar cli.js `golar-env`).
const linting = isMainThread
  ? process.argv.includes("lint")
  : (getEnvironmentData("golar-env") as { mode?: string } | undefined)?.mode ===
    "lint";

/** The files `globs` name that git tracks or would track, and the mock files that stand for one (scripts/lib/ui-mocks.ts). */
const tracked = (...globs: string[]): string[] =>
  linting ? listed(globs) : [];
const listed = (globs: string[]): string[] => [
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

/**
 * The files each kind of rule judges (scripts/check.ts): a rule that reads a
 * file alone, a design rule, which reads the dashboard's other files too, and
 * one that asks for a type. Every file when unset.
 */
const LIST = process.env.CAWCO_CHECK_FILES;
const only = LIST
  ? (JSON.parse(readFileSync(LIST, "utf8")) as LintLists)
  : undefined;
/** The part this run lints (scripts/lint/golar-lint.ts): the dashboard's files, every other one, the fixtures, or all of them when unset. */
const part = process.env.CAWCO_GOLAR_PART;
const partOf = (path: string): string =>
  path.startsWith(DASHBOARD) ? "dashboard" : "rest";
/** Those of `paths` this run's part holds and the rules of `kind` judge. */
const within = (kind: keyof LintLists, paths: string[]): string[] => {
  const judged = only && new Set(only[kind]);
  return paths.filter(
    (path) =>
      (part ?? partOf(path)) === partOf(path) &&
      (judged === undefined || judged.has(path))
  );
};
/** Those of `paths` whose text holds what a rule that asks for a type asks about: `asks`, its own word for it. */
const asking = (paths: string[], asks: RegExp): string[] =>
  within("types", paths).filter((path) =>
    asks.test(readFileSync(path, "utf8"))
  );
/** The planted mistakes `glob` names, which their own run lints. */
const planted = (glob: string): string[] =>
  (part ?? "fixtures") === "fixtures" ? [glob] : [];

/** What a file's name may hold that a glob group could read as its own. */
const NOT_PLAIN = /[^\w.-]/gu;

/** `path` escaped as tinyglobby's own escapePath does for POSIX paths (Golar's globber): a route folder such as `(app)` is a glob group. */
const literal = (path: string): string =>
  path.replace(
    /(?<!\\)([()[\]{}*?|]|^!|[!+@](?=\()|\\(?![()[\]{}!*+?@|]))/gu,
    "\\$&"
  );

/**
 * Globs that match exactly `paths`, one a folder (`src/lib/{a.ts,b.svelte}`).
 * Golar reads its file list as globs, and on each of its four threads tries
 * every file of the tree against every one: a glob a file made that files
 * times files, 78 of the 285 CPU-seconds a whole lint took on 2026-12-25.
 * Within the braces each {@link NOT_PLAIN} character is escaped: picomatch
 * reads a `+` after `{` as a pattern's, and a route's `+page.svelte` and
 * every file beside it then match nothing, unsaid.
 */
const globsOf = (paths: string[]): string[] => {
  const folders = new Map<string, string[]>();
  for (const path of paths) {
    const folder = dirname(path);
    const names = folders.get(folder) ?? [];
    names.push(basename(path).replace(NOT_PLAIN, "\\$&"));
    folders.set(folder, names);
  }
  return [...folders].map(
    ([folder, names]) =>
      `${literal(folder)}/${names.length > 1 ? `{${names.join(",")}}` : names[0]}`
  );
};

const switched = tracked(
  "apps/dashboard/src/**/*.ts",
  "apps/dashboard/src/**/*.svelte",
  "apps/dashboard/scripts/**/*.ts",
  "apps/cawrier/src/**/*.ts",
  "packages/*/src/**/*.ts",
  "packages/*/src/**/*.tsx",
  "packages/*/scripts/**/*.ts",
  "scripts/**/*.ts",
  "site/src/**/*.ts"
).filter((path) => !path.startsWith(LINT_FIXTURES));
// Every caller of the hub but the hub itself: the dashboard, the scripts,
// and the agent's, the CLI's and core's source (scripts/lint/hub-path-by-hand.ts).
const hubCallers = tracked(
  "apps/dashboard/src/**/*.ts",
  "apps/dashboard/src/**/*.svelte",
  "packages/agent/src/**/*.ts",
  "packages/agent/src/**/*.tsx",
  "packages/cli/src/**/*.ts",
  "packages/core/src/**/*.ts",
  "scripts/**/*.ts"
).filter((path) => !path.startsWith(LINT_FIXTURES));
// The hub's source, whose helpers return Elysia's problems (scripts/lint/problem-kept.ts).
const hub = tracked("packages/hub/src/**/*.ts");
// The hub's tables, whose closed sets are storedEnum columns (scripts/lint/closed-text-column.ts).
const schema = tracked("packages/hub/src/db/schema.ts");
const designed = tracked(
  "apps/dashboard/src/**/*.ts",
  "apps/dashboard/src/**/*.svelte"
);
// The preview overlay's and the agent's pages' source, whose sheets are CSS
// written in TS (scripts/lint/design/shadows.mjs `shadowsInScriptCss`), but
// the tokens the build writes for the preview's own page: the ladder's shadows
// themselves, held to it by their own check (apps/dashboard/scripts/tokens.ts).
const scriptSheets = tracked(
  "packages/preview/src/**/*.ts",
  "packages/agent/src/**/*.ts",
  "packages/agent/src/**/*.tsx"
).filter((path) => path !== "packages/preview/src/own-page-tokens.ts");
// The product's source the dev-hooks rule reads: the dashboard's and core's
// (scripts/lint/design/dev-hooks.mjs), whose tooling the rule leaves out.
const product = tracked(
  "apps/dashboard/src/**/*.ts",
  "apps/dashboard/src/**/*.svelte",
  "packages/core/src/**/*.ts"
);
// The code a page runs, whose dynamic imports must be heard when they fail
// (scripts/lint/import-handled.ts) and which patches no platform object
// (scripts/lint/no-platform-patch.ts): the dashboard's, core's and the
// preview overlay's source.
const paged = tracked(
  "apps/dashboard/src/**/*.ts",
  "apps/dashboard/src/**/*.svelte",
  "packages/core/src/**/*.ts",
  "packages/preview/src/**/*.ts"
);
// The product's words, every string of which a person reads
// (scripts/lint/design/separators.mjs).
const words = tracked("packages/core/src/words/**/*.ts");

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
        files: [
          ...globsOf(asking(switched, SWITCHES)),
          ...planted(SWITCH_FIXTURES),
        ],
        rules: [switchExhaustiveness],
      },
      {
        files: [
          ...globsOf(asking(switched, TAKES_AN_OBJECT)),
          ...planted(ANY_KEY_FIXTURES),
        ],
        rules: [anyKeySaid],
      },
      {
        files: [
          ...globsOf(within("changed", switched)),
          ...planted(MOCK_IMPORT_FIXTURES),
        ],
        rules: [noMockImport],
      },
      {
        files: [
          ...globsOf(within("design", designed)),
          ...planted(DESIGN_FIXTURES),
        ],
        rules: design,
      },
      {
        files: [
          ...globsOf(within("changed", [...designed, ...words])),
          ...planted(SEPARATOR_FIXTURES),
        ],
        rules: separators,
      },
      {
        files: [
          ...globsOf(within("changed", scriptSheets)),
          ...planted(SCRIPT_CSS_FIXTURES),
        ],
        rules: scriptCss,
      },
      {
        files: [
          ...globsOf(within("design", product)),
          ...planted(DEV_HOOK_FIXTURES),
        ],
        rules: devHooks,
      },
      {
        files: [
          ...globsOf(within("changed", hubCallers)),
          ...planted(HUB_PATH_FIXTURES),
        ],
        rules: [hubPathByHand],
      },
      {
        files: [
          ...globsOf(within("changed", hubCallers)),
          ...planted(FETCH_ALIAS_FIXTURES),
        ],
        rules: [noFetchAlias],
      },
      {
        files: [
          ...globsOf(within("changed", paged)),
          ...planted(IMPORT_FIXTURES),
        ],
        rules: [importHandled],
      },
      {
        files: [
          ...globsOf(asking(paged, WRITES_A_MEMBER)),
          ...planted(PLATFORM_PATCH_FIXTURES),
        ],
        rules: [noPlatformPatch],
      },
      {
        files: globsOf(within("types", hub)),
        rules: [problemKept],
      },
      {
        files: [
          ...globsOf(within("types", schema)),
          ...planted(CLOSED_TEXT_FIXTURES),
        ],
        rules: [closedTextColumn],
      },
      {
        files: [
          ...globsOf(within("changed", designed)),
          ...planted(EDEN_ANSWERS_FIXTURES),
        ],
        rules: [edenAnswersRead],
      },
      {
        files: [
          ...globsOf(within("changed", designed)),
          ...planted(SUCCESS_THROW_FIXTURES),
        ],
        rules: [successThrowHeard],
      },
      {
        files: [
          ...globsOf(within("changed", designed)),
          ...planted(DERIVED_WRITES_FIXTURES),
        ],
        rules: [derivedWritesNothing],
      },
    ],
  },
  // Lint mode still loads what `typecheck` includes, which by default is
  // every TypeScript file under the root.
  typecheck: { include: [] },
});
