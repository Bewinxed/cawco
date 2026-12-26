/**
 * `bun scripts/lint/biome-plugins.ts` (part of `bun run check`): every
 * GritQL plugin biome.jsonc loads that has a folder of fixtures reports its planted mistakes and nothing else, as
 * scripts/lint/golar-lint.ts holds Golar's rules.
 *
 * A plugin that fails to compile, or compiles to a pattern that matches
 * nothing, passes Biome's own check in silence: Biome reports one category,
 * `plugin`, for every plugin, and a pattern that matches nothing reports
 * nothing. So each plugin runs alone, with Biome's parser settings from
 * biome.jsonc and no other rule, over its own folder of fixtures
 * (scripts/lint/fixtures/biome/<plugin>/), and its findings must be
 * exactly that folder's lines in fixtures/biome/expected.txt. It runs on the
 * files its `includes` in biome.jsonc name, and a fixture stands at the path of
 * the code it stands for, so `includes` too narrow lose a planted mistake.
 * The run fails when:
 *
 * - a fixture folder names no plugin (a plugin with no folder is not run here);
 * - Biome says a plugin did not load ("Failed to compile the Grit plugin",
 *   "Error(s) during loading of plugins"), in any reporter's words;
 * - a planted finding is missing, or one is found that is not planted;
 * - Biome reports anything but a plugin's finding there (a parse error, an
 *   unused suppression: the plugin did not fire where it was told to);
 * - biome.jsonc turns on a rule that reads types which biome-typed.ts does
 *   not run, or none it lists.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { biomeLint } from "../lib/biome-run";
import { TYPED_RULES } from "./biome-typed";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["scripts/lint/", "biome.jsonc"];

const ROOT = join(import.meta.dir, "../..");
const FIXTURES = "scripts/lint/fixtures/biome";
const SPACES = /\s+/u;

/** A plugin as biome.jsonc loads it: its path, or that and the files it runs on. */
type Loaded = string | { includes?: string[]; path: string };
interface Config {
  css?: unknown;
  html?: unknown;
  javascript?: unknown;
  overrides?: {
    includes?: string[];
    linter?: { rules?: Record<string, Record<string, unknown>> };
    plugins?: Loaded[];
  }[];
  plugins?: Loaded[];
}
const config = Bun.JSONC.parse(
  await Bun.file(join(ROOT, "biome.jsonc")).text()
) as Config;
const plugins = [
  ...(config.plugins ?? []),
  ...(config.overrides ?? []).flatMap((o) => o.plugins ?? []),
]
  .map((loaded) =>
    typeof loaded === "string" ? { path: loaded } : { ...loaded }
  )
  .map((loaded) => ({ ...loaded, name: basename(loaded.path, ".grit") }))
  .filter(({ name }) => existsSync(join(ROOT, FIXTURES, name)));

const problems: string[] = [];
const folders = readdirSync(join(ROOT, FIXTURES), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
for (const folder of folders) {
  if (!plugins.some(({ name }) => name === folder)) {
    problems.push(
      `${FIXTURES}/${folder}/: biome.jsonc loads no ${folder}.grit`
    );
  }
}

/** `<plugin>/<path>:<line>:<column>`, one planted finding a line. */
const expected = new Set(
  (await Bun.file(join(ROOT, FIXTURES, "expected.txt")).text())
    .split("\n")
    .map((line) => line.trim().split(SPACES)[0] ?? "")
    .filter((line) => line && !line.startsWith("#"))
);

const scratch = join(
  process.env.TMPDIR ?? tmpdir(),
  `biome-plugins-${process.pid}`
);
const run = async ({
  includes,
  name: plugin,
}: (typeof plugins)[number]): Promise<string[]> => {
  const dir = join(scratch, plugin);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "biome.json"),
    JSON.stringify({
      root: true,
      vcs: { enabled: false },
      files: { ignoreUnknown: true, includes: ["**"] },
      plugins: [
        { path: join(ROOT, "scripts/lint", `${plugin}.grit`), includes },
      ],
      linter: { rules: { preset: "none" } },
      assist: { enabled: false },
      css: config.css,
      html: config.html,
      javascript: config.javascript,
    })
  );
  const folder = join(FIXTURES, plugin);
  const result = await biomeLint([`--config-path=${dir}`, folder], ROOT);
  if ("failed" in result) {
    problems.push(`${plugin}: Biome did not load it:\n${result.failed}`);
    return [];
  }
  const { diagnostics } = result;
  const found: string[] = [];
  for (const d of diagnostics) {
    const at = `${d.location.path.slice(FIXTURES.length + 1)}:${d.location.start.line}:${d.location.start.column}`;
    if (d.category === "plugin") {
      found.push(at);
    } else {
      problems.push(`${at}: ${d.category}: ${d.message}`);
    }
  }
  return found;
};

