/**
 * Knip (knip.dev), `bun run knip`: dead files, exports, types and
 * dependencies. Every line that is not Knip's default says why, with the line
 * that loads or runs what it names.
 *
 * A `.ts` file, not `knip.jsonc`, for the `.svelte` compiler below:
 * knip.dev/features/compilers, "Since compilers are functions, the Knip
 * configuration file must be a dynamic `.js` or `.ts` file."
 */
import { execFileSync } from "node:child_process";
import type { KnipConfig } from "knip";

/*
 * The `.svelte` compiler. Knip's own (node_modules/knip/dist/plugins/svelte/
 * compiler.js) hands on a file's script imports and the `import()` calls in
 * its template expressions, nothing more. A namespace's members used in
 * markup, `import * as Dialog from "#lib/components/ui/dialog/index.js"` and
 * then `<Dialog.Root>`, are then never seen, and every member a
 * components/ui barrel exports reads as unused. This one hands on the same,
 * plus `Ns.Member` for each member of an imported namespace the file names:
 * as a tag (`<Dialog.Root`), in a template expression
 * (`as={ContextMenu.Content}`) or in a script's code (`typeof
 * Tooltip.Content`). Knip records that as a use of the member, as it does
 * in a `.ts` file. knip.dev/features/compilers: "Built-in compilers can be
 * overridden, and additional compilers can be added."
 *
 * Knip's package `exports` (".", "./config", "./session") leave out its
 * compiler helpers, so their regexes are copied here, each named with its
 * source, with the `u` flag the lint asks for (under which EXPRESSION's
 * literal braces are escaped). Its third part, the imports of a `<style lang="scss|less|stylus">`
 * (compilers/style-preprocessors.js), is left out: no `.svelte` file here
 * sets a style `lang`.
 */
// node_modules/knip/dist/compilers/compilers.js:3-9
const SCRIPT =
  /<script(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)(?<!\/)>([\s\S]*?)<\/script>/giu;
