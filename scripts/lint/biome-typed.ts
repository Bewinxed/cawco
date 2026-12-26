/**
 * `bun scripts/lint/biome-typed.ts file…` (part of `bun run check`): Biome's
 * rules that ask what a value's type is, alone, over files whose own text did
 * not change but whose imports now type otherwise (lib/reach.ts). Every other
 * rule of Biome's reads one file, whose text says all it can find.
 *
 * Biome turns on a rule it is asked for by name, whatever biome.jsonc says of
 * it there, so a rule an override turns on runs over that override's files
 * alone.
 */
import { join } from "node:path";
import { ROOT } from "../lib/repo-files";

/** @public The config it reads, which no import reaches; scripts/check.ts reads this off the syntax (lib/check-inputs.ts). */
export const checkReads = ["biome.jsonc", "node_modules/"];

/** The rules of Biome's `types` domain biome.jsonc turns on, anywhere: biome-plugins.ts holds this list to its config, by what Biome says each rule reads. */
export const TYPED_RULES: readonly string[] = [
  "complexity/useArrayFind",
  "nursery/noFloatingPromises",
  "nursery/noMisusedPromises",
  "style/useConsistentEnumValueType",
  "suspicious/noUnnecessaryConditions",
];

interface Override {
  includes?: string[];
  linter?: { rules?: Record<string, Record<string, unknown>> };
}

const NEGATED = /^!/u;
/** Whether `includes` names `file`, the last of them that does deciding, as Biome reads them. */
const names = (includes: readonly string[], file: string): boolean =>
  includes.reduce(
    (named, glob) =>
      new Bun.Glob(glob.replace(NEGATED, "")).match(file)
        ? !NEGATED.test(glob)
        : named,
    false
  );

if (import.meta.main) {
  const { overrides = [] } = Bun.JSONC.parse(
    await Bun.file(join(ROOT, "biome.jsonc")).text()
  ) as { overrides?: Override[] };
  /** Each rule, and the overrides that turn it on; none, and it is on everywhere. */
  const rules = TYPED_RULES.map((rule) => {
    const [group = "", name = ""] = rule.split("/");
    return {
      rule,
      where: overrides.filter(({ linter }) =>
        Object.hasOwn(linter?.rules?.[group] ?? {}, name)
      ),
    };
  });
  /** The files by the rules that hold for them, so each is read by one run. */
  const byRules = Map.groupBy(process.argv.slice(2), (file) =>
    rules
      .filter(
        ({ where }) =>
          where.length === 0 ||
          where.some(({ includes = [] }) => names(includes, file))
      )
      .map(({ rule }) => `--only=${rule}`)
      .join(" ")
  );
  let failed = false;
  for (const [only, files] of byRules) {
    const { exitCode } = Bun.spawnSync(
      [
        join(ROOT, "node_modules/.bin/biome"),
        "lint",
        "--no-errors-on-unmatched",
        "--files-ignore-unknown=true",
        ...only.split(" "),
        ...files,
      ],
      { cwd: ROOT, env: process.env, stdio: ["ignore", "inherit", "inherit"] }
    );
    failed ||= exitCode !== 0;
  }
  process.exit(failed ? 1 : 0);
}
