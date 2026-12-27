/**
 * `bun run check`: the one check of the repository, over what a change
 * reaches, each file checked once.
 *
 *   bun run check                 what changed since the branch left
 *                                 origin/main (committed, staged, unstaged
 *                                 and untracked; a mock file against what
 *                                 the tree was given,
 *                                 lib/mocks-changed.ts), and what it reaches
 *   bun run check --base <ref>    the same against another base
 *   bun run check --all           the whole tree
 *   bun run check --dry           name what it would run, and stop
 *   bun run check --help          its flags; any other is refused with them
 *
 * In order (lib/checks.ts runs what can run at once):
 *
 * 1. The house faces, then one `svelte-kit sync` (the dashboard's generated
 *    tsconfig and each route's `$types`, which everything after reads).
 * 2. What the change reaches. A verdict follows from what its check reads,
 *    so a check that reads nothing the change changed gives the one it gave
 *    at the base, where it passed, and does not run. A rule that judges files
 *    apart is given the ones it could judge otherwise (lib/reach.ts): the
 *    changed ones for a rule that reads a file alone; what imports them, and
 *    what those import, for the design rules, which judge a file by the
 *    others on both sides of it; and what reads a type that
 *    moved, however far up, for a rule that asks for one. A change to a
 *    rule, or to what runs it, has it judge every file: of a change to the
 *    lockfile, one that changes a package the linter loads, and any other
 *    moves the types of what it changed (lib/install-change.ts). One to this
 *    runner runs every check over everything.
 * 3. Type errors: `golar tsc -b` over every TypeScript project (the root
 *    tsconfig.json names them), as `bun run typecheck` runs it. The
 *    libraries are `composite` and write their declarations to
 *    `.tsbuild/`, which their dependents read instead of re-checking them
 *    ("Importing modules from a referenced project will instead load its
 *    output declaration file (.d.ts)",
 *    typescriptlang.org/docs/handbook/project-references); `--noEmit` is
 *    refused over such references (TS6310), so the leaves write nothing and
 *    the libraries only `.d.ts`. Each project's `.tsbuildinfo` skips it
 *    while its inputs are unchanged, and an install of other packages starts
 *    them all afresh (lib/installed.ts `recordInstall`).
 *    The hub and what it imports go first, as the checks that read their
 *    declarations wait on them.
 * 4. Lint: Golar's rules (switch exhaustiveness, the design rules) and
 *    Biome, each skipped when the files it would read are byte for byte
 *    those of its last pass.
 * 5. The house and artifact checks, each skipped when the files it reads
 *    (its declared inputs) are those of a pass before.
 * 6. Formatting: `bun fmt --check`.
 *
 * Every pass a step skips by is written by that step's own pass, under
 * node_modules/.cache/cawco/, keyed by the content it read. A step that
 * loads or runs an installed package is keyed by what the install read too
 * (the lockfile and the patches, lib/check-inputs.ts), which says what is
 * installed only while `node_modules` came from them: so before anything
 * else the run stops, naming `bun install`, when the install's own record
 * says it came from other ones (lib/installed.ts).
 *
 * A run holds one of the machine's heavy-work slots (core heavy-slots.ts)
 * from before it reads the tree until it ends, taken in line behind every
 * other heavy run on the machine (other checks, a stage clone's install);
 * one run under its caller's slot (its environment says so) takes none of
 * its own. Either way it and every check it starts run at nice 10, in
 * the idle I/O class on Linux and never in macOS's darwin background (core
 * `runInBackground`). Its own parallelism is its share, as it starts, of the
 * cores the runs holding a slot have between them, the machine's or a CPU
 * quota's ({@link SHARE}).
 *
 * Whatever started it (a shell, the pre-push hook, a `git rebase --exec`
 * step), it and every check it starts read the checkout this file is in:
 * git's own variables for another repository leave this process as it loads
 * (core git-repository-env.ts), before the checks that `git init` a scratch
 * repository run.
 */
import "../packages/core/src/git-repository-env";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gitShort } from "../packages/core/src/git-short";
import {
  coresPerRun,
  heldAbove,
  machinePlace,
  runInBackground,
  takeSlot,
} from "../packages/core/src/heavy-slots";
import { UI_MOCKS_RECORD } from "../packages/core/src/ui-mocks-record";
import { wireBaselines } from "../packages/hub/scripts/openapi-inputs";
import { filesOf, inputsOf } from "./lib/check-inputs";
import { type Check, runChecks } from "./lib/checks";
import { diskRoomOrExit } from "./lib/disk-room";
import {
  installChange,
  manifestChange,
  packageNamed,
  packagesLoadedBy,
  typesEveryFile,
} from "./lib/install-change";
import { installedOrExit } from "./lib/installed";
import { mocksChanged } from "./lib/mocks-changed";
import { importsAmong, judgedAcross, retyped } from "./lib/reach";
import { repoFiles } from "./lib/repo-files";
import { besideOf, isMockFile } from "./lib/ui-mocks";
import { packageOf } from "./lib/workspace-imports";
import type { LintLists } from "./lint/golar-lint";