const STYLE =
  /<style(?![\w-])((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/style>/giu;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const LINE_COMMENT = /^[ \t]*\/\/.*$/gmu;
const IMPORT =
  /(?<![.\w$#])import\b(?!\s*\.)(?:\s*\(\s*['"][^'"]+['"][^)]*\)|(?!\s*\()[^'"]+['"][^'"]+['"])/gu;
// node_modules/knip/dist/compilers/svelte.js:2-5
const HTML_COMMENT = /<!--[\s\S]*?-->/gu;
const DYNAMIC_IMPORT =
  /(?<![.\w$#])import(?:\s|\/\/[^\r\n\u2028\u2029]*(?:[\r\n\u2028\u2029]|$)|\/\*[\s\S]*?(?:\*\/|$))*\((?:\s|\/\/[^\r\n\u2028\u2029]*(?:[\r\n\u2028\u2029]|$)|\/\*[\s\S]*?(?:\*\/|$))*(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\$]|\$(?!\{))*`)[^)]*\)/gu;
const EXPRESSION = /\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/gu;
const NON_CODE =
  /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\$]|\$(?!\{))*`|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?(?:\*\/|$)/gu;
// The namespace an import statement binds, a tag naming a member, and a member read in code.
const NAMESPACE = /\*\s*as\s+([A-Za-z_$][\w$]*)/u;
const TAG_MEMBER = /<([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)/gu;
const MEMBER = /(?<![\w$.#])([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)/gu;

/** Code with its strings and comments blanked, offsets kept (svelte.js `dynamicImportsWithinTemplate`). */
const codeOf = (text: string): string =>
  text.replace(NON_CODE, (match) => " ".repeat(match.length));

const svelte = (text: string): string => {
  const scripts = [...text.matchAll(SCRIPT)].map((match) => match[2] ?? "");
  // compilers.js `importsWithinScripts`
  const imports = scripts.flatMap(
    (body) =>
      body.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "").match(IMPORT) ??
      []
  );
  const template = text
    .replace(SCRIPT, "")
    .replace(STYLE, "")
    .replace(HTML_COMMENT, "");
  const expressions = [...template.matchAll(EXPRESSION)].map(
    (match) => match[0]
  );
  // svelte.js `dynamicImportsWithinTemplate`
  const dynamicImports = template.includes("import")
    ? expressions.flatMap((expression) => {
        const code = codeOf(expression);
        return [...expression.matchAll(DYNAMIC_IMPORT)]
          .filter((match) => code.startsWith("import", match.index))
          .map((match) => match[0]);
      })
    : [];
  const namespaces = new Set(
    imports.flatMap((statement) => statement.match(NAMESPACE)?.[1] ?? [])
  );
  const members = new Set<string>();
  const add = (matches: Iterable<RegExpMatchArray>): void => {
    for (const [, namespace = "", member] of matches) {
      if (namespaces.has(namespace)) {
        members.add(`${namespace}.${member}`);
      }
    }
  };
  if (namespaces.size > 0) {
    add(template.matchAll(TAG_MEMBER));
    for (const code of [...expressions, ...scripts]) {
      add(codeOf(code).matchAll(MEMBER));
    }
  }
  return [...imports, ...dynamicImports, ...members].join(";\n");
};

/** What Knip reads of a workspace that names no `project` of its own (node_modules/knip/dist/ConfigurationChief.js:29). */
const EVERY_FILE = "**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}";

/**
 * What git ignores, but the mock files (core ui-mocks.ts), which are read as
 * the project's own: Knip follows an import into no ignored file, so it runs
 * with `--no-gitignore` (package.json `knip`, scripts/check.ts), and each
 * workspace leaves out what is ignored in it by name. By workspace, each from
 * its folder.
 */
const ignoredIn = (): Map<string, string[]> => {
  const found = new Map<string, string[]>();
  const listed = execFileSync(
    "git",
    [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "-z",
    ],
    { cwd: import.meta.dirname, encoding: "utf8" }
  );
  for (const path of listed.split("\0").filter(Boolean)) {
    const member = MEMBER_PATH.exec(path);
    if (member && !path.includes("node_modules/")) {
      const [, workspace = "", rest = ""] = member;
      const left = rest.endsWith(".cawco/") ? `${rest}stage/` : rest;
      found.set(workspace, [
        ...(found.get(workspace) ?? []),
        left.endsWith("/") ? `!${left}**` : `!${left}`,
      ]);
    }
  }
  return found;
};
const MEMBER_PATH = /^((?:apps|packages)\/[^/]+|site)\/(.+)$/u;

const config = {
  // knip.dev/reference/configuration: "Exit with non-zero code (1) if there are any configuration hints".
  treatConfigHintsAsErrors: true,
  // The `.svelte` compiler above, in place of Knip's own.
  compilers: { svelte },
  // includeEntryExports stays off for ".", apps/dashboard (*.stories.ts export what packages/agent/src/stage-host/host.ts loads by path), packages/jsonl-parser (a published library); every other packages/* workspace turns it on.
  workspaces: {
    ".": {
      entry: [
        // golar's CLI reads golar.config.ts from its cwd (node_modules/golar/dist/cli.js:15), run at scripts/check.ts and scripts/lint/golar-lint.ts.
        "golar.config.ts",
        // scripts/git-hooks/pre-push
        "scripts/git-hooks/old-history.ts",
        // scripts/check.ts
        "scripts/lint/golar-lint.ts",
        // scripts/scratch-stack.sh, with SCRATCH_MACHINE_TURNS
        "scripts/scratch-machine.ts",
        // scripts/scratch-stack.sh, with SCRATCH_ASKS
        "scripts/scratch-asks.ts",
        // scripts/check.ts
        "scripts/lint/biome-plugins.ts",
        // scripts/check.ts
        "scripts/case-clash-check.ts",
        // Run by hand; theme-prune.ts also by a branch written with the old token names after it rebases.
        "scripts/codemods/theme-prune.ts",
        // Run by hand, once: the story files' move, and by each workspace that was open when it landed.
        "scripts/codemods/story-files-out.ts",
        "scripts/codemods/flexoki-roles.ts",
        "scripts/codemods/fields-to-control.ts",
        "scripts/codemods/ink-roles.ts",
        "scripts/codemods/theme-unify.ts",
        "scripts/codemods/theme-audit.ts",
        "scripts/codemods/distill-design-system.ts",
        "scripts/codemods/type-roles.ts",
        "scripts/codemods/style-spaces.ts",
        "scripts/codemods/move-exports.ts",
        "scripts/codemods/closure-context.ts",
        "scripts/codemods/hub-client-import.ts",
        "scripts/codemods/hub-live-readers.ts",
        "scripts/codemods/icon-scale.ts",
        "scripts/codemods/shares-to-roles.ts",
        "scripts/codemods/lengths-to-tokens.ts",
        "scripts/codemods/hit-area.ts",
        "scripts/codemods/focus-to-recipe.ts",
        "scripts/codemods/rhythm-steps.ts",
        "scripts/codemods/grounds-to-ladder.ts",
        "scripts/codemods/grounds-everywhere.ts",
        "scripts/codemods/mixes-to-roles.ts",
        "scripts/codemods/recipes-to-kit.ts",
        "scripts/codemods/icon-no-scale.ts",
        "scripts/codemods/text-to-role.ts",
        "scripts/codemods/corners.ts",
        "scripts/codemods/kbd-from-kit.ts",
        "scripts/codemods/hue-to-role.ts",
        "scripts/codemods/border-to-ring.ts",
        "scripts/codemods/icon-cut.ts",
        "scripts/codemods/concentric-radii.ts",
        "scripts/codemods/mono-figure.ts",
        "scripts/codemods/one-chip.ts",
        "scripts/codemods/one-primary.ts",
        "scripts/codemods/primary-without-seat.ts",
        "scripts/codemods/fold-room.ts",
        // scripts/check.ts
        "scripts/shell-bodies-check.ts",
        // scripts/check.ts
        "scripts/tailwind-draws-check.ts",
        // Never imported: `golar tsc -b` type-checks its `@ts-expect-error` lines, the tool door's proof (scripts/lib/tool-call.ts).
        "scripts/lib/tool-call.fixtures.ts",
        // scripts/check.ts
        "scripts/runtime-bundles-check.ts",
        // scripts/check.ts, beside runtime-bundles-check.ts
        "scripts/decision-page-check.ts",
        // scripts/check.ts, beside runtime-bundles-check.ts
        "scripts/binary-bundle-check.ts",
        // scripts/check.ts, beside css-scope-check.ts
        "scripts/import-rules-check.ts",
        // scripts/check.ts, beside css-scope-check.ts
        "scripts/browser-core-check.ts",
        // scripts/check.ts
        "scripts/tool-answer-check.ts",
        // scripts/check.ts
        "scripts/icon-imports-check.ts",
        // scripts/check.ts
        "scripts/docker-client-check.ts",
        // scripts/check.ts, beside docker-client-check.ts
        "scripts/browser-image-check.ts",
        // scripts/check.ts
        "scripts/fixed-ports-check.ts",
        // scripts/check.ts
        "scripts/judge-copies-check.ts",
        // scripts/check.ts
        "scripts/patched-dependencies-check.ts",
        // scripts/check.ts
        "scripts/preview-tab-check.ts",
        // scripts/check.ts, beside preview-tab-check.ts
        "scripts/story-places-check.ts",
        // scripts/check.ts
        "scripts/flexoki-dark-check.ts",
        // scripts/check.ts
        "scripts/dashboard-languages-check.ts",
        // scripts/check.ts
        "scripts/apple-hold-check.ts",
        // scripts/check.ts
        "scripts/resolution-check.ts",
        // scripts/check.ts
        "scripts/git-door-words-check.ts",
        // scripts/check.ts
        "scripts/shell-names-check.ts",
        // scripts/ship.sh
        "scripts/release.ts",
        // scripts/ship.sh
        "scripts/republish.ts",
        // scripts/ship.sh
        "scripts/release/binary-tested.ts",
        "scripts/release/hub-host.ts",
        // scripts/release-setup.sh
        "scripts/release-setup.ts",
        // scripts/release.ts
        "scripts/build-binary.ts",
        // scripts/release.ts
        "scripts/binary/build-e2e.ts",
        // scripts/release.ts
        "scripts/binary/info-plist.ts",
        // The standalone binary's entry and its worker threads, each a Bun.build entrypoint: scripts/build-binary.ts.
        "scripts/binary/{entry,test-entry,baseline-worker,transcript-worker,process-table-worker,loop-watch-worker,instruction-looks-worker,stores-worker,tree-clone-worker,views-worker}.ts",
        // Loaded in place of core clock.ts by the end-to-end test builds: scripts/build-binary.ts.
        "scripts/binary/test-clock.ts",
        // Loaded in place of agent harnesses/index.ts by the test builds: scripts/build-binary.ts.
        "scripts/binary/test-harnesses.ts",
        // Each bundled by `bun build` and run on the rig's machines: scripts/binary/e2e-test.sh machine_helpers.
        "scripts/binary/e2e-{start-session,stop-session,during-install,call-during-install,db-rows}.ts",
        // scripts/binary/e2e-test.sh
        "scripts/binary/e2e-fixture.ts",
        // scripts/binary/smoke-test.sh
        "scripts/binary/smoke-browser.ts",
        // A Claude Code hook a person installs: scripts/hooks/README.md.
        "scripts/hooks/delegate-nudge.ts",
        // Run on build-box by artifacts/srt-eval/run-mac-checks.sh:192 and artifacts/srt-eval/mac-boundary-check.sh:23.
        "artifacts/srt-eval/home-toolchains.ts",
        // Run by `bun run check`: scripts/check.ts.
        "scripts/codex-passed-check.ts",
        // Run by hand on each Codex version bump: packages/core/src/tools.ts `CODEX_VERSION`.
        "scripts/codex-protocol.ts",
        "scripts/codex-check.ts",
      ],
      // The root workspace's code is scripts/ (golar.config.ts and
      // artifacts/srt-eval/home-toolchains.ts join as entries, an entry being
      // a project file already). Left out: the design previews, mocks, the
      // rest of artifacts, assets and .design-foundations (outside the
      // owner's scope; nothing in packages or apps imports them), apps/apple
      // (Swift, on hold), and the fixtures (inputs the checks read, not code
      // run). `.svelte` is listed because the root's svelte devDependency
      // enables the Svelte compiler here, and a project without its extension
      // draws a configuration hint.
      project: [
        "scripts/**/*.{js,mjs,cjs,ts,mts,cts,svelte}",
        "!scripts/**/fixtures/**",
      ],
      // The types TypeScript reads for golar.config.ts's import of the
      // sibling index.mjs. Knip resolves that import to the .mjs itself
      // (node_modules/knip/dist/util/resolve.js:8 tries .mjs first), so it
      // never sees the declaration read; no entry or plugin names it. The
      // same for measured.mjs's, house-classes.mjs's and feature-code.mjs's,
      // which the codemods import.
      ignoreFiles: [
        "scripts/lint/design/index.d.mts",
        "scripts/lint/design/measured.d.mts",
        "scripts/lint/design/house-classes.d.mts",
        "scripts/lint/design/feature-code.d.mts",
      ],
      // Declared at the root only so the type declarations of installed
      // packages that import them undeclared resolve to the checkout's copy,
      // each mapped by name in tsconfig.paths.json (bunfig.toml:1-17 and
      // tsconfig.paths.json:1-16 say why; scripts/resolution-check.ts holds
      // it). No source imports them and Knip reads no `paths` as a use, so
      // only these exact names are ignored.
      ignoreDependencies: [
        // tsconfig.paths.json:20-24: Node's builtins as @types/node and bun-types name them bare.
        "buffer",
        "events",
        "process",
        "punycode",
        "string_decoder",
        // tsconfig.paths.json:30 (gaxios)
        "undici-types",
        // tsconfig.paths.json:35 (mermaid)
        "type-fest",
        // tsconfig.paths.json:37 (remark-parse, remark-stringify)
        "vfile",
        // tsconfig.paths.json:39-45 (@earendil-works/pi-coding-agent)
        "@earendil-works/pi-agent-core",
        "@earendil-works/pi-codemode",
        "@earendil-works/pi-tui",
        // scripts/lint/fixtures/design: the lint rules' planted kit files import it.
        "bits-ui",
        // No root file imports it: the root copy is there for its guide and source, node_modules/effect/AGENTS.md and node_modules/effect/src, which CLAUDE.md's "Learning more about Effect" sends agents to (.claude/skills/effect-ts/SKILL.md, step 1).
        "effect",
      ],
    },
    "apps/dashboard": {
      entry: [
        // Never imported: `golar tsc -b` reads it, the drift proof of its stored-shapes.ts (packages/hub/scripts/stored-shapes.ts).
        "src/lib/cawco/stored-shapes.proof.ts",
        // Never imported: `golar tsc -b` type-checks its `@ts-expect-error` lines, the one-primary type's planted mistakes.
        "src/lib/components/ui/button/primary-claim.planted.ts",
        // Imported by nothing yet, ahead of its users, the overview's screens: this line goes with the first of them.
        "src/lib/cawco/overview/overview.svelte.ts",
        // The skeleton pieces' fixtures, each drawn by /dev/bones through import.meta.glob, which Knip does not follow: src/routes/dev/bones/+page.svelte.
        "src/routes/dev/bones/fixtures/*.svelte",
        // Every states file, beside its component or in the mock files' folder (core ui-mocks.ts), found by its name by the component canvas's stage host: packages/agent/src/stage-host/host.ts (core stage.ts STORY_FILE).
        "{src,.cawco/ui-mocks/src}/**/*.stories.{ts,js,tsx,jsx}",
        // The states files' preview file, read by the stage host by its name: packages/agent/src/stage-host/host.ts `previewFile`.
        ".storybook/preview.ts",
        // The first paint's script, a Bun.build entrypoint by its path: apps/dashboard/scripts/first-measure.ts.
        "scripts/first-measure.entry.ts",
        // The decision host page's Bun.build entrypoints, the host and an HTML page's dials: packages/hub/src/decision-host.ts.
        "src/lib/cawco/decisions/host/host.ts",
        "src/lib/cawco/decisions/host/dials.ts",
        // The decision host's sheet, compiled by Tailwind from its path: packages/hub/src/decision-host.ts.
        "src/lib/cawco/decisions/host/host.css",
        // `$app/env` in the address preview build, an alias Knip does not follow: scripts/address-preview.vite.ts-43.
        "src/lib/cawco/address/preview/flow/kit-env.ts",
        // scripts/check.ts
        "scripts/lib-import-check.ts",
        // scripts/check.ts
        "scripts/svelte-compiled-check.ts",
        // scripts/check.ts
        "scripts/css-layers-check.ts",
        // scripts/check.ts
        "scripts/has-subject-check.ts",
        // scripts/check.ts
        "scripts/ladder-steps-check.ts",
        // scripts/check.ts
        "scripts/root-flip-check.ts",
        // scripts/check.ts
        "scripts/common-sibling-check.ts",
        // scripts/check.ts
        "scripts/undeclared-properties-check.ts",
        // scripts/check.ts
        "scripts/keyframes-clip-move-check.ts",
        // scripts/check.ts
        "scripts/role-order.ts",
        "scripts/theme-alone.ts",
        // scripts/check.ts
        "scripts/utility-names-check.ts",
      ],
      project: [
        // Knip's default, with the extensions its Svelte and Tailwind compilers add here.
        "**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts,svelte,css}",
        // The Tailwind theme and the selection sheet are written by hand; `bun run variants` writes variants.css (scripts/build-variants.ts), `bun run preflight` preflight.css (scripts/preflight.ts), `bun run screen-edges` screen-edges.css (scripts/screen-edges.ts).
        "!src/lib/tokens/{theme.css,selection.css,variants.css,preflight.css,screen-edges.css}",
        // Written by scripts/house-faces.ts.
        "!src/house-faces/**",
        // The planted mistakes scripts/outro-reads-check.ts reads, not code run.
        "!scripts/fixtures/**",
      ],
      ignoreFiles: [
        // The type TypeScript reads for each piece's bones a screen imports
        // (`allowArbitraryExtensions`: `x.bones.json` is typed by
        // `x.bones.d.json.ts`), written by scripts/bones.ts. Knip resolves
        // the import to the JSON itself, so it never sees the declaration read.
        "src/lib/components/ui/skeleton/bones/*.bones.d.json.ts",
      ],
      vite: {
        // The app's own config, and the address flow's design preview build: scripts/address-preview.vite.ts and src/lib/cawco/address/preview/flow/public/README.md tell a person to build it.
        config: ["vite.config.ts", "scripts/address-preview.vite.ts"],
      },
    },
    "packages/agent": {
      // Codex's whole app-server protocol as its release generates it
      // (scripts/codex-protocol.ts): the adapter names the types it uses.
      // And the Next stamp's adapter, preload and rules, which no module imports: each is read as text (src/stage-host/build.ts `previewStampFiles`, scripts/build-binary.ts) and loaded by Next itself, through NEXT_ADAPTER_PATH or NODE_OPTIONS (src/preview-stamp.ts).
      ignore: [
        "src/harnesses/codex-protocol/**",
        "src/next-stamp/adapter.cjs",
        "src/next-stamp/preload.cjs",
        "src/next-stamp/rules.cjs",
      ],
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
      entry: [
        // Never imported: `golar tsc -b` reads it, the drift proof of its stored-shapes.ts (packages/hub/scripts/stored-shapes.ts).
        "src/stored-shapes.proof.ts",
        // Spawned as plain Bun by the boundary: src/boundary/runner.ts; bundled for Linux at scripts/build-binary.ts.
        "src/boundary-host.ts",
        // Run as plain Bun as each workspace's judge: src/boundary/hook-judge.ts.
        "src/boundary-judge.ts",
        // Run as plain Bun by a macOS workspace's `log` shim: src/boundary/shims.ts.
        "src/boundary-log.ts",
        // A Worker started from its path: src/stores/client.ts.
        "src/stores/worker.ts",
        // Resolved for `cawco:pi-runtime` by the binary build: scripts/build-binary.ts.
        "src/standalone-setup.ts",
        // The design graph's page over a design's build, a Bun.build entrypoint: packages/hub/src/graph-host.ts.
        "src/stage-host/canvas/built.ts",
        // The canvas host page's Bun.build entrypoint: packages/hub/src/canvas-host.ts.
        "src/canvas-host/host.tsx",
        // The file viewer's Bun.build entrypoint: packages/core/src/file-viewer.ts `buildViewerScript`.
        "src/file-viewer/viewer.ts",
        // CawCo's OpenCode plugin, a Bun.build entrypoint (src/harnesses/opencode-plugin.ts, scripts/build-binary.ts) that OpenCode loads from a directory.
        "src/harnesses/opencode-plugin-module.ts",
        // The stamp's loader, a Bun.build entrypoint (src/stage-host/build.ts `buildNextStampLoader`) that Next's own Node and a CawCo-started Rsbuild load by path.
        "src/next-stamp/loader.ts",
        // The host of a preview CawCo starts, a Bun.build entrypoint (src/stage-host/build.ts `buildPreviewHost`) the project's own runtime runs, and its Nuxt layer imports.
        "src/preview-host/host.ts",
        // The passkey bridge's service worker, which Chromium loads from its manifest: browser/passkey-extension/manifest.json.
        "browser/passkey-extension/background.js",
      ],
      // System binaries the passkey relay spawns: BlueZ's `bluetoothctl` (src/browser/passkey-capture.ts) and macOS's `system_profiler` (src/browser/passkey-detect.ts) to scan and find a BLE adapter, and systemd's `busctl` (src/browser/passkey-inject.ts) to find the virtual adapter on the system bus.
      ignoreBinaries: ["bluetoothctl", "busctl", "system_profiler"],
      // The agents' browser tool, a program this build runs and never imports: found by
      // Bun.resolveSync (core published-package.ts `packageFolder`), which Knip does not follow.
      ignoreDependencies: ["chrome-devtools-mcp"],
    },
    "packages/preview": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
      // Read by Bun.resolveSync (src/overlay/glyphs.ts), which
      // Knip does not follow (it follows require.resolve and
      // import.meta.resolve: knip.dev/explanations/entry-files).
      ignoreDependencies: ["@iconify-json/solar"],
    },
    "apps/cawrier": {
      // `cloudflare:workers` (src/pairing.ts, src/seats.ts) is a workerd
      // built-in module, not the `cloudflare` package. Knip 6.43.0 strips it
      // to `cloudflare` and reports it unlisted; the change that skips
      // `cloudflare:` specifiers (webpro-nl/knip#2106) was closed unmerged.
      ignoreDependencies: ["cloudflare"],
    },
    "packages/hub": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
      // knip.dev/reference/configuration: "In files with multiple exports, some of them might be used only internally. If these exports should not be reported, there is a `ignoreExportsUsedInFile` option available." Here for interfaces and types only: createServer's declared type reaches types no file imports (db/index.ts's DbShape names MemoryVersion, MemoryDocRow, SkillVersion and HookVersionMaterial; server.ts BridgedHeldPlace; project-delegate-types.ts DelegateCatalog), and `tsc -b` refuses them unexported with TS4023/TS4058 ("Exported variable 'createServer' has or is using name … but cannot be named"); they are named schemas in openapi.json too. Knip counts a type that another used export of its file names only under this option (node_modules/knip/dist/graph/analyze.js:39-42, `isReferencedInUsedExport`).
      ignoreExportsUsedInFile: { interface: true, type: true },
      entry: [
        // Never imported: `golar tsc -b` reads it, the drift proof of its stored-shapes.ts (packages/hub/scripts/stored-shapes.ts).
        "src/db/stored-shapes.proof.ts",
        // Inlined into every decision page as its script: src/decision-page.ts:123.
        "skills/decision-page/kit/page.js",
        // The decision-page skill tells the agent to run it: skills/decision-page/SKILL.md.
        "skills/decision-page/scripts/preview.mjs",
        // The decision-page skill tells the agent it records a mockup as a webm clip: skills/decision-page/SKILL.md.
        "skills/decision-page/scripts/record.mjs",
        // A Worker started from its path: src/views/client.ts.
        "src/views/worker.ts",
      ],
      project: [
        // Knip's default.
        "**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}",
      ],
    },
    "packages/core": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
    },
    "packages/cli": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
    },
    "packages/sessiond": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
    },
    "packages/jsonl-parser": {
      // knip.dev/reference/configuration: "By default, Knip does not report unused exports in entry files." This package is a library published as @cawco/jsonl-parser (its package.json `publishConfig`, `files` and tsdown build), and its README's Usage documents what ".", "./fts5" and "./opencode" export as its API: public, used or not inside the repo.
      includeEntryExports: false,
    },
    "packages/distortion-waves": {
      // knip.dev/reference/configuration: "By default, Knip does not report unused exports in entry files." This package is Distortion Waves' own source, ported as published (its README): its index is upstream's API, used or not inside the repo.
      includeEntryExports: false,
    },
    "packages/icons": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
    },
    "packages/auth": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
    },
    "packages/providers": {
      // knip.dev/reference/configuration: "When a repository (or workspace) is self-contained or private, you may want to include entry files when reporting unused exports". This package is private and consumed only inside the repo, so its `exports` map is no public API.
      includeEntryExports: true,
    },
    site: {
      entry: [
        // site/DEPLOY.md
        "scripts/import-caw.mjs",
        // site/DEPLOY.md
        "scripts/lift-devices.mjs",
        // site/DEPLOY.md
        "scripts/og.mjs",
        // The hairline figure the hairline skill's look.mjs loads: site/DEPLOY.md.
        "art/fleet.js",
      ],
    },
  },
} satisfies KnipConfig;

const workspaces: Record<
  string,
  { [setting: string]: unknown; project?: string[] }
> = config.workspaces;
for (const [workspace, ignored] of ignoredIn()) {
  const own = workspaces[workspace];
  workspaces[workspace] = {
    ...own,
    project: [...(own?.project ?? [EVERY_FILE]), ...ignored],
  };
}

export default config;
