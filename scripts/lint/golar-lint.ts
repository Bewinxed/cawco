/**
 * `golar lint` as `bun run check` runs it (scripts/check.ts), in one of two
 * runs:
 *
 *   bun scripts/lint/golar-lint.ts           Golar's rules (golar.config.ts:
 *                                            the switch check and the design
 *                                            rules) over the files the lists
 *                                            at `CAWCO_CHECK_FILES` name, or
 *                                            every file when it is unset; any
 *                                            finding fails
 *   bun scripts/lint/golar-lint.ts --proof   the rules over their fixtures,
 *                                            held to their list (lint/
 *                                            fixtures/expected.txt)
 *
 * The rules must report each planted finding at its place and nothing else
 * there: a rule that quietly reads nothing finds nothing, and fails the proof
 * instead of passing in silence. The proof holds for the rules, the config
 * and the Golar it ran with, so it runs when one of those changed.
 *
 * Golar runs under Node, which must be on PATH: it does not run under Bun
 * (auvred/golar#31). Its `lint` exits 1 when a rule reported (the Golar
 * fork, Bewinxed/golar 0.1.11-cawco.6).
 */
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

// What the golar CLI reads that no import reaches: the rules' fixtures and
// what those import of the dashboard, the kit first, which decides what a
// rule finds in them; Golar itself as installed (its patches with it); and
// the stylesheets and the icons the design rules resolve. Its config and the
// rules are what golar.config.ts loads.
export const checkReads = [
  "scripts/lint/fixtures/",
  "apps/dashboard/typography.config.ts",
  "apps/dashboard/src/lib/components/",
  "apps/dashboard/src/lib/icons.ts",
  "apps/dashboard/src/lib/platform/motion/",
  "apps/dashboard/src/lib/cawco/AskedWords.svelte",
  "apps/dashboard/src/lib/cawco/preview/LoneFrame.svelte",
  "packages/icons/src/index.ts",
  "node_modules/",
  "apps/dashboard/src/**/*.css",
];

const ROOT = join(import.meta.dir, "../..");
const GOLAR = join(ROOT, "node_modules/golar/dist/bin.js");
const FIXTURES = "scripts/lint/fixtures/";
const PROOF = process.argv.includes("--proof");

/** The files each kind of rule judges, as scripts/check.ts hands them on: a rule that reads a file alone, a design rule, which reads the dashboard's other files too, and one that asks for a type. */
export interface LintLists {
  changed: string[];
  design: string[];
  types: string[];
}

/** A report as Golar prints it: `path:line:column: rule: message`. */
const SPACES = /\s+/u;
const FINDING = /^(\S[^:]*):(\d+):(\d+): ([\w/-]+): /u;

const fail = (why: string, said = ""): never => {
  if (said) {
    console.error(said);
  }
  console.error(`golar lint: ${why}`);
  process.exit(1);
};

const node = Bun.which("node");
if (!node) {
  fail("needs Node on PATH: Golar does not run under Bun");
}
// `bun run` puts a `node` of its own on PATH when the machine has none.
if (realpathSync(node as string) === realpathSync(process.execPath)) {
  fail(`\`node\` on PATH is Bun (${node}); Golar needs Node itself`);
}

interface Planted {
  column: number;
  file: string;
  line: number;
  rule: string;
}
/** The planted mistakes, as their list has them. */
const planted = async (): Promise<Planted[]> =>
  (await Bun.file(join(ROOT, FIXTURES, "expected.txt")).text())
    .split("\n")
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => {
      const [place = "", rule = ""] = line.trim().split(SPACES);
      const [file = "", at = "0", column = "0"] = place.split(":");
      return { file, line: Number(at), column: Number(column), rule };
    });

/**
 * The parts Golar lints one after the other, each in a process of its own
 * (golar.config.ts `CAWCO_GOLAR_PART`): the dashboard's files, then every
 * other. One run over every file held the programs and type caches of all
 * 27 projects at once to its end: 8.2 to 9.1 GiB resident, past the leak
 * threshold the machine watches. Apart, 6.0 GiB and 5.5, in the same time
 * (34 s and 19 s against 50). Go collects at a quarter over what each holds
 * instead of at double, which took the one run's peak from 8.1 GiB to 7.5.
 */
const PARTS = ["dashboard", "rest"] as const;
const LIST = process.env.CAWCO_CHECK_FILES;
const listed = LIST
  ? Object.values(JSON.parse(readFileSync(LIST, "utf8")) as LintLists).flat()
  : undefined;
const parts = PROOF
  ? ["fixtures"]
  : PARTS.filter(
      (part) =>
        !listed ||
        listed.some(
          (file) =>
            file.startsWith("apps/dashboard/") === (part === "dashboard")
        )
    );

const runs = parts.map((part) =>
  Bun.spawnSync([node as string, GOLAR, "lint"], {
    cwd: ROOT,
    env: { ...process.env, CAWCO_GOLAR_PART: part, GOGC: "25" },
    stdout: "pipe",
    stderr: "pipe",
  })
);
const output = [
  ...new Set(
    runs.flatMap((run) => `${run.stdout}${run.stderr}`.trim().split("\n"))
  ),
].join("\n");
const findings = output.split("\n").flatMap((line) => {
  const m = FINDING.exec(line);
  return m
    ? [
        {
          file: m[1] as string,
          line: Number(m[2]),
          column: Number(m[3]),
          rule: m[4] as string,
          text: line,
        },
      ]
    : [];
});

for (const [at, run] of runs.entries()) {
  // 0 with no finding, 1 with one: anything else is Golar's own failure.
  if (run.exitCode !== 0 && !(run.exitCode === 1 && findings.length > 0)) {
    fail(
      `Golar ended the ${parts[at]} part with exit ${run.exitCode ?? `signal ${run.signalCode}`}`,
      output
    );
  }
}

if (PROOF) {
  const expected = await planted();
  const matches = (e: Planted, f: (typeof findings)[number]): boolean =>
    e.file === f.file &&
    e.rule === f.rule &&
    e.line === f.line &&
    e.column === f.column;
  const missing = expected.filter((e) => !findings.some((f) => matches(e, f)));
  const extra = findings.filter((f) => !expected.some((e) => matches(e, f)));
  if (missing.length > 0 || extra.length > 0) {
    fail(
      `the fixtures' findings are not their list (${FIXTURES}expected.txt):\n${[
        ...missing.map(
          (e) => `  missing ${e.file}:${e.line}:${e.column} ${e.rule}`
        ),
        ...extra.map((f) => `  extra   ${f.text}`),
      ].join("\n")}`,
      output
    );
  }
  console.log(
    `golar lint: every rule found its planted mistakes (${findings.length}) and nothing else`
  );
} else {
  if (findings.length > 0) {
    fail(
      `${findings.length} finding(s)`,
      findings.map((f) => f.text).join("\n")
    );
  }
  console.log("golar lint: no finding");
}