/* The rules that ask for a type, as biome-typed.ts lists them. */
const BIOME = join(ROOT, "node_modules/.bin/biome");
const said = async (...argv: string[]): Promise<string> =>
  await Bun.$`${BIOME} ${argv}`.cwd(ROOT).quiet().nothrow().text();
const RULE = /^\s*([a-z0-9]+\/\w+)\s*$/gmu;
const TYPES_DOMAIN = /^- Name: types$/mu;
/** The rules a config turns on everywhere, as Biome reads it: the one under `at`, else biome.jsonc. */
const rulesOn = async (at?: string): Promise<string[]> => {
  const rules = [
    ...(
      await said("rage", "--linter", ...(at ? [`--config-path=${at}`] : []))
    ).matchAll(RULE),
  ].map(([, rule]) => rule as string);
  if (rules.length === 0) {
    problems.push("`biome rage --linter` names no rule that is on");
  }
  return rules;
};
const typesOnly = join(scratch, "types-domain");
mkdirSync(typesOnly, { recursive: true });
writeFileSync(
  join(typesOnly, "biome.json"),
  JSON.stringify({
    root: true,
    linter: { rules: { preset: "none" }, domains: { types: "all" } },
  })
);
const readsTypes = new Set(await rulesOn(typesOnly));
/** Whether `rule` reads types. A domain leaves its nursery rules out, so Biome is asked of each of those by name. */
const isTyped = async (rule: string): Promise<boolean> =>
  rule.startsWith("nursery/")
    ? TYPES_DOMAIN.test(await said("explain", rule.slice("nursery/".length)))
    : readsTypes.has(rule);
/** Each rule biome.jsonc turns on, everywhere or in an override. */
const turnedOn = new Set([
  ...(await rulesOn()),
  ...(config.overrides ?? []).flatMap(({ linter }) =>
    Object.entries(linter?.rules ?? {}).flatMap(([group, rules]) =>
      Object.entries(rules)
        .filter(([, level]) => level !== "off")
        .map(([name]) => `${group}/${name}`)
    )
  ),
]);
const typedOn = (
  await Promise.all(
    [...turnedOn].map(async (rule) => ((await isTyped(rule)) ? [rule] : []))
  )
)
  .flat()
  .sort();
const typedListed = [...TYPED_RULES].sort();
if (typedOn.join() !== typedListed.join()) {
  problems.push(
    `biome.jsonc turns on these rules that read types: ${typedOn.join(", ")}; TYPED_RULES (scripts/lint/biome-typed.ts) lists ${typedListed.join(", ")}`
  );
}

const found = (await Promise.all(plugins.map(run))).flat();
rmSync(scratch, { recursive: true, force: true });

const seen = new Set(found);
for (const place of expected) {
  if (!seen.has(place)) {
    problems.push(`missing ${place}`);
  }
}
for (const place of found) {
  if (!expected.has(place)) {
    problems.push(`extra   ${place}`);
  }
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(
    `biome plugins: the fixtures' findings are not their list (${FIXTURES}/expected.txt)`
  );
  process.exit(1);
}
console.log(
  `biome plugins: each of the ${plugins.length} plugins found its planted mistakes (${found.length}) and nothing else`
);