const FLAGS = `bun run check: checks what changed since the branch left origin/main
  --base <ref>  what changed since <ref>
  --all         the whole tree
  --dry         name what it would run, and stop
  --help        these flags`;

/** The run's flags; one it does not take ends it before anything runs. */
function flagsOrExit() {
  try {
    return parseArgs({
      args: process.argv.slice(2),
      options: {
        all: { type: "boolean", default: false },
        base: { type: "string" },
        dry: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
    }).values;
  } catch (cause) {
    console.error(
      `${cause instanceof Error ? cause.message : cause}\n${FLAGS}`
    );
    return process.exit(1);
  }
}
const flags = flagsOrExit();
if (flags.help) {
  console.log(FLAGS);
  process.exit(0);
}

diskRoomOrExit("bun run check");
installedOrExit("bun run check");

const ROOT = join(import.meta.dir, "..");
const BUN = process.execPath;
const STAMPS = join(ROOT, "node_modules/.cache/cawco");
mkdirSync(STAMPS, { recursive: true });
const DASHBOARD = "apps/dashboard";

const ALL = flags.all;
const DRY = flags.dry;
const baseArg = flags.base;

/* ---------------------------------------------------------- the slot */

const PLACE = machinePlace();
if (!DRY) {
  const above = heldAbove(PLACE);
  if (above) {
    console.log(`check: runs under its caller's heavy-work ${above}`);
  } else {
    // The queue marker (core harness.ts QUEUE_MARKER): a CawCo command's
    // clock stands from the wait line to the held line.
    let waited = false;
    await takeSlot(PLACE, "bun run check", {
      waiting: (holders) => {
        waited = true;
        console.log(`CAWCO-QUEUE wait heavy: ${holders}`);
      },
    });
    if (waited) {
      console.log("CAWCO-QUEUE held heavy");
    }
  }
  runInBackground();
}
/** This run's share of the cores: the machine's over the heavy runs holding a slot as it starts, or its CPU quota's over those under it (core heavy-slots.ts `coresPerRun`). */
const SHARE = coresPerRun(PLACE);
/**
 * `golar tsc -b`'s threads: 8, or the run's {@link SHARE} when the machine
 * is shared past that. Measured 2026-10-23 by this workspace's cgroup CPU,
 * every project rebuilt (`--force`), on 48 cores at load 50–66: the default
 * 44.9, 44.8, 49.0, 53.2 CPU-s (5.4–8.7 s); `--builders 8 --checkers 1`
 * 36.3, 45.8, 42.3, 39.6 (8.0–19.3 s); `--builders 16 --checkers 2` 45.4,
 * 43.2; `--singleThreaded` 33.3, 33.5 but 25.9–28.4 s, longer than the
 * check's longest step (openapi:check, ~20 s). Nothing changed: 1.7–1.8
 * CPU-s for each.
 */
const TSC_FLAGS = ["--builders", String(Math.min(8, SHARE)), "--checkers", "1"];
/**
 * Checks run at once: half the cores this process may run on, 4 at least,
 * and never past the run's {@link SHARE} (6 with build-box's eight slots
 * held, where it was 24 before 2026-10-25).
 */
const AT_ONCE = Math.min(
  Math.max(4, Math.floor(availableParallelism() / 2)),
  SHARE
);

const git = async (...argv: string[]): Promise<string | undefined> => {
  const result = await Bun.$`git -C ${ROOT} ${argv}`.quiet().nothrow();
  return result.exitCode === 0 ? result.stdout.toString() : undefined;
};
const lines = (text: string | undefined): string[] =>
  (text ?? "").split("\n").filter(Boolean);

/** What decides which checks run and over what: a change here lets none of them be passed over by what a change reaches. */
const RUNNER = [
  /^scripts\/check\.ts$/u,
  /^packages\/hub\/scripts\/git-texts\.ts$/u,
  /^scripts\/lib\/(?:check-inputs|checks|import-graph|install-change|kept-by-text|mocks-changed|parse-source|reach|repo-files|shape|ui-mocks|workspace-imports)\.ts$/u,
];
const TSCONFIG = /(^|\/)tsconfig[^/]*\.json$/u;
const MANIFEST = /(^|\/)package\.json$/u;
/** Biome's rules, and what they are run by. */
const BIOME_CONFIG = ["scripts/lint/*.grit", "node_modules/"];
const BIOME_RULES = [/^biome\.jsonc$/u, /^scripts\/lint\/[^/]*\.grit$/u];
const CODE = /\.(?:[cm]?[jt]sx?|svelte)$/u;
const TYPESCRIPT_FILE = /\.(?:[cm]?tsx?|svelte)$/u;

/* ---------------------------------------------------------- the tree */

const files = repoFiles();
const present = new Set(files);

const imports = await importsAmong(files);

/* ---------------------------------------------------------- the change */

const base =
  baseArg ??
  (await git("merge-base", "HEAD", "origin/main"))?.trim() ??
  (await git("merge-base", "HEAD", "main"))?.trim();
/** The files git holds in neither the base nor the index: new, and not yet added. */
const untracked = ALL
  ? []
  : lines(await git("ls-files", "--others", "--exclude-standard"));
const changed = ALL
  ? []
  : [
      ...new Set([
        ...lines(
          base
            ? await git("diff", "--name-only", "--no-renames", base)
            : undefined
        ),
        ...untracked,
        ...mocksChanged(),
      ]),
    ];
/** Whether a changed file is one of `rules`. */
const changes = (rules: readonly RegExp[]): boolean =>
  changed.some((path) => rules.some((rule) => rule.test(path)));
/** Every check runs, over every file, but where its own pass on these inputs stands. */
const everything = ALL || !base || changes(RUNNER);
/** What the change did to the installed packages, by name. */
const install =
  everything || !base ? "everything" : installChange(base, changed);
/** Whether the change moved one of the packages `names`, or, unless they are read as files alone, one that they load. */
const installs = (names: Iterable<string>, alone = false): boolean =>
  install === "everything" ||
  [...(alone ? names : install.withLoaded(names))].some((name) =>
    install.changed.has(name)
  );
/** Each changed manifest, by its package's folder. */
const manifestChanges = new Map(
  base
    ? changed
        .filter((path) => MANIFEST.test(path))
        .map((path) => [packageOf(path).dir, manifestChange(base, path)])
    : []
);
/** Whether every file's types may read otherwise, whatever it imports. */
const retypesAll = (): boolean =>
  install === "everything" ||
  changes([TSCONFIG]) ||
  [...manifestChanges.values()].some(({ itself }) => itself) ||
  typesEveryFile(
    install,
    [...imports.specifiers.values()].flat().map(packageNamed),
    files
  );
/** Every file a rule that asks for a type has to judge: what changed, and what reads a type that moved. */
const retypedFiles =
  install === "everything" || !base || retypesAll()
    ? "everything"
    : retyped(base, changed, files, imports, (specifier) =>
        install.moved.has(packageNamed(specifier) ?? "")
      );
const typed = new Set(retypedFiles === "everything" ? files : retypedFiles);
/** The changed files that are there. */
const changedNow = new Set(changed.filter((path) => present.has(path)));

/* ---------------------------------------------------------- stamps */

/** Each file's content as its hash, read once a run: most checks read most of the tree. */
const digests = new Map<string, Promise<string>>();
const digestOf = (path: string): Promise<string> => {
  const known = digests.get(path);
  if (known) {
    return known;
  }
  const digest = Bun.file(join(ROOT, path))
    .bytes()
    .then(
      (bytes) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
      () => "gone"
    );
  digests.set(path, digest);
  return digest;
};
/** A key over these files' paths and contents (a missing file counts as gone). */
const keyOf = async (paths: string[], ...more: string[]): Promise<string> => {
  const hash = createHash("sha256");
  for (const extra of more) {
    hash.update(extra).update("\0");
  }
  const sorted = [...paths].sort();
  const contents = await Promise.all(sorted.map(digestOf));
  for (const [at, path] of sorted.entries()) {
    hash.update(`${path}\0${contents[at]}\0`);
  }
  return hash.digest("hex");
};
const stampFile = (name: string): string =>
  join(STAMPS, `${name.replace(/[^\w.-]+/gu, "_")}.stamp`);
const passed = async (name: string, key: string): Promise<boolean> => {
  const file = Bun.file(stampFile(name));
  return (await file.exists()) && (await file.text()).split("\n").includes(key);
};

/** The tree's files and those the change took away, which what read them still names. */
const known = new Set([...files, ...changed]);

/** Those of them under these folders or named exactly. */
const under = (...prefixes: string[]): string[] =>
  [...known].filter((path) =>
    prefixes.some((prefix) =>
      prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix
    )
  );

/**
 * What the scripts `entries` read: their import closure, the files their
 * `checkReads` exports name, and what the install read when they load or
 * run an installed package (lib/check-inputs.ts). `more` names reads beside
 * them, for a check with no script of its own (`node_modules/` for one that
 * is an installed tool).
 */
const inputsFor = (
  entries: readonly string[],
  more: readonly string[] = []
): { declared: string[]; files: string[] } => {
  const inputs = inputsOf(entries, known);
  inputs.declared.push(...more);
  return { declared: inputs.declared, files: filesOf(inputs, [...known]) };
};

/* ---------------------------------------------------------- the plan */

const SYNC = "svelte-kit sync";
const FACES = "house faces";
const checks: Check[] = [
  {
    name: FACES,
    dir: ROOT,
    argv: [BUN, "apps/dashboard/scripts/house-faces.ts"],
  },
  {
    name: SYNC,
    dir: join(ROOT, DASHBOARD),
    argv: [join(ROOT, DASHBOARD, "node_modules/.bin/svelte-kit"), "sync"],
    after: FACES,
  },
];
/** The checks that passed on these very inputs before. */
const skipped: string[] = [];
/** The checks that read nothing this change changed. */
const unreached: string[] = [];

/**
 * The type check. It writes every project's declarations under `.tsbuild/`,
 * which a check reading those projects' references reads ({@link Gated.after}).
 */
const TSC = "golar tsc -b";
/** The hub and all it imports first: what reads their declarations starts while the rest is checked. */
const HUB_TYPES = `${TSC} packages/hub`;
const tsc = (name: string, after: string, ...named: string[]): Check => ({
  name,
  dir: ROOT,
  argv: [
    join(ROOT, "node_modules/.bin/golar"),
    "tsc",
    "-b",
    ...TSC_FLAGS,
    ...named,
  ],
  after,
});
checks.push(tsc(HUB_TYPES, SYNC, "packages/hub"), tsc(TSC, HUB_TYPES));

/* Lint: Golar's rules, then Biome, each over the files its kind of rule has to judge again. */
/** The lists of files this run's Golar lint reads, for as long as the run lasts: a file, as the dashboard's paths together are longer than the 128 KiB Linux lets one environment string hold. */
const LINT_LIST = join(STAMPS, `golar-lint-${process.pid}.json`);
/** Golar's lint run: the script and what it reads (its config, rules, patches and stylesheets declare theirs). */
const GOLAR_LINT = "scripts/lint/golar-lint.ts";
// The files golar.config.ts lints, as one pattern no narrower than its globs:
// golar.config.ts keeps only those its globs name of the lists it is handed.
const LINTED =
  /^(?:(?:packages\/|apps\/(?!apple\/)).*\.(?:ts|tsx|svelte)|scripts\/.*\.ts|site\/src\/.*\.ts)$/u;
/** The files the design rules read (golar.config.ts `designed`), a mock file by its place beside its component. */
const DESIGNED = /^apps\/dashboard\/src\/.*\.(?:ts|svelte)$/u;
const designed = (path: string): boolean => DESIGNED.test(besideOf(path));
/**
 * What the design rules judge every file by: the dashboard's stylesheets (its
 * theme, its `@utility`s, its class selectors, the config app.css names), the
 * icons' names (lint/design/icon-cut.mjs) and the kit trigger's chip looks
 * (one-chip.mjs). A change to one re-judges every file they read, or a token
 * taken away leaves its classes drawing nothing unseen.
 */
const JUDGED_BY =
  /^(?:apps\/dashboard\/(?:typography\.config\.ts|src\/(?:.*\.css|lib\/icons\.ts|lib\/components\/ui\/popover\/popover-trigger\.svelte))|packages\/icons\/src\/index\.ts)$/u;
/** Those of them that load packages: the sheets, and the config app.css names. */
const SHEETS = /^apps\/dashboard\/(?:typography\.config\.ts|src\/.*\.css)$/u;
const rejudged = changed.some((p) => JUDGED_BY.test(besideOf(p)));
{
  /** Golar's config, and every rule and module it loads. */
  const rules = inputsOf(["golar.config.ts", GOLAR_LINT], known).modules;
  const toLint = (paths: Iterable<string>): string[] =>
    [...paths].filter((p) => LINTED.test(besideOf(p)) && present.has(p));
  const whole =
    everything ||
    changed.some((p) => rules.has(p)) ||
    install === "everything" ||
    // Golar and what the rules load, a sheet's plugins and imports among it.
    installs(
      [...rules, ...files.filter((p) => SHEETS.test(p))]
        .filter((p) => present.has(p))
        .flatMap((p) => packagesLoadedBy(p, install))
    );
  const lists: LintLists = {
    changed: toLint(changed),
    // Of the files about one they read the dashboard's own.
    design: toLint(
      new Set([
        ...changed,
        ...(rejudged || !base
          ? files.filter(designed)
          : judgedAcross(base, changed, files, imports, designed)),
      ])
    ),
    types: toLint(typed),
  };
  const linted = whole
    ? toLint(files)
    : [...new Set(Object.values(lists).flat())];
  const key = await keyOf(
    [...linted, ...inputsFor([GOLAR_LINT, "golar.config.ts"]).files],
    whole ? "all" : JSON.stringify(lists)
  );
  if (linted.length === 0) {
    skipped.push("golar lint (no file it reads changed)");
  } else if (await passed("golar-lint", key)) {
    skipped.push(`golar lint (${linted.length} files, as they passed)`);
  } else {
    if (!(whole || DRY)) {
      writeFileSync(LINT_LIST, JSON.stringify(lists));
      process.once("exit", () => rmSync(LINT_LIST, { force: true }));
    }
    checks.push({
      name: `golar lint (${whole ? "every file" : `${lists.changed.length} changed, ${lists.design.length} by the design rules, ${lists.types.length} by their types`})`,
      dir: ROOT,
      argv: [BUN, GOLAR_LINT],
      env: whole ? {} : { CAWCO_CHECK_FILES: LINT_LIST },
      after: SYNC,
      stamp: { file: stampFile("golar-lint"), key },
    });
  }
}
const BIOME_READS =
  /\.(?:[cm]?[jt]sx?|svelte|json|jsonc|css|html|grit|vue|astro|graphql|md)$/u;
/** The packages Biome's config extends. */
const biomeExtends = (): string[] => {
  const { extends: from = [] } = Bun.JSONC.parse(
    readFileSync(join(ROOT, "biome.jsonc"), "utf8")
  ) as { extends?: string[] };
  return from.flatMap((specifier) => packageNamed(specifier) ?? []);
};
/** Biome over `paths`, unless they passed as they are: a stamp of its own, by `name`. */
const biome = async (
  name: string,
  paths: string[],
  argv: string[],
  every: boolean
): Promise<void> => {
  const key = await keyOf(
    [...paths, ...inputsFor(["biome.jsonc"], BIOME_CONFIG).files],
    every ? "all" : ""
  );
  if (paths.length === 0) {
    skipped.push(`${name} (no file it reads changed)`);
  } else if (await passed(name, key)) {
    skipped.push(`${name} (${paths.length} files, as they passed)`);
  } else {
    checks.push({
      name: `${name} (${every ? "every file" : `${paths.length} files`})`,
      dir: ROOT,
      argv: [...argv, ...(every ? [] : paths)],
      stamp: { file: stampFile(name), key },
    });
  }
};
{
  const every =
    everything ||
    changes(BIOME_RULES) ||
    // Biome is a program of its own: of the packages its config extends it reads the config, and runs nothing they load.
    installs(["@biomejs/biome"]) ||
    installs(biomeExtends(), true);
  const judged = files.filter(
    (p) =>
      BIOME_READS.test(p) &&
      (every ||
        changedNow.has(p) ||
        // What a file may import is what its package's manifest names.
        (CODE.test(p) && manifestChanges.get(packageOf(p).dir)?.asks))
  );
  await biome(
    "biome check",
    judged.filter((p) => !isMockFile(p)),
    [
      join(ROOT, "node_modules/.bin/biome"),
      "check",
      "--no-errors-on-unmatched",
      "--files-ignore-unknown=true",
    ],
    every
  );
  // The mock files apart: git ignores them, so Biome does unless told not to.
  await biome(
    "biome check, mocks",
    judged.filter(isMockFile),
    [BUN, "scripts/lint/biome-mocks.ts"],
    every
  );
  const alone = new Set(judged);
  await biome(
    "biome's rules that read types",
    [...typed].filter(
      (p) => CODE.test(p) && present.has(p) && !(alone.has(p) || isMockFile(p))
    ),
    [BUN, "scripts/lint/biome-typed.ts"],
    false
  );
}

/* The house and artifact checks, each keyed by what its script reads. */
interface Gated {
  /**
   * The check it starts after, when not the sync: one whose output it reads
   * must have ended first, or it reads a file half written (resolution-check
   * read `.tsbuild/packages/core/src/asks.d.ts` while `golar tsc -b` rewrote
   * it, and failed a check on TS1434).
   */
  after?: string;
  argv: string[];
  dir?: string;
  /** The files it judges each alone, by their paths: handed the ones that changed, while nothing else it reads did. */
  each?: RegExp;
  /** The scripts it runs: its inputs are their import closure and what they declare with `export const checkReads = [...]` (lib/check-inputs.ts). */
  entries: string[];
  /** A state beside its files that its verdict depends on, as text. */
  extra?: () => Promise<string[]>;
  /** Reads beside its scripts', for a check that is a tool with no script of its own (`node_modules/` for an installed one) or that reads the tree's shape. */
  files?: () => string[];
  name: string;
  /** Which of these files there are is an input too, whatever they hold. */
  paths?: RegExp;
}
const bun = (script: string, ...rest: string[]): Gated => ({
  name: [script, ...rest].join(" "),
  argv: [BUN, script, ...rest],
  entries: [script],
});
/** A dashboard script, run from the dashboard. */
const inDashboard = (script: string, ...rest: string[]): Gated => ({
  name: [`${DASHBOARD}/${script}`, ...rest].join(" "),
  dir: DASHBOARD,
  argv: [BUN, script, ...rest],
  entries: [`${DASHBOARD}/${script}`],
});
/** A package script (`bun run <name>`): the scripts its manifest's command runs, and the manifest. */
const run = (dir: string, name: string): Gated => {
  const manifest = `${dir}/package.json`;
  const command = (
    JSON.parse(readFileSync(join(ROOT, manifest), "utf8")) as {
      scripts: Record<string, string>;
    }
  ).scripts[name] as string;
  return {
    name: `${dir} ${name}`,
    dir,
    argv: [BUN, "run", name],
    entries: [
      manifest,
      ...(command.match(/[\w./-]+\.ts\b/gu) ?? []).map((script) =>
        join(dir, script)
      ),
    ],
  };
};
/**
 * The commits a check holds the code to (the base and what is shipped, read
 * off origin's tags), so a pass holds only for those. Origin out of reach:
 * what is shipped is unknown, and no pass is reused (the check then says why
 * it cannot run).
 */
const shippedBases = (): Promise<string[]> => {
  try {
    return Promise.resolve(wireBaselines([]));
  } catch (error) {
    return Promise.resolve([`${String(error)} ${crypto.randomUUID()}`]);
  }
};
const code = [...known].filter((p) => CODE.test(p));
const tsconfigs = [...known].filter((p) => TSCONFIG.test(p));
const manifests = [...known].filter((p) => MANIFEST.test(p));
const gated: Gated[] = [
  {
    ...bun("scripts/case-clash-check.ts"),
    // Its input is the list of paths alone.
    paths: /^/u,
  },
  // Imports run one way: no cycle, and the kit reaches no module that
  // itself reaches the kit (what a specifier alone says is Biome's).
  bun("scripts/import-rules-check.ts"),
  bun("scripts/css-scope-check.ts"),
  bun("scripts/browser-core-check.ts"),
  bun("scripts/runtime-bundles-check.ts"),
  // Every decision page renders: the host's bundle built and served as the
  // hub serves it, and a page with a card drawn in Chromium, throwing nothing.
  bun("scripts/decision-page-check.ts"),
  // Every binary (the release's and each test build's) through Bun's
  // bundler as its compile runs it: a module a build links in place of
  // another, and the names imported from it, are the bundle's alone.
  bun("scripts/binary-bundle-check.ts"),
  bun("apps/dashboard/scripts/outro-reads-check.ts"),
  // A :has() stands only in its rule's subject: one before a combinator
  // joins Blink's one shared :has() invalidation set, which restyles a
  // whole subtree under every anchor on the page.
  bun("apps/dashboard/scripts/has-subject-check.ts"),
  // A word written on html, body or the shell sets only custom properties
  // registered `inherits: false`: one that inherits restyles every element
  // in the document each time the word comes or goes; nor finds a box by its
  // `data-slot` alone.
  bun("apps/dashboard/scripts/root-flip-check.ts"),
  // A rule that picks an element by the sibling before it names one of the
  // two: naming neither, a child put in anywhere restyles the page beside it.
  bun("apps/dashboard/scripts/common-sibling-check.ts"),
  // A custom property read with no fallback is declared somewhere: read
  // undeclared, what reads it draws nothing and nothing says so.
  bun("apps/dashboard/scripts/undeclared-properties-check.ts"),
  // No @keyframes cuts and moves at once: it crashes Chromium's renderer.
  bun("apps/dashboard/scripts/keyframes-clip-move-check.ts"),
  bun("apps/dashboard/scripts/lib-import-check.ts"),
  // What the compiler says of each component: a style rule it prunes, any
  // syntax Svelte has deprecated, a value the page never hears change, and a
  // prop copied into state.
  {
    ...bun("apps/dashboard/scripts/svelte-compiled-check.ts"),
    each: /\.svelte$/u,
  },
  // The release build's layers guard, over the house's sheets unbundled.
  bun("apps/dashboard/scripts/ladder-steps-check.ts"),
  bun("apps/dashboard/scripts/css-layers-check.ts"),
  // A class stock Tailwind draws and the house theme draws nothing for;
  // bun.lock pins the Tailwind that judges it.
  bun("scripts/tailwind-draws-check.ts"),
  inDashboard("scripts/role-order.ts"),
  // The sheet the hub and the design board read the theme from loads by itself.
  inDashboard("scripts/theme-alone.ts"),
  // A house `@utility` named as a Tailwind utility over a house token sets
  // nothing that utility sets: Tailwind writes both into one rule.
  inDashboard("scripts/utility-names-check.ts"),
  inDashboard("scripts/build-variants.ts", "--check"),
  // Tailwind's Preflight, its box reset asked of each pseudo-element a rule
  // makes, as the CSS the house ships says them.
  inDashboard("scripts/preflight.ts", "--check"),
  // html's and body's edge colours, literals per state, as theme.css makes them.
  inDashboard("scripts/screen-edges.ts", "--check"),
  // The dot-matrix glyphs' strips, as their frames make them.
  inDashboard("scripts/dot-matrix.ts", "--check"),
  // The empty states' figures, as their drawings make them.
  inDashboard("scripts/empty-figures.ts", "--check"),
  // The first paint's script, as the composer stack's measures make it.
  inDashboard("scripts/first-measure.ts", "--check"),
  // The surface ladder's levels and the lifted inks, as theme.css makes them.
  inDashboard("scripts/tokens.ts", "--check"),
  // The web app manifest's colours are the theme's, as the tokens make them.
  inDashboard("scripts/web-manifest.ts", "--check"),
  bun("packages/hub/scripts/skills-check.ts"),
  bun("scripts/house-faces.ts", "--check"),
  bun("scripts/tool-answer-check.ts"),
  bun("scripts/icon-imports-check.ts"),
  bun("scripts/docker-client-check.ts"),
  bun("scripts/browser-image-check.ts"),
  bun("scripts/fixed-ports-check.ts"),
  // workspace-judge.ts's own copies of CawCo's tool prefixes and of the
  // harnesses' project folders are core's.
  bun("scripts/judge-copies-check.ts"),
  bun("scripts/patched-dependencies-check.ts"),
  // Each Biome plugin and each of Golar's rules reports its planted mistakes
  // and nothing else.
  bun("scripts/lint/biome-plugins.ts"),
  {
    ...bun(GOLAR_LINT, "--proof"),
    entries: [GOLAR_LINT, "golar.config.ts"],
  },
  bun("scripts/token-contrast-check.ts"),
  // The dark scheme's Flexoki hues are Flexoki's published steps.
  bun("scripts/flexoki-dark-check.ts"),
  // The dashboard's code is TypeScript or Rust, another language only where
  // apps/dashboard/other-languages.txt says why.
  bun("scripts/dashboard-languages-check.ts"),
  // While apps/apple/PAUSED stands, a change leaves the app's hand-written
  // code alone; its verdict is over the diff from the base, so keyed by it.
  { ...bun("scripts/apple-hold-check.ts"), extra: async () => [base ?? ""] },
  bun("scripts/preview-tab-check.ts"),
  // Once the hub keeps the story files, none goes back into git.
  {
    ...bun("scripts/story-places-check.ts"),
    extra: async () => [
      String(existsSync(join(ROOT, UI_MOCKS_RECORD))),
      (await git("rev-parse", "origin/main")) ?? "",
      base ?? "",
    ],
    paths: /^apps\/dashboard\/src\/.*\.stories\./u,
  },
  // The hub's record of its wire, and every route answering a value Eden can
  // type, both read off the declarations the type check writes.
  {
    ...run("packages/hub", "openapi:check"),
    after: HUB_TYPES,
    extra: shippedBases,
  },
  // Its freeze holds every migration to the base and the newest nightly.
  { ...run("packages/hub", "migrations:check"), extra: shippedBases },
  run("packages/hub", "migrations:check:lists"),
  // The types they read are the declarations the type check writes, and the
  // installed packages' (TypeScript, the MCP SDK, zod), which bun.lock pins.
  { ...run("packages/hub", "stored-shapes:check"), after: HUB_TYPES },
  {
    ...run("packages/hub", "stored-shapes:check:dashboard"),
    after: HUB_TYPES,
    files: () => under(`${DASHBOARD}/src/`),
  },
  // Each stored column's shape held to the base and the newest nightly.
  { ...run("packages/hub", "stored-compat:check"), extra: shippedBases },
  run("packages/hub", "roles:check"),
  run("packages/core", "openui:check"),
  // The dashboard and the Apple apps read every tool call the same way: the
  // rules' data generated for Swift, their code changed on both sides at once
  // (the app's waits while apps/apple/PAUSED stands).
  run("packages/core", "tools:check"),
  bun("scripts/claude-paths-check.ts"),
  bun("scripts/machine-paths-check.ts"),
  bun("scripts/signal-check.ts"),
  {
    // The pinned Codex is one its scripted-model check passed on.
    ...bun("scripts/codex-passed-check.ts"),
    files: () => [
      "scripts/codex-check.passed.json",
      "packages/agent/src/harnesses/codex-protocol/v2.gen.ts",
    ],
  },
  bun("scripts/apple-ops-check.ts"),
  bun("scripts/protocol-sweep.ts"),
  bun("scripts/git-door-words-check.ts"),
  // The words the app shares with the dashboard: each one the generator
  // can read, and Words.generated.swift as it writes it (`bun run words`).
  bun("scripts/words-swift.ts", "--check"),
  // Every body a shell script sends the hub, against the hub's own routes.
  bun("scripts/shell-bodies-check.ts"),
  // A variable's name in shell text that macOS's sh would read on past.
  bun("scripts/shell-names-check.ts"),
  {
    ...bun("scripts/typecheck-coverage.ts"),
    // Which files there are, and the projects that hold them.
    files: () => tsconfigs,
    paths: TYPESCRIPT_FILE,
  },
  {
    ...bun("scripts/resolution-check.ts"),
    // The type check's own record of each project's program.
    after: TSC,
    // What resolves: the installed packages, every tsconfig and manifest,
    // and what the code imports.
    files: () => [...code, ...tsconfigs, ...manifests, "node_modules/"],
  },
  {
    // Dead files, exports, types and dependencies (knip.ts), over every
    // workspace at once; after the sync, for the dashboard's `$app/tsconfig`.
    name: "knip",
    argv: [join(ROOT, "node_modules/.bin/knip"), "--no-gitignore"],
    entries: [],
    // What it reads: the code, every manifest and tsconfig, its config, and
    // the installed packages (itself among them).
    files: () => [
      ...code,
      ...[...known].filter((p) => p.endsWith(".css")),
      ...tsconfigs,
      ...manifests,
      "knip.ts",
      "node_modules/",
    ],
  },
  // Its own oxlint: Biome leaves the package out (biome.jsonc).
  {
    ...run("packages/jsonl-parser", "lint"),
    files: () => [...under("packages/jsonl-parser/"), "node_modules/"],
  },
  // And its own oxfmt, check-only (`bun run format` there writes).
  {
    ...run("packages/jsonl-parser", "format:check"),
    files: () => [...under("packages/jsonl-parser/"), "node_modules/"],
  },
];
/** The files that came or went: what a check that reads which files there are is reached by. */
const listed = [
  ...untracked,
  // Of a mock file only that it changed is known.
  ...changed.filter(isMockFile),
  ...lines(
    base
      ? await git(
          "diff",
          "--name-only",
          "--no-renames",
          "--diff-filter=AD",
          base
        )
      : undefined
  ),
];
for (const check of gated) {
  const inputs = inputsFor(check.entries, check.files?.() ?? []);
  const { each, paths } = check;
  const reads = new Set(inputs.files);
  const touched = changed.filter((path) => reads.has(path));
  const alone =
    !everything && each && touched.every((path) => each.test(path))
      ? touched.filter((path) => present.has(path))
      : undefined;
  if (
    alone
      ? alone.length === 0
      : !(
          everything ||
          touched.length > 0 ||
          listed.some((path) => paths?.test(path))
        )
  ) {
    unreached.push(check.name);
    continue;
  }
  const key = await keyOf(
    inputs.files,
    ...(paths ? [files.filter((path) => paths.test(path)).join("\n")] : []),
    ...(await (check.extra?.() ?? []))
  );
  if (await passed(check.name, key)) {
    skipped.push(check.name);
    continue;
  }
  checks.push({
    name: check.name,
    dir: join(ROOT, check.dir ?? "."),
    argv: [...check.argv, ...(alone ?? [])],
    after: check.after ?? SYNC,
    stamp: { file: stampFile(check.name), key },
  });
}

/* Formatting, every run. */
checks.push({
  name: "bun fmt --check",
  dir: ROOT,
  argv: [BUN, "scripts/fmt.ts", "--check"],
});

/* ---------------------------------------------------------- the run */

let scope = `${changed.length} changed file(s) since ${base && gitShort(ROOT, base)}`;
if (ALL) {
  scope = "the whole tree (--all)";
} else if (everything) {
  scope = `the whole tree: ${base ? "the check itself changed" : "no base to compare with"}`;
}
console.log(`check: ${scope}`);
if (unreached.length > 0) {
  console.log(
    `check: ${unreached.length} read nothing that changed: ${unreached.join(", ")}`
  );
}
if (skipped.length > 0) {
  console.log(
    `check: ${skipped.length} unchanged since their last pass: ${skipped.join(", ")}`
  );
}
if (DRY) {
  for (const check of checks) {
    console.log(`  would run: ${check.name}`);
  }
  process.exit(0);
}
console.log(
  `check: ${AT_ONCE} checks at once, golar tsc --builders ${TSC_FLAGS[1]}: ${SHARE} core(s) its share`
);
await runChecks(
  "check",
  checks,
  AT_ONCE,
  [
    unreached.length > 0 ? `${unreached.length} read nothing that changed` : "",
    skipped.length > 0
      ? `${skipped.length} unchanged since their last pass`
      : "",
  ]
    .filter(Boolean)
    .map((said) => `; ${said}`)
    .join("")
);
